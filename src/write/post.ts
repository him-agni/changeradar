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

const lastPostKey = (issueKey: string) => `post:${issueKey}`;
const historyKey = (issueKey: string, postedAt: string) => `post:${issueKey}:${postedAt}`;

async function jira(path: ReturnType<typeof route>, method: string, body?: unknown) {
  const res = await api.asUser().requestJira(path, {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = res.status === 204 ? undefined : await res.json().catch(() => undefined);
  return { ok: res.ok, status: res.status, json };
}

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
    let res = await jira(route`/rest/api/3/issue`, 'POST', { fields: { ...required, ...optional } });
    if (!res.ok) {
      // The owner may not be assignable, or labels may not be on the create screen: keep only what is required.
      const rejected = Object.keys((res.json as { errors?: Record<string, unknown> } | undefined)?.errors ?? {});
      console.warn(
        `follow-up for ${item.nodeId}: retrying without optional fields after status ${res.status} (${rejected.join(', ') || 'none'})`,
      );
      res = await jira(route`/rest/api/3/issue`, 'POST', { fields: required });
    }
    const key = (res.json as { key?: string } | undefined)?.key;
    if (!res.ok || !key) {
      // Field names only: Jira's error values can echo issue text.
      const fields = Object.keys((res.json as { errors?: Record<string, unknown> } | undefined)?.errors ?? {});
      console.warn(`follow-up for ${item.nodeId} failed with status ${res.status}; fields: ${fields.join(', ') || 'none'}`);
      failed.push(item.nodeId);
      continue;
    }
    created.push({ key, nodeId: item.nodeId });
    // "Relates" exists on every site by default; a failed link still leaves the task.
    const link = await jira(route`/rest/api/3/issueLink`, 'POST', {
      type: { name: 'Relates' },
      inwardIssue: { key },
      outwardIssue: { key: plan.issueKey },
    });
    if (!link.ok) console.warn(`link ${key} to ${plan.issueKey} failed with status ${link.status}`);
  }
  return { created, failed };
}

export async function postApproval(plan: ApprovalPlan, ctx: { projectKey: string; siteUrl?: string }): Promise<PostResult> {
  const { created, failed } = await createFollowUps(plan, ctx.projectKey, ctx.siteUrl);

  const res = await jira(route`/rest/api/3/issue/${plan.issueKey}/comment`, 'POST', { body: buildComment(plan, ctx.siteUrl, created) });
  const commentId = (res.json as { id?: string } | undefined)?.id;
  if (!res.ok || !commentId) throw new Error(`Comment failed with status ${res.status}`);

  const postedAt = new Date().toISOString();
  const record = buildPostRecord(plan, { commentId, created, postedAt, algorithm: ALGORITHM_VERSION });
  await kvs.set(historyKey(plan.issueKey, postedAt), record);
  await kvs.set(lastPostKey(plan.issueKey), record);
  console.log(
    `posted ${plan.issueKey}: comment ${commentId}, ${record.mentionedCount} mentions, ` +
      `${plan.followUps.length} follow-ups asked, ${created.length} created, ${failed.length} failed`,
  );

  return {
    commentId,
    commentUrl: `/browse/${plan.issueKey}?focusedCommentId=${commentId}`,
    created,
    failedFollowUps: failed,
    postedAt,
  };
}

export async function getLastPost(issueKey: string): Promise<PostRecord | undefined> {
  return kvs.get<PostRecord>(lastPostKey(issueKey));
}

const PURGED = 'migration:no-personal-data';
/** Key prefixes of records from earlier versions: cached results and post records that held names and account ids. */
const LEGACY_PREFIXES = ['impact:', 'audit:', 'lastPost:'];

/**
 * Deletes records written by earlier versions, which stored personal data. Runs until they are
 * gone, then costs one read. Only installs that ran those versions have any.
 */
export async function purgeLegacyRecords(): Promise<void> {
  if (await kvs.get<boolean>(PURGED)) return;
  let deleted = 0;
  for (const prefix of LEGACY_PREFIXES) {
    let cursor: string | undefined;
    do {
      let query = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(50);
      if (cursor) query = query.cursor(cursor);
      const page = await query.getMany();
      await Promise.all(page.results.map((r) => kvs.delete(r.key)));
      deleted += page.results.length;
      cursor = page.nextCursor;
    } while (cursor);
  }
  await kvs.set(PURGED, true);
  console.log(`purged ${deleted} legacy records`);
}
