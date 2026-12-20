/**
 * The approval step, without side effects: checks what the user approved against the analysis,
 * and builds the Jira comment (Atlassian Document Format) and follow-up task text.
 *
 * The client can only choose from the analysis: it may drop people, edit their message, and pick
 * follow-up items, but every account id and node id must come from the server's own result.
 *
 * What is posted is exactly what was reviewed: the panel renders the plan with the same code
 * (commentText, taskText) and sends its digest; the server rebuilds the plan from a fresh analysis
 * and posts only if the digest matches.
 */
import { absoluteUrl, itemName } from './links';
import type { ImpactItem, ImpactResult } from '../types';

export const MAX_INTRO = 1500;
export const MAX_MESSAGE = 600;
export const MAX_FOLLOW_UPS = 8;

/** What the panel sends when the user clicks Approve and post. */
export interface ApprovalRequest {
  approved?: unknown;
  intro?: unknown;
  notify?: unknown;
  followUps?: unknown;
  /** Include the "What ChangeRadar flagged" list (titles, owners and reasons) in the comment. Off unless true. */
  includeFlagged?: unknown;
  /** planDigest of the plan the user reviewed. */
  digest?: unknown;
}

export interface ApprovedNote {
  accountId: string;
  displayName?: string;
  message: string;
  nodeIds: string[];
}

export interface ApprovalPlan {
  issueKey: string;
  intro: string;
  notes: ApprovedNote[];
  /** Items to open a follow-up task for, each with an owner. */
  followUps: ImpactItem[];
  /**
   * Listed in the comment when the user includes the flagged list: every affected item, plus maybe
   * items owned by someone mentioned or picked for follow-up. Empty otherwise.
   */
  listed: ImpactItem[];
}

export class ApprovalError extends Error {
  /** True when the request names something the fresh analysis no longer has: the user must review again. */
  constructor(
    message: string,
    readonly stale = false,
  ) {
    super(message);
  }
}

/** Plain text only: trims, collapses runs of blank lines and caps the length. */
function clean(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

/**
 * Checks the request against the server's result and returns exactly what will be written.
 * With preview, skips the approval and demo checks so the panel can show what would be posted.
 */
export function planApproval(req: ApprovalRequest, result: ImpactResult, opts: { preview?: boolean } = {}): ApprovalPlan {
  if (!opts.preview) {
    if (req.approved !== true) throw new ApprovalError('Nothing is posted without your approval.');
    if (result.source !== 'rules') throw new ApprovalError('Demo results cannot be posted.');
  }

  const drafted = new Map(result.notifications.map((n) => [n.accountId, n]));
  const notes: ApprovedNote[] = [];
  for (const raw of Array.isArray(req.notify) ? req.notify : []) {
    const accountId = (raw as { accountId?: unknown })?.accountId;
    const draft = typeof accountId === 'string' ? drafted.get(accountId) : undefined;
    if (!draft) throw new ApprovalError('A person in the request is not in the analysis.', true);
    if (notes.some((n) => n.accountId === draft.accountId)) continue;
    const message = clean((raw as { message?: unknown }).message, MAX_MESSAGE) || draft.message;
    notes.push({ accountId: draft.accountId, displayName: draft.displayName, message, nodeIds: draft.nodeIds });
  }

  const flagged = result.items.filter((i) => i.verdict !== 'unaffected');
  const byId = new Map(flagged.map((i) => [i.nodeId, i]));
  const followUps: ImpactItem[] = [];
  for (const id of Array.isArray(req.followUps) ? req.followUps : []) {
    const item = typeof id === 'string' ? byId.get(id) : undefined;
    if (!item) throw new ApprovalError('A follow-up in the request is not an affected or maybe item.', true);
    if (!followUps.includes(item)) followUps.push(item);
  }
  if (followUps.length > MAX_FOLLOW_UPS) throw new ApprovalError(`At most ${MAX_FOLLOW_UPS} follow-up tasks at a time.`);

  const intro = clean(req.intro, MAX_INTRO);
  if (notes.length === 0 && followUps.length === 0 && !intro) throw new ApprovalError('There is nothing to post.');
  const mentioned = new Set(notes.flatMap((n) => n.nodeIds));
  const listed =
    req.includeFlagged === true ? flagged.filter((i) => i.verdict === 'affected' || mentioned.has(i.nodeId) || followUps.includes(i)) : [];
  return { issueKey: result.issueKey, intro, notes, followUps, listed };
}

/** The default intro the panel pre-fills. */
export function defaultIntro(result: ImpactResult): string {
  const { before, after } = result.change;
  const what =
    before && before.title !== after.title ? `is changing from "${before.title}" to "${after.title}"` : `is changing ("${after.title}")`;
  return `Heads-up: ${result.issueKey} ${what}. ChangeRadar found work that may be affected. Please check your items before this change is approved.`;
}

// ---------- Atlassian Document Format ----------

type Adf = Record<string, unknown>;

const text = (t: string, marks?: Adf[]): Adf => (marks ? { type: 'text', text: t, marks } : { type: 'text', text: t });
const paragraph = (...content: Adf[]): Adf => ({ type: 'paragraph', content });
const bullets = (items: Adf[][]): Adf => ({
  type: 'bulletList',
  content: items.map((content) => ({ type: 'listItem', content: [paragraph(...content)] })),
});

/** Text with a link when the URL can be made absolute; plain text otherwise (demo URLs, no site URL). */
function linked(label: string, url: string | undefined, siteUrl: string | undefined): Adf {
  const href = absoluteUrl(url, siteUrl);
  return href ? text(label, [{ type: 'link', attrs: { href } }]) : text(label);
}

/** Plain text with line breaks kept. */
function multiline(t: string): Adf[] {
  return t
    .split('\n')
    .flatMap((line, i) => (i === 0 ? [text(line)] : [{ type: 'hardBreak' }, text(line)]))
    .filter((n) => n.text !== '');
}

export interface CreatedTask {
  key: string;
  nodeId: string;
  /** Whether Jira accepted the owner as assignee. */
  assigned: boolean;
  /** Whether the task was linked to the changed issue. */
  linked: boolean;
}

/** The comment posted on the changed issue. */
export function buildComment(plan: ApprovalPlan, siteUrl: string | undefined, created: CreatedTask[]): Adf {
  const content: Adf[] = [];
  if (plan.intro) content.push(paragraph(...multiline(plan.intro)));

  if (plan.notes.length > 0) {
    content.push(
      bullets(
        plan.notes.map((n) => [
          { type: 'mention', attrs: { id: n.accountId, text: `@${n.displayName ?? 'user'}` } },
          text(' '),
          ...multiline(n.message),
        ]),
      ),
    );
  }

  if (created.length > 0) {
    // Right after the mentions, so the new tasks are not lost below the flagged list.
    content.push(paragraph(text(created.length === 1 ? 'Follow-up task created' : 'Follow-up tasks created', [{ type: 'strong' }])));
    content.push(
      bullets(
        created.map((t) => {
          const item = plan.followUps.find((i) => i.nodeId === t.nodeId);
          const about = item ? ` to check ${item.type === 'issue' ? item.nodeId : `"${item.title}"`}` : '';
          // Says what actually happened: Jira may refuse the assignee or the link.
          const owner = t.assigned && item?.owner?.displayName ? `, assigned to ${item.owner.displayName}` : ', not assigned';
          const link = t.linked ? '' : `; not linked to ${plan.issueKey}`;
          return [linked(t.key, `/browse/${t.key}`, siteUrl), text(`${about}${owner}${link}.`)];
        }),
      ),
    );
  }

  if (plan.listed.length > 0) {
    content.push(paragraph(text('What ChangeRadar flagged', [{ type: 'strong' }])));
    content.push(
      bullets(
        plan.listed.map((i) => [
          text(i.verdict === 'affected' ? 'Affected: ' : 'Maybe: ', [{ type: 'strong' }]),
          linked(itemName(i), i.url, siteUrl),
          text(` (${i.owner?.displayName ?? 'no owner'}). ${i.reason}`),
        ]),
      ),
    );
  }

  content.push(
    paragraph(
      text(
        'Found by ChangeRadar from Jira links, Jira search and Confluence search, with evidence for each item. Reviewed and approved by the author before posting.',
        [{ type: 'em' }],
      ),
    ),
  );
  return { type: 'doc', version: 1, content };
}

/** Label put on follow-up tasks that ChangeRadar creates, so later analyses skip them. */
export const FOLLOW_UP_LABEL = 'changeradar-follow-up';

const taskSuffix = (changeKey: string) => ` against the ${changeKey} change`;

/** A task ChangeRadar created for this change: labelled, or (for ones made before the label) titled the way buildTask titles it. */
export function isOwnFollowUp(issue: { summary: string; labels?: string[] }, changeKey: string): boolean {
  if (issue.labels?.includes(FOLLOW_UP_LABEL)) return true;
  return issue.summary.startsWith('Check ') && issue.summary.endsWith(taskSuffix(changeKey));
}

/** Summary and description for one follow-up task. */
export function buildTask(item: ImpactItem, changeKey: string, siteUrl: string | undefined): { summary: string; description: Adf } {
  const suffix = taskSuffix(changeKey);
  const name = item.type === 'issue' ? item.nodeId : `"${item.title}"`;
  const summary = `Check ${name.slice(0, 250 - 'Check '.length - suffix.length)}${suffix}`;
  const description: Adf = {
    type: 'doc',
    version: 1,
    content: [
      paragraph(
        text(`${changeKey} is changing, and ChangeRadar flagged `),
        linked(itemName(item), item.url, siteUrl),
        text(` as ${item.verdict === 'affected' ? 'likely affected' : 'possibly affected'}.`),
      ),
      paragraph(text('Why: ', [{ type: 'strong' }]), text(item.reason)),
      paragraph(text('Suggested: ', [{ type: 'strong' }]), text(item.suggestedAction)),
      paragraph(text('Change: '), linked(changeKey, `/browse/${changeKey}`, siteUrl)),
    ],
  };
  return { summary, description };
}

/**
 * What ChangeRadar keeps after a post: ids and counts only. No text and no account ids, so the app
 * stores no personal data; the Jira comment itself records who posted it and who was mentioned.
 */
export interface PostRecord {
  issueKey: string;
  postedAt: string;
  commentId: string;
  mentionedCount: number;
  /** Keys of the follow-up tasks created. */
  followUps: string[];
  flaggedItems: number;
  /** planDigest of what was posted, to refuse an accidental repeat. A hash, not text. */
  digest: string;
  algorithm: string;
}

export function buildPostRecord(
  plan: ApprovalPlan,
  post: { commentId: string; created: CreatedTask[]; postedAt: string; digest: string; algorithm: string },
): PostRecord {
  return {
    issueKey: plan.issueKey,
    postedAt: post.postedAt,
    commentId: post.commentId,
    mentionedCount: plan.notes.length,
    followUps: post.created.map((c) => c.key),
    flaggedItems: plan.listed.length,
    digest: post.digest,
    algorithm: post.algorithm,
  };
}

// ---------- Review: the exact text, and its digest ----------

/** Stands in for a task key in the preview, before the task exists. */
export const NEW_TASK = '(new task)';

/** The tasks as the comment will list them, assuming Jira accepts each owner and link. */
export function expectedTasks(plan: ApprovalPlan): CreatedTask[] {
  return plan.followUps.map((i) => ({ key: NEW_TASK, nodeId: i.nodeId, assigned: !!i.owner, linked: true }));
}

/** Plain text of an ADF document as built here: paragraphs, bullet lists, mentions, links and line breaks. */
export function adfToText(node: Adf): string {
  const inline = (n: Adf): string =>
    n.type === 'text'
      ? String(n.text ?? '')
      : n.type === 'mention'
        ? String((n.attrs as Adf | undefined)?.text ?? '@user')
        : n.type === 'hardBreak'
          ? '\n'
          : ((n.content as Adf[] | undefined) ?? []).map(inline).join('');
  const block = (n: Adf): string[] => {
    const children = (n.content as Adf[] | undefined) ?? [];
    if (n.type === 'paragraph') return [children.map(inline).join('')];
    if (n.type === 'bulletList')
      return [children.map((li) => `• ${((li.content as Adf[] | undefined) ?? []).flatMap(block).join(' ')}`).join('\n')];
    return children.flatMap(block);
  };
  return block(node).join('\n\n');
}

/** Exactly what will be posted, as the reviewer sees it. */
export function commentText(plan: ApprovalPlan): string {
  return adfToText(buildComment(plan, undefined, expectedTasks(plan)));
}

export function taskText(plan: ApprovalPlan): { summary: string; description: string }[] {
  return plan.followUps.map((i) => {
    const t = buildTask(i, plan.issueKey, undefined);
    return { summary: t.summary, description: adfToText(t.description) };
  });
}

/**
 * A fingerprint of everything the plan writes: the text, who is mentioned and assigned, and what is
 * linked. The server posts only if its fresh plan has the digest the user reviewed. Not a secret:
 * it detects change, it does not authenticate. Authorization is Jira's, as the user.
 */
export function planDigest(plan: ApprovalPlan): string {
  const tasks = plan.followUps.map((i) => [i.nodeId, i.owner?.accountId ?? null, buildTask(i, plan.issueKey, undefined)]);
  const listed = plan.listed.map((i) => [i.nodeId, i.verdict, itemName(i), i.url, i.owner?.displayName ?? null, i.reason]);
  const notes = plan.notes.map((n) => [n.accountId, n.displayName ?? null, n.message, n.nodeIds]);
  return hash(JSON.stringify([plan.issueKey, plan.intro, notes, tasks, listed]));
}

/** cyrb53: a fast 53-bit string hash, as 14 hex digits. */
function hash(str: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}
