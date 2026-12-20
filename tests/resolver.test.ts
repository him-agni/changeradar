/**
 * Integration: the real resolvers and Rovo action from src/index.ts, end to end over a fake Jira and
 * Confluence site. Checks the trust boundaries (issue from Forge context, approval, review binding,
 * no app-level calls), the write path, storage and coverage, as the deployed app would run them.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeSite } from './fakeSite';

const env = vi.hoisted(() => ({ site: undefined as FakeSite | undefined, store: new Map<string, unknown>() }));

vi.mock('@forge/api', () => ({
  default: {
    asUser: () => ({ requestJira: env.site!.requestJira, requestConfluence: env.site!.requestConfluence }),
    asApp: () => {
      throw new Error('ChangeRadar must never call products as the app');
    },
  },
  route: (parts: TemplateStringsArray, ...values: unknown[]) => parts.reduce((s, p, i) => s + p + (values[i] ?? ''), ''),
  assumeTrustedRoute: (path: string) => path,
}));

vi.mock('@forge/kvs', () => {
  const query = () => {
    let prefix = '';
    let limit = 50;
    let cursor = 0;
    const q = {
      where: (_field: string, cond: { prefix: string }) => ((prefix = cond.prefix), q),
      limit: (n: number) => ((limit = n), q),
      cursor: (c: string) => ((cursor = Number(c)), q),
      getMany: async () => {
        const keys = [...env.store.keys()].filter((k) => k.startsWith(prefix)).sort();
        const page = keys.slice(cursor, cursor + limit);
        return {
          results: page.map((key) => ({ key, value: env.store.get(key) })),
          nextCursor: cursor + limit < keys.length ? String(cursor + limit) : undefined,
        };
      },
    };
    return q;
  };
  return {
    kvs: {
      get: async (k: string) => env.store.get(k),
      set: async (k: string, v: unknown, opts?: { keyPolicy?: string }) => {
        if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && env.store.has(k)) throw new Error('Key already exists');
        env.store.set(k, v);
      },
      delete: async (k: string) => void env.store.delete(k),
      query,
    },
    WhereConditions: { beginsWith: (prefix: string) => ({ prefix }) },
  };
});

import { analyzeImpactAction, handler } from '../src/index';
import { adfToText, commentText, NEW_TASK, planApproval, planDigest, type ApprovalRequest } from '../src/core/approval';
import type { ImpactResult } from '../src/types';
import { loginSite } from './fakeSite';

const context = { extension: { issue: { key: 'AUTH-12' } }, siteUrl: 'https://example.atlassian.net' };
const call = <T = Record<string, unknown>>(functionKey: string, payload?: Record<string, unknown>, ctx: object = context) =>
  handler({ call: { functionKey, payload }, context: ctx }) as Promise<T>;

/** What the panel sends after review: the request plus the digest of the plan it showed. */
function reviewed(result: ImpactResult, req: Partial<ApprovalRequest> = {}) {
  const owner = result.notifications.find((n) => n.displayName === 'Quinn QA')!;
  const request: ApprovalRequest = {
    approved: true,
    intro: 'Heads-up: AUTH-12 now includes SSO.',
    notify: [{ accountId: owner.accountId, message: owner.message }],
    followUps: ['AUTH-14'],
    includeFlagged: true,
    ...req,
  };
  const plan = planApproval(request, result, { preview: true });
  return { request: { ...request, digest: planDigest(plan) }, plan };
}

beforeEach(() => {
  env.site = loginSite();
  env.store.clear();
});

describe('analyzeIssue', () => {
  it('analyzes the issue in the Forge context, as the user, and ignores any key in the payload', async () => {
    const result = await call<ImpactResult>('analyzeIssue', { issueKey: 'PLAT-41' });
    expect(result.issueKey).toBe('AUTH-12');
    expect(env.site!.requests[0].url).toMatch(/^\/rest\/api\/3\/issue\/AUTH-12\?/);
    const verdict = (id: string) => result.items.find((i) => i.nodeId === id)?.verdict;
    expect(verdict('AUTH-14')).toBe('affected');
    expect(verdict('page:501')).toBe('affected');
    expect(verdict('AUTH-9')).toBe('unaffected');
    expect(verdict('MKT-3')).toBeUndefined();
    expect(verdict('page:502')).toBeUndefined();
    expect(result.coverage).toEqual({ failed: [], capped: [], unavailable: [] });
    expect(env.site!.writes()).toEqual([]);
  });

  it('names page owners and flags the decision page as a conflict', async () => {
    const result = await call<ImpactResult>('analyzeIssue');
    const page = result.items.find((i) => i.nodeId === 'page:501')!;
    expect(page.owner).toEqual({ accountId: 'acc-arch', displayName: 'Avery Architect' });
    expect(result.edges.some((e) => e.target === 'page:501' && e.relation === 'conflict')).toBe(true);
  });

  it('keeps working without Confluence, and says Confluence was not searched', async () => {
    env.site!.confluence = 'absent';
    const result = await call<ImpactResult>('analyzeIssue');
    expect(result.items.some((i) => i.nodeId === 'AUTH-14')).toBe(true);
    expect(result.items.some((i) => i.type === 'page')).toBe(false);
    expect(result.coverage.unavailable).toEqual(['Confluence']);
    expect(result.coverage.failed).toEqual([]);
  });

  it('reports a failed Jira search as incomplete instead of failing', async () => {
    env.site!.failJql = /component =/;
    const result = await call<ImpactResult>('analyzeIssue');
    expect(result.coverage.failed).toEqual(['Jira component search']);
    expect(result.items.length).toBeGreaterThan(0);
  });

  it('searches at most 5 components, and says so', async () => {
    env.site!.issues.get('AUTH-12')!.components = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    const result = await call<ImpactResult>('analyzeIssue');
    expect(env.site!.requests.filter((r) => r.url.includes('component ='))).toHaveLength(5);
    expect(result.coverage.capped).toContain('Jira component search (first 5 of 7 components)');
  });

  it('searches the change’s project first, then other projects, in Jira’s own order (dataset eval)', async () => {
    await call<ImpactResult>('analyzeIssue');
    const jql = env.site!.requests.filter((r) => r.url.startsWith('/rest/api/3/search/jql')).map((r) => r.url);
    const text = jql.filter((u) => u.includes('text ~') && !u.includes('AUTH-12"'));
    expect(text.filter((u) => u.includes('project = AUTH AND'))).toHaveLength(2);
    expect(text.filter((u) => u.includes('project != AUTH AND'))).toHaveLength(2);
    expect(jql.some((u) => u.includes('summary ~') && u.includes('project = AUTH AND'))).toBe(true);
    expect(jql.some((u) => u.includes('ORDER BY updated'))).toBe(false);
  });

  it('fails cleanly when the user cannot see the issue', async () => {
    await expect(call('analyzeIssue', {}, { extension: { issue: { key: 'NOPE-1' } } })).rejects.toThrow('Jira 404');
  });
});

describe('approveAndPost', () => {
  it('refuses without the approval flag or a reviewed digest, and writes nothing', async () => {
    expect(await call('approveAndPost', { intro: 'hi' })).toMatchObject({ ok: false, error: 'Nothing is posted without your approval.' });
    expect(await call('approveAndPost', { approved: true, intro: 'hi' })).toMatchObject({ ok: false });
    expect(env.site!.writes()).toEqual([]);
  });

  it('posts exactly the reviewed comment, creates the follow-up, and stores ids only', async () => {
    const result = await call<ImpactResult>('analyzeIssue');
    const { request, plan } = reviewed(result);
    const res = await call<{ ok: boolean; created: { key: string }[]; commentUrl: string }>('approveAndPost', request);
    expect(res.ok).toBe(true);

    const writes = env.site!.writes().map((w) => `${w.method} ${w.url}`);
    expect(writes).toEqual(['POST /rest/api/3/issue', 'POST /rest/api/3/issueLink', 'POST /rest/api/3/issue/AUTH-12/comment']);
    const task = res.created[0].key;
    const posted = adfToText((env.site!.writes()[2].body as { body: Record<string, unknown> }).body);
    expect(posted).toBe(commentText(plan).replace(NEW_TASK, task));

    const created = env.site!.writes()[0].body as { fields: Record<string, unknown> };
    expect(created.fields).toMatchObject({
      project: { key: 'AUTH' },
      labels: ['changeradar-follow-up'],
      assignee: { accountId: 'acc-qa' },
    });

    const stored = JSON.stringify([...env.store.entries()]);
    expect([...env.store.keys()]).toEqual(['post:AUTH-12']);
    for (const secret of ['acc-qa', 'Quinn QA', 'Heads-up', 'Login acceptance tests']) expect(stored).not.toContain(secret);
  });

  it('refuses to post when the analysis changed after review, and returns the fresh result', async () => {
    const result = await call<ImpactResult>('analyzeIssue');
    const { request } = reviewed(result);
    env.site!.issues.get('AUTH-14')!.description = 'Test that users sign in with email and password. Only email login is supported.';
    const res = await call<{ ok: boolean; stale?: boolean; result?: ImpactResult }>('approveAndPost', request);
    expect(res).toMatchObject({ ok: false, stale: true });
    expect(res.result!.items.find((i) => i.nodeId === 'AUTH-14')!.reason).toContain('Only email login is supported');
    expect(env.site!.writes()).toEqual([]);
  });

  it('refuses people and follow-ups that are not in the analysis', async () => {
    const result = await call<ImpactResult>('analyzeIssue');
    // A tampered request: the panel would never build these, so the digest is whatever the attacker sends.
    const base = { approved: true, intro: 'hi', includeFlagged: false, digest: reviewed(result).request.digest };
    for (const tampered of [
      { ...base, notify: [{ accountId: 'acc-attacker', message: 'hi' }] },
      { ...base, followUps: ['AUTH-9'] },
      { ...base, followUps: ['MKT-3'] },
      { ...base, notify: 'acc-qa', followUps: { 0: 'AUTH-14' } },
    ]) {
      expect(await call('approveAndPost', tampered)).toMatchObject({ ok: false });
    }
    expect(env.site!.writes()).toEqual([]);
  });

  it('refuses an immediate repeat of the same post', async () => {
    const result = await call<ImpactResult>('analyzeIssue');
    const { request } = reviewed(result, { followUps: [] });
    expect(await call('approveAndPost', request)).toMatchObject({ ok: true });
    expect(await call('approveAndPost', request)).toMatchObject({ ok: false, duplicate: true });
    expect(env.site!.writes().filter((w) => w.url.endsWith('/comment'))).toHaveLength(1);
  });

  it('reports the created task when the comment is refused', async () => {
    env.site!.failComment = 403;
    const result = await call<ImpactResult>('analyzeIssue');
    const res = await call<{ ok: boolean; created?: { key: string }[] }>('approveAndPost', reviewed(result).request);
    expect(res.ok).toBe(false);
    expect(res.created?.map((t) => t.key)).toEqual(['AUTH-100']);
    expect(env.store.has('posting:AUTH-12')).toBe(false);
  });

  it('creates the task unassigned when Jira refuses the owner, and the comment says so', async () => {
    env.site!.rejectAssignee = true;
    const result = await call<ImpactResult>('analyzeIssue');
    const res = await call<{ ok: boolean; created: { assigned: boolean }[] }>('approveAndPost', reviewed(result).request);
    expect(res.created[0].assigned).toBe(false);
    const comment = env.site!.writes().find((w) => w.url.endsWith('/comment'))!.body as { body: Record<string, unknown> };
    expect(adfToText(comment.body)).toContain('not assigned');
  });
});

describe('getLastPost', () => {
  it('returns a wrapped record, and deletes records left by earlier versions', async () => {
    env.store.set('impact:AUTH-12', { names: ['x'] });
    env.store.set('audit:AUTH-12:1', { accountId: 'x' });
    env.store.set('post:AUTH-12:2026-12-19T10:00:00.000Z', { old: true });
    expect(await call('getLastPost')).toEqual({ lastPost: null });
    expect([...env.store.keys()].sort()).toEqual(['migration:cleanup-2']);

    const result = await call<ImpactResult>('analyzeIssue');
    await call('approveAndPost', reviewed(result, { followUps: [] }).request);
    const { lastPost } = await call<{ lastPost: { commentId: string; mentionedCount: number } }>('getLastPost');
    expect(lastPost).toMatchObject({ commentId: '9000', mentionedCount: 1 });
  });
});

describe('Rovo action', () => {
  it('returns the evidence for a valid key, with coverage', async () => {
    const res = (await analyzeImpactAction({ issueKey: ' auth-12 ' })) as { issueKey: string; coverage: { complete: boolean } };
    expect(res.issueKey).toBe('AUTH-12');
    expect(res.coverage.complete).toBe(true);
    expect(env.site!.writes()).toEqual([]);
  });

  it('falls back to the issue in context and rejects malformed input without throwing', async () => {
    expect(await analyzeImpactAction({ issueKey: 'not a key', context: { jira: { issueKey: 'AUTH-12' } } })).toMatchObject({
      issueKey: 'AUTH-12',
    });
    for (const bad of [undefined, {}, { issueKey: 42 }, { issueKey: 'AUTH-12) OR (1=1' }] as never[]) {
      expect(await analyzeImpactAction(bad)).toEqual({ error: 'Please give a valid Jira issue key, for example AUTH-12.' });
    }
    expect(await analyzeImpactAction({ issueKey: 'NOPE-1' })).toMatchObject({ error: expect.stringContaining('Could not analyze NOPE-1') });
  });
});
