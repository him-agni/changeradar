/**
 * The write path with Jira and storage mocked: partial failures are reported, not lost; a stored-record
 * failure does not undo a posted comment; repeats and concurrent posts are refused; and a task is
 * retried only when Jira refused nothing but the optional fields.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ request: vi.fn(), store: new Map<string, unknown>(), failSet: false }));
vi.mock('@forge/api', () => ({
  default: { asUser: () => ({ requestJira: mocks.request }) },
  route: (parts: TemplateStringsArray, ...values: unknown[]) => parts.reduce((s, p, i) => s + p + (values[i] ?? ''), ''),
}));
vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (k: string) => mocks.store.get(k),
    set: async (k: string, v: unknown, opts?: { keyPolicy?: string }) => {
      if (mocks.failSet && k.startsWith('post:')) throw new Error('Storage unavailable');
      if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && mocks.store.has(k)) throw new Error('Key already exists');
      mocks.store.set(k, v);
    },
    delete: async (k: string) => void mocks.store.delete(k),
  },
  WhereConditions: {},
}));

import { analyze } from '../src/core/analyze';
import { planApproval, planDigest } from '../src/core/approval';
import { demoBundle } from '../src/demo/fixtureBundle';
import { PostError, postApproval } from '../src/write/post';

const result = analyze(demoBundle(), 'rules');
// Real-looking account ids: demo owners (demo:...) are never assigned.
for (const i of result.items) if (i.owner) i.owner = { ...i.owner, accountId: i.owner.accountId.replace(/^demo:/, '') };
const item = result.items.find((i) => i.type === 'issue' && i.verdict === 'affected')!;
const ctx = { projectKey: 'AUTH' };
const response = (status: number, body?: unknown) => ({ ok: status < 400, status, json: async () => body });
const types = response(200, { issueTypes: [{ id: '10001', name: 'Task' }] });
const calls = () => mocks.request.mock.calls.map((c) => `${c[1].method} ${c[0]}`);

beforeEach(() => {
  mocks.request.mockReset();
  mocks.store.clear();
  mocks.failSet = false;
});

describe('posting an approved plan', () => {
  it('reports the created task when the comment is refused (audit S3)', async () => {
    const plan = planApproval({ approved: true, followUps: [item.nodeId] }, result);
    mocks.request
      .mockResolvedValueOnce(types)
      .mockResolvedValueOnce(response(201, { key: 'AUTH-99' }))
      .mockResolvedValueOnce(response(201))
      .mockResolvedValueOnce(response(403, {}));
    const error = await postApproval(plan, planDigest(plan), ctx).catch((e) => e);
    expect(error).toBeInstanceOf(PostError);
    expect(error.detail.created).toEqual([{ key: 'AUTH-99', nodeId: item.nodeId, assigned: true, linked: true }]);
    expect(mocks.store.has('posting:AUTH-12')).toBe(false);
  });

  it('counts a posted comment as posted when saving the record fails, and refuses an immediate repeat', async () => {
    const plan = planApproval({ approved: true, intro: 'Approved' }, result);
    mocks.request.mockResolvedValue(response(201, { id: '10001' }));
    mocks.failSet = true;
    const posted = await postApproval(plan, planDigest(plan), ctx);
    expect(posted.commentId).toBe('10001');

    mocks.failSet = false;
    await postApproval(plan, planDigest(plan), ctx);
    expect(mocks.request).toHaveBeenCalledTimes(2);
    const repeat = await postApproval(plan, planDigest(plan), ctx).catch((e) => e);
    expect(repeat).toBeInstanceOf(PostError);
    expect(repeat.detail).toMatchObject({ duplicate: true, commentUrl: '/browse/AUTH-12?focusedCommentId=10001' });
    expect(mocks.request).toHaveBeenCalledTimes(2);
  });

  it('refuses while another post for the issue is running', async () => {
    const plan = planApproval({ approved: true, intro: 'Approved' }, result);
    mocks.store.set('posting:AUTH-12', { startedAt: Date.now() });
    await expect(postApproval(plan, planDigest(plan), ctx)).rejects.toThrow('still in progress');
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it('lets only one of two simultaneous posts through, and replaces an abandoned lock', async () => {
    const plan = planApproval({ approved: true, intro: 'Approved' }, result);
    mocks.request.mockResolvedValue(response(201, { id: '10005' }));
    const outcomes = await Promise.allSettled([postApproval(plan, planDigest(plan), ctx), postApproval(plan, 'other', ctx)]);
    expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    expect(mocks.request).toHaveBeenCalledTimes(1);

    mocks.store.clear();
    mocks.store.set('posting:AUTH-12', { startedAt: Date.now() - 10 * 60 * 1000 });
    await expect(postApproval(plan, planDigest(plan), ctx)).resolves.toMatchObject({ commentId: '10005' });
  });

  it('stores ids, counts and the digest under one key per issue', async () => {
    const plan = planApproval({ approved: true, intro: 'Approved' }, result);
    mocks.request.mockResolvedValue(response(201, { id: '10002' }));
    await postApproval(plan, planDigest(plan), ctx);
    expect([...mocks.store.keys()]).toEqual(['post:AUTH-12']);
    expect(mocks.store.get('post:AUTH-12')).toMatchObject({ commentId: '10002', digest: planDigest(plan) });
  });
});

describe('creating follow-up tasks', () => {
  const plan = planApproval({ approved: true, followUps: [item.nodeId] }, result);

  it('retries without the assignee when Jira refuses only that, and says the task is not assigned', async () => {
    mocks.request
      .mockResolvedValueOnce(types)
      .mockResolvedValueOnce(response(400, { errors: { assignee: 'User cannot be assigned' } }))
      .mockResolvedValueOnce(response(201, { key: 'AUTH-99' }))
      .mockResolvedValueOnce(response(400))
      .mockResolvedValueOnce(response(201, { id: '10003' }));
    const posted = await postApproval(plan, planDigest(plan), ctx);
    expect(posted.created).toEqual([{ key: 'AUTH-99', nodeId: item.nodeId, assigned: false, linked: false }]);
    const retry = JSON.parse(mocks.request.mock.calls[2][1].body).fields;
    expect(retry.assignee).toBeUndefined();
    expect(retry.labels).toEqual(['changeradar-follow-up']);
    const comment = mocks.request.mock.calls[4][1].body;
    expect(comment).toContain('not assigned; not linked to AUTH-12');
  });

  it('does not retry other failures', async () => {
    mocks.request
      .mockResolvedValueOnce(types)
      .mockResolvedValueOnce(response(400, { errors: { summary: 'Summary is required' } }))
      .mockResolvedValueOnce(response(201, { id: '10004' }));
    const posted = await postApproval(plan, planDigest(plan), ctx);
    expect(posted.failedFollowUps).toEqual([item.nodeId]);
    expect(calls().filter((c) => c === 'POST /rest/api/3/issue')).toHaveLength(1);
  });
});
