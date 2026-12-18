/**
 * ChangeRadar backend entry point.
 *
 * Exports:
 * - handler: resolver functions the Custom UI panel calls through invoke().
 * - analyzeImpactAction: the Rovo agent's read-only action.
 *
 * Phase 0 skeleton: both read a Jira issue and its links as the current user.
 * The real retrieval, scoring and evidence pipeline arrives in Phase 2.
 */
import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';

/** A Jira issue link as returned by the REST API (only the fields we use). */
interface JiraIssueLink {
  type: { inward: string; outward: string };
  inwardIssue?: { key: string; fields?: { summary?: string } };
  outwardIssue?: { key: string; fields?: { summary?: string } };
}

/** The small summary both the panel and the agent receive in Phase 0. */
export interface IssueSummary {
  issueKey: string;
  summary: string;
  links: { relation: string; key: string; summary: string }[];
}

const ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9_]+-\d+$/;

/** Reads one issue and its links, as the current user, so Jira permissions apply. */
async function readIssueSummary(issueKey: string): Promise<IssueSummary> {
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,issuelinks`);
  if (!res.ok) {
    throw new Error(`Jira returned ${res.status} for ${issueKey}`);
  }
  const data = (await res.json()) as {
    key: string;
    fields: { summary: string; issuelinks?: JiraIssueLink[] };
  };

  const links = (data.fields.issuelinks ?? []).map((link) => {
    const other = link.outwardIssue ?? link.inwardIssue;
    const relation = link.outwardIssue ? link.type.outward : link.type.inward;
    return { relation, key: other?.key ?? '?', summary: other?.fields?.summary ?? '' };
  });

  // Log ids and counts only, never issue text.
  console.log(`readIssueSummary ${data.key}: ${links.length} links`);
  return { issueKey: data.key, summary: data.fields.summary, links };
}

const resolver = new Resolver();

/** Panel call: summary of the issue the panel is open on (key comes from Forge context, not the client). */
resolver.define('getIssueSummary', async (req) => {
  const issueKey = (req.context.extension as { issue?: { key?: string } }).issue?.key;
  if (!issueKey) {
    throw new Error('No issue in context');
  }
  return readIssueSummary(issueKey);
});

export const handler = resolver.getDefinitions();

/** Payload Rovo passes to the action: the declared inputs plus optional product context. */
interface AnalyzeImpactPayload {
  issueKey?: string;
  context?: { jira?: { issueKey?: string | number } };
}

/**
 * Rovo action: returns the evidence for an issue. Read-only.
 * The LLM fills issueKey from the chat, so validate it and fall back to the issue in context.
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

  if (!issueKey) {
    return { error: 'Please give a valid Jira issue key, for example AUTH-12.' };
  }
  try {
    return await readIssueSummary(issueKey);
  } catch {
    return { error: `Could not read ${issueKey}. It may not exist, or you may not have access to it.` };
  }
}
