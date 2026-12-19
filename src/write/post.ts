/**
 * The only code that writes to Jira, called after the user approves in the panel. All calls run
 * as the user, so Jira's own permissions decide what is allowed. Follow-up tasks are created
 * first so the comment can link them; a task that fails does not stop the comment.
 */
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { ALGORITHM_VERSION } from '../core/analyze';
import { buildComment, buildTask, FOLLOW_UP_LABEL, type ApprovalPlan, type CreatedTask } from '../core/approval';

export interface PostResult {
  commentId: string;
  commentUrl: string;
  created: CreatedTask[];
  /** Items whose follow-up task could not be created. */
  failedFollowUps: string[];
  postedAt: string;
}

/** What is kept for audit: ids and counts only, never the text. */
export interface AuditRecord {
  issueKey: string;
  postedAt: string;
  postedBy?: string;
  commentId: string;
  mentioned: string[];
  followUps: string[];
  flaggedItems: number;
  algorithm: string;
}

const lastPostKey = (issueKey: string) => `lastPost:${issueKey}`;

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

export async function postApproval(
  plan: ApprovalPlan,
  ctx: { projectKey: string; siteUrl?: string; accountId?: string },
): Promise<PostResult> {
  const { created, failed } = await createFollowUps(plan, ctx.projectKey, ctx.siteUrl);

  const res = await jira(route`/rest/api/3/issue/${plan.issueKey}/comment`, 'POST', { body: buildComment(plan, ctx.siteUrl, created) });
  const commentId = (res.json as { id?: string } | undefined)?.id;
  if (!res.ok || !commentId) throw new Error(`Comment failed with status ${res.status}`);

  const postedAt = new Date().toISOString();
  const audit: AuditRecord = {
    issueKey: plan.issueKey,
    postedAt,
    postedBy: ctx.accountId,
    commentId,
    mentioned: plan.notes.map((n) => n.accountId),
    followUps: created.map((c) => c.key),
    flaggedItems: plan.listed.length,
    algorithm: ALGORITHM_VERSION,
  };
  await kvs.set(`audit:${plan.issueKey}:${postedAt}`, audit);
  await kvs.set(lastPostKey(plan.issueKey), audit);
  console.log(
    `posted ${plan.issueKey}: comment ${commentId}, ${audit.mentioned.length} mentions, ` +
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

export async function getLastPost(issueKey: string): Promise<AuditRecord | undefined> {
  return kvs.get<AuditRecord>(lastPostKey(issueKey));
}
