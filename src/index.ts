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
import { ApprovalError, planApproval, type ApprovalRequest } from './core/approval';
import { getLastPost, postApproval, purgeLegacyRecords } from './write/post';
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

/**
 * The only write path. Refuses without the approval flag, then checks every person and follow-up
 * against a fresh analysis run as the same user, so the client
 * can drop or reword but never add.
 */
resolver.define('approveAndPost', async (req) => {
  const issueKey = contextIssueKey(req.context);
  const request = (req.payload ?? {}) as ApprovalRequest;
  if (request.approved !== true) return { ok: false, error: 'Nothing is posted without your approval.' };
  try {
    const { change, raw } = await getChange(issueKey);
    const result = await analyzeChange(change, raw);
    const plan = planApproval(request, result);
    const posted = await postApproval(plan, {
      projectKey: change.projectKey,
      siteUrl: typeof req.context.siteUrl === 'string' ? req.context.siteUrl : undefined,
    });
    return { ok: true, ...posted };
  } catch (e) {
    if (e instanceof ApprovalError) return { ok: false, error: e.message };
    console.error(`approveAndPost ${issueKey} failed: ${(e as Error).message}`);
    return { ok: false, error: 'Posting failed. You may not have permission to comment on this issue or create tasks in this project.' };
  }
});

// Wrapped in an object: a bare null result may reach the panel as {} through the bridge.
resolver.define('getLastPost', async (req) => {
  // Earlier versions stored names and account ids; delete those records the first time this runs.
  await purgeLegacyRecords().catch((e) => console.error(`purge failed: ${(e as Error).name}`));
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
export async function analyzeImpactAction(payload: AnalyzeImpactPayload) {
  const fromInput = payload.issueKey?.trim().toUpperCase();
  const fromContext = payload.context?.jira?.issueKey;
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
