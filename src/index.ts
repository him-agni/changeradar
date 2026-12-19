/**
 * ChangeRadar backend entry point.
 *
 * - handler: resolvers the Custom UI panel calls through invoke().
 *   analyzeIssue: impact analysis for the issue the panel is open on (cached by issue update time).
 *   loadDemo: the same analysis over the bundled demo story, with no Jira or Confluence calls.
 *   approveAndPost: the only write. Posts the approved comment (and optional follow-up tasks) as the user.
 *   getLastPost: the audit record of the last approved post on this issue.
 * - analyzeImpactAction: the Rovo agent's read-only action, returning the same evidence.
 */
import Resolver from '@forge/resolver';
import { analyze } from './core/analyze';
import { demoBundle } from './demo/fixtureBundle';
import { getChange, retrieve } from './retrieval/retrieve';
import { getCached, putCached } from './cache';
import { ApprovalError, planApproval, type ApprovalRequest } from './core/approval';
import { getLastPost, postApproval } from './write/post';
import type { ChangeInfo, ImpactResult } from './types';

const ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9_]+-\d+$/;

/** Full analysis for one issue, as the current user. Uses the cache unless force is set. */
export async function analyzeIssueKey(issueKey: string, force = false): Promise<ImpactResult & { cached: boolean }> {
  const { change, raw } = await getChange(issueKey);
  return analyzeChange(change, raw, force);
}

async function analyzeChange(
  change: ChangeInfo,
  raw: Parameters<typeof retrieve>[1],
  force: boolean,
): Promise<ImpactResult & { cached: boolean }> {
  const started = Date.now();
  const issueKey = change.key;
  if (!force) {
    const cached = await getCached(issueKey, change.updated);
    if (cached) return { ...cached, cached: true };
  }
  const bundle = await retrieve(change, raw);
  const result = analyze(bundle, 'rules');
  await putCached(result);
  // Ids and counts only, never issue text.
  console.log(
    `analyze ${issueKey}: ${result.stats.candidates} candidates, ${result.stats.shown} shown, ${Date.now() - started} ms; ${bundle.notes.join('; ')}`,
  );
  return { ...result, cached: false };
}

const resolver = new Resolver();

/** The issue key comes from Forge's context, never from the client payload. */
function contextIssueKey(context: Record<string, unknown>): string {
  const issueKey = (context.extension as { issue?: { key?: string } } | undefined)?.issue?.key;
  if (!issueKey) throw new Error('No issue in context');
  return issueKey;
}

resolver.define('analyzeIssue', async (req) => {
  const issueKey = contextIssueKey(req.context);
  const force = Boolean((req.payload as { force?: boolean } | undefined)?.force);
  return analyzeIssueKey(issueKey, force);
});

resolver.define('loadDemo', async () => ({ ...analyze(demoBundle(), 'demo'), cached: false }));

/**
 * The only write path. Refuses without the approval flag, then checks every person and follow-up
 * against the server's own analysis (from the cache when the issue is unchanged), so the client
 * can drop or reword but never add.
 */
resolver.define('approveAndPost', async (req) => {
  const issueKey = contextIssueKey(req.context);
  const request = (req.payload ?? {}) as ApprovalRequest;
  if (request.approved !== true) return { ok: false, error: 'Nothing is posted without your approval.' };
  try {
    const { change, raw } = await getChange(issueKey);
    const result = await analyzeChange(change, raw, false);
    const plan = planApproval(request, result);
    const posted = await postApproval(plan, {
      projectKey: change.projectKey,
      siteUrl: typeof req.context.siteUrl === 'string' ? req.context.siteUrl : undefined,
      accountId: typeof req.context.accountId === 'string' ? req.context.accountId : undefined,
    });
    return { ok: true, ...posted };
  } catch (e) {
    if (e instanceof ApprovalError) return { ok: false, error: e.message };
    console.error(`approveAndPost ${issueKey} failed: ${(e as Error).message}`);
    return { ok: false, error: 'Posting failed. You may not have permission to comment on this issue or create tasks in this project.' };
  }
});

// Wrapped in an object: a bare null result may reach the panel as {} through the bridge.
resolver.define('getLastPost', async (req) => ({ lastPost: (await getLastPost(contextIssueKey(req.context))) ?? null }));

export const handler = resolver.getDefinitions();

interface AnalyzeImpactPayload {
  issueKey?: string;
  context?: { jira?: { issueKey?: string | number } };
}

/** Compact, evidence-first view of a result for the Rovo agent. */
function forAgent(r: ImpactResult) {
  const edges = new Map(r.edges.map((e) => [e.id, e]));
  return {
    issueKey: r.issueKey,
    change: { before: r.change.before?.title, after: r.change.after.title, introduces: r.change.addedTerms },
    summary: r.summary,
    items: r.items.slice(0, 15).map((i) => ({
      id: i.nodeId,
      type: i.type,
      title: i.title,
      status: i.status,
      owner: i.owner?.displayName,
      ruleVerdict: i.verdict,
      confidence: i.confidence,
      reason: i.reason,
      evidence: i.edgeIds.map((id) => {
        const e = edges.get(id)!;
        return { edgeId: id, relation: e.relation, kind: e.kind, source: e.evidence.origin, snippet: e.evidence.snippet };
      }),
    })),
    peopleToNotify: r.notifications.map((n) => ({ name: n.displayName, items: n.nodeIds })),
  };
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
