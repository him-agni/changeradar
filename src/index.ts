/**
 * ChangeRadar backend entry point.
 *
 * - handler: resolvers the Custom UI panel calls through invoke().
 *   analyzeIssue: impact analysis for the issue the panel is open on.
 *   loadDemo: the same analysis over the bundled demo story, with no Jira or Confluence calls.
 *   approveAndPost: the only write. Posts the approved comment (and optional follow-up tasks) as the user.
 *   getLastPost: the record of the last approved post on this issue (ids and counts only).
 * - analyzeImpactAction: the Rovo agent's read-only action, returning the same evidence.
 */
import Resolver from '@forge/resolver';
import { analyze } from './core/analyze';
import { demoBundle } from './demo/fixtureBundle';
import { getChange, retrieve } from './retrieval/retrieve';
import { ApprovalError, planApproval, planDigest, type ApprovalRequest } from './core/approval';
import { getLastPost, PostError, postApproval, purgeLegacyRecords } from './write/post';
import { forAgent } from './core/agentView';
import type { ChangeInfo, ImpactResult } from './types';

const ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9_]+-\d+$/;

/**
 * Full analysis for one issue, always fresh and always as the current user. Results are never stored
 * or shared: one user's result can include pages another user cannot open, and it names people.
 */
export async function analyzeIssueKey(issueKey: string): Promise<ImpactResult> {
  const { change, raw } = await getChange(issueKey);
  return analyzeChange(change, raw);
}

async function analyzeChange(change: ChangeInfo, raw: Parameters<typeof retrieve>[1]): Promise<ImpactResult> {
  const started = Date.now();
  const bundle = await retrieve(change, raw);
  const result = analyze(bundle, 'rules');
  // Ids and counts only, never issue text.
  console.log(
    `analyze ${change.key}: ${result.stats.candidates} candidates, ${result.stats.shown} shown, ${Date.now() - started} ms; ${bundle.notes.join('; ')}`,
  );
  return result;
}

const resolver = new Resolver();

/** The issue key comes from Forge's context, never from the client payload. */
function contextIssueKey(context: Record<string, unknown>): string {
  const issueKey = (context.extension as { issue?: { key?: string } } | undefined)?.issue?.key;
  if (!issueKey) throw new Error('No issue in context');
  return issueKey;
}

resolver.define('analyzeIssue', async (req) => analyzeIssueKey(contextIssueKey(req.context)));

resolver.define('loadDemo', async () => analyze(demoBundle(), 'demo'));

/** What the panel shows when the analysis changed between review and approval. */
const STALE = 'Something changed since you reviewed this, so nothing was posted. Here is the fresh result: review it again.';

/**
 * The only write path. Refuses without the approval flag, then rebuilds the plan from a fresh analysis
 * run as the same user and posts only if it is exactly what the user reviewed (same digest). The client
 * can drop or reword but never add, and nothing the user did not see is posted.
 */
resolver.define('approveAndPost', async (req) => {
  const issueKey = contextIssueKey(req.context);
  const request = (req.payload ?? {}) as ApprovalRequest;
  if (request.approved !== true) return { ok: false, error: 'Nothing is posted without your approval.' };
  if (typeof request.digest !== 'string') return { ok: false, error: 'Reload the panel and review the post again.' };
  let result: ImpactResult | undefined;
  try {
    const { change, raw } = await getChange(issueKey);
    result = await analyzeChange(change, raw);
    const plan = planApproval(request, result);
    if (planDigest(plan) !== request.digest) {
      console.log(`approveAndPost ${issueKey}: plan changed since review, not posted`);
      return { ok: false, stale: true, error: STALE, result };
    }
    const posted = await postApproval(plan, request.digest, {
      projectKey: change.projectKey,
      siteUrl: typeof req.context.siteUrl === 'string' ? req.context.siteUrl : undefined,
    });
    return { ok: true, ...posted };
  } catch (e) {
    if (e instanceof ApprovalError)
      return e.stale && result ? { ok: false, stale: true, error: STALE, result } : { ok: false, error: e.message };
    if (e instanceof PostError) return { ok: false, error: e.message, ...e.detail };
    // The error name only: messages can carry issue text.
    console.error(`approveAndPost ${issueKey} failed: ${(e as Error).name}`);
    return { ok: false, error: 'Posting failed before anything was written. Check that you can comment on this issue, then try again.' };
  }
});

// Wrapped in an object: a bare null result may reach the panel as {} through the bridge.
resolver.define('getLastPost', async (req) => {
  // Earlier versions stored names, account ids and per-post history; delete those records a few at a time.
  await purgeLegacyRecords().catch((e) => console.error(`cleanup failed: ${(e as Error).name}`));
  return { lastPost: (await getLastPost(contextIssueKey(req.context))) ?? null };
});

export const handler = resolver.getDefinitions();

interface AnalyzeImpactPayload {
  issueKey?: string;
  context?: { jira?: { issueKey?: string | number } };
}

/**
 * Rovo action: the same analysis the panel shows, read-only.
 * Rovo's model fills issueKey from the chat, so validate it and fall back to the issue in context.
 */
export async function analyzeImpactAction(payload: AnalyzeImpactPayload | undefined) {
  // The model fills the payload: check every shape before using it.
  const fromInput = typeof payload?.issueKey === 'string' ? payload.issueKey.trim().toUpperCase() : undefined;
  const fromContext = payload?.context?.jira?.issueKey;
  const issueKey =
    fromInput && ISSUE_KEY_PATTERN.test(fromInput)
      ? fromInput
      : typeof fromContext === 'string' && ISSUE_KEY_PATTERN.test(fromContext)
        ? fromContext
        : undefined;
  if (!issueKey) return { error: 'Please give a valid Jira issue key, for example AUTH-12.' };
  try {
    return forAgent(await analyzeIssueKey(issueKey));
  } catch {
    return { error: `Could not analyze ${issueKey}. It may not exist, or you may not have access to it.` };
  }
}
