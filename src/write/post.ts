/**
 * The only code that writes to Jira, called after the user approves in the panel. All calls run
 * as the user, so Jira's own permissions decide what is allowed. Follow-up tasks are created
 * first so the comment can link them; a task that fails does not stop the comment.
 */
import api, { route } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import { ALGORITHM_VERSION } from '../core/analyze';
import {
  buildComment,
  buildPostRecord,
  buildTask,
  FOLLOW_UP_LABEL,
  type ApprovalPlan,
  type CreatedTask,
  type PostRecord,
} from '../core/approval';

export interface PostResult {
  commentId: string;
  commentUrl: string;
  created: CreatedTask[];
  /** Items whose follow-up task could not be created. */
  failedFollowUps: string[];
  postedAt: string;
}

/** A post that stopped or was refused, with whatever was already done, so the panel can say so. */
export class PostError extends Error {
  constructor(
    message: string,
    readonly detail: { created?: CreatedTask[]; commentUrl?: string; duplicate?: boolean } = {},
  ) {
    super(message);
  }
}

const lastPostKey = (issueKey: string) => `post:${issueKey}`;
const lockKey = (issueKey: string) => `posting:${issueKey}`;
const commentUrl = (issueKey: string, commentId: string) => `/browse/${issueKey}?focusedCommentId=${commentId}`;

/** A post for the same issue started this recently is treated as still running. */
const LOCK_MS = 2 * 60 * 1000;
/** The same reviewed content posted this recently is a repeat, not a new heads-up. */
const REPEAT_MS = 10 * 60 * 1000;

async function jira(path: ReturnType<typeof route>, method: string, body?: unknown) {
  const res = await api.asUser().requestJira(path, {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = res.status === 204 ? undefined : await res.json().catch(() => undefined);
  return { ok: res.ok, status: res.status, json };
}

/** Field names Jira rejected. Names only: Jira's error values can echo issue text. */
const rejectedFields = (json: unknown) => Object.keys((json as { errors?: Record<string, unknown> } | undefined)?.errors ?? {});

/** The project's Task type, or its first standard (non-subtask, non-epic) type. */
async function taskTypeId(projectKey: string): Promise<string | undefined> {
  const res = await jira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`, 'GET');
  if (!res.ok) {
    console.warn(`issue types for ${projectKey} failed with status ${res.status}`);
    return undefined;
  }
  const body = res.json as { issueTypes?: TypeInfo[]; values?: TypeInfo[] } | undefined;
  const types = body?.issueTypes ?? body?.values ?? [];
  const standard = types.filter((t) => !t.subtask && t.name.toLowerCase() !== 'epic');
  return (standard.find((t) => t.name.toLowerCase() === 'task') ?? standard[0])?.id;
}

interface TypeInfo {
  id: string;
  name: string;
  subtask?: boolean;
}

/** Optional fields Jira may refuse (owner not assignable, labels not on the create screen) without the task being wrong. */
const OPTIONAL_FIELDS = new Set(['assignee', 'labels']);

async function createFollowUps(plan: ApprovalPlan, projectKey: string, siteUrl: string | undefined) {
  const created: CreatedTask[] = [];
  const failed: string[] = [];
  if (plan.followUps.length === 0) return { created, failed };

  const typeId = await taskTypeId(projectKey);
  if (!typeId) {
    console.warn(`follow-ups for ${plan.issueKey}: no task type found in ${projectKey}`);
    return { created, failed: plan.followUps.map((i) => i.nodeId) };
  }

  for (const item of plan.followUps) {
    const { summary, description } = buildTask(item, plan.issueKey, siteUrl);
    const required = { project: { key: projectKey }, issuetype: { id: typeId }, summary, description };
    const optional: Record<string, unknown> = { labels: [FOLLOW_UP_LABEL] };
    if (item.owner && !item.owner.accountId.startsWith('demo:')) optional.assignee = { accountId: item.owner.accountId };
    let assigned = 'assignee' in optional;
    let res = await jira(route`/rest/api/3/issue`, 'POST', { fields: { ...required, ...optional } });
    const rejected = rejectedFields(res.json);
    // Retry only when Jira refused nothing but the optional fields; any other failure is real.
    if (res.status === 400 && rejected.length > 0 && rejected.every((f) => OPTIONAL_FIELDS.has(f))) {
      console.warn(`follow-up for ${item.nodeId}: retrying without ${rejected.join(', ')}`);
      const kept = Object.fromEntries(Object.entries(optional).filter(([f]) => !rejected.includes(f)));
      assigned = 'assignee' in kept;
      res = await jira(route`/rest/api/3/issue`, 'POST', { fields: { ...required, ...kept } });
    }
    const key = (res.json as { key?: string } | undefined)?.key;
    if (!res.ok || !key) {
      console.warn(
        `follow-up for ${item.nodeId} failed with status ${res.status}; fields: ${rejectedFields(res.json).join(', ') || 'none'}`,
      );
      failed.push(item.nodeId);
      continue;
    }
    // "Relates" exists on every site by default; a failed link still leaves the task, and the comment says so.
    const link = await jira(route`/rest/api/3/issueLink`, 'POST', {
      type: { name: 'Relates' },
      inwardIssue: { key },
      outwardIssue: { key: plan.issueKey },
    });
    if (!link.ok) console.warn(`link ${key} to ${plan.issueKey} failed with status ${link.status}`);
    created.push({ key, nodeId: item.nodeId, assigned, linked: link.ok });
  }
  return { created, failed };
}

/**
 * Takes the post lock for an issue atomically: the write fails if another post holds it. Expired keys
 * can linger for a while, so a lock older than LOCK_MS is treated as abandoned and replaced.
 */
async function acquireLock(issueKey: string, now: number): Promise<boolean> {
  const take = () =>
    kvs.set(lockKey(issueKey), { startedAt: now }, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 5, unit: 'MINUTES' } }).then(
      () => true,
      () => false,
    );
  if (await take()) return true;
  const held = await kvs.get<{ startedAt: number }>(lockKey(issueKey));
  if (held && now - held.startedAt < LOCK_MS) return false;
  await kvs.delete(lockKey(issueKey));
  return take();
}

/** Storage is bookkeeping: once Jira has the comment, a storage failure must not turn the post into a failure. */
async function bestEffort(what: string, work: () => Promise<unknown>) {
  try {
    await work();
  } catch (e) {
    console.warn(`${what} failed: ${(e as Error).name}`);
  }
}

/**
 * Posts an approved plan. Refuses while another post for the issue is running, and refuses to repeat
 * the same reviewed content within a few minutes. If the comment fails after tasks were created, the
 * error carries the created tasks so the panel can show them.
 */
export async function postApproval(plan: ApprovalPlan, digest: string, ctx: { projectKey: string; siteUrl?: string }): Promise<PostResult> {
  const now = Date.now();
  if (!(await acquireLock(plan.issueKey, now))) {
    throw new PostError('Another post for this issue is still in progress. Wait a minute, then check the comments before trying again.');
  }
  const last = await getLastPost(plan.issueKey).catch(() => undefined);
  try {
    if (last?.digest === digest && now - Date.parse(last.postedAt) < REPEAT_MS) {
      throw new PostError('This heads-up was already posted a few minutes ago.', {
        duplicate: true,
        commentUrl: commentUrl(plan.issueKey, last.commentId),
      });
    }

    const { created, failed } = await createFollowUps(plan, ctx.projectKey, ctx.siteUrl);

    let res: Awaited<ReturnType<typeof jira>>;
    try {
      res = await jira(route`/rest/api/3/issue/${plan.issueKey}/comment`, 'POST', { body: buildComment(plan, ctx.siteUrl, created) });
    } catch {
      // No response: the comment may or may not exist.
      console.warn(`comment on ${plan.issueKey}: no response; ${created.length} tasks created`);
      throw new PostError('The comment may not have been posted. Check the comments on this issue before trying again.', { created });
    }
    const commentId = (res.json as { id?: string } | undefined)?.id;
    if (!res.ok || !commentId) {
      console.warn(`comment on ${plan.issueKey} failed with status ${res.status}; ${created.length} tasks created`);
      throw new PostError('The comment could not be posted. You may not have permission to comment on this issue.', { created });
    }

    const postedAt = new Date().toISOString();
    const record = buildPostRecord(plan, { commentId, created, postedAt, digest, algorithm: ALGORITHM_VERSION });
    await bestEffort('saving the post record', () => kvs.set(lastPostKey(plan.issueKey), record));
    console.log(
      `posted ${plan.issueKey}: comment ${commentId}, ${record.mentionedCount} mentions, ` +
        `${plan.followUps.length} follow-ups asked, ${created.length} created, ${failed.length} failed`,
    );
    return { commentId, commentUrl: commentUrl(plan.issueKey, commentId), created, failedFollowUps: failed, postedAt };
  } finally {
    await bestEffort('releasing the post lock', () => kvs.delete(lockKey(plan.issueKey)));
  }
}

export async function getLastPost(issueKey: string): Promise<PostRecord | undefined> {
  return kvs.get<PostRecord>(lastPostKey(issueKey));
}

const CLEANUP = 'migration:cleanup-2';
/**
 * Records from earlier versions: cached results and post records that held names and account ids
 * (impact:, audit:, lastPost:), and per-post history (post:KEY:time), now one record per issue.
 */
const LEGACY: { prefix: string; legacy: (key: string) => boolean }[] = [
  { prefix: 'impact:', legacy: () => true },
  { prefix: 'audit:', legacy: () => true },
  { prefix: 'lastPost:', legacy: () => true },
  { prefix: 'post:', legacy: (key) => key.split(':').length > 2 },
];
/** Pages of 50 keys handled per call, so cleanup never holds up the panel for long. */
const PAGES_PER_CALL = 4;

type CleanupState = { done: true } | { done: false; step: number; cursor?: string };

/**
 * Deletes records written by earlier versions, a few pages per call, resuming where it stopped.
 * Once finished it costs one read. Only installs that ran those versions have any.
 */
export async function purgeLegacyRecords(): Promise<void> {
  const saved = (await kvs.get<CleanupState>(CLEANUP)) ?? { done: false, step: 0 };
  if (saved.done) return;
  let step: number = saved.step;
  let cursor: string | undefined = saved.cursor;
  let deleted = 0;
  for (let pages = 0; pages < PAGES_PER_CALL && step < LEGACY.length; pages++) {
    const { prefix, legacy } = LEGACY[step];
    let query = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(50);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany();
    const old = page.results.filter((r) => legacy(r.key));
    await Promise.all(old.map((r) => kvs.delete(r.key)));
    deleted += old.length;
    cursor = page.nextCursor;
    if (!cursor) step += 1;
  }
  const done = step >= LEGACY.length;
  await kvs.set<CleanupState>(CLEANUP, done ? { done } : { done, step, cursor });
  console.log(`cleanup: deleted ${deleted} old records${done ? ', finished' : ', continuing next time'}`);
}
