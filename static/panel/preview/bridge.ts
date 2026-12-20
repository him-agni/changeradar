/**
 * Stand-in for @forge/bridge in the local preview: serves the demo fixture through the real
 * analysis code, so the panel can be checked without deploying. Query parameters:
 *   live=demo|empty|error|partial  what Analyze impact returns (default demo data labelled as live;
 *                          partial: some searches failed and Confluence is not available)
 *   delay=ms               simulated backend time (default 300)
 *   rovo=off               pretend Rovo is not enabled
 *   lastpost=empty|sample  getLastPost returns {} or a stored record
 *   post=error|partial|stale|duplicate  Approve and post is refused: no permission; comment failed after a task
 *                          was created; the analysis changed since review; the same post was just made
 *   modal=demo             render the full-screen graph modal with the demo result (select=<nodeId> preselects)
 *   modal=open             render the modal with the context the panel's Expand button stored
 */
import { analyze } from '../../../src/core/analyze';
import { demoBundle } from '../../../src/demo/fixtureBundle';
import type { ImpactResult } from '../../../src/types';

const params = new URLSearchParams(location.search);

/** The demo story as if it came from this site: source "rules" and real site paths instead of demo anchors. */
function live_(demo: ImpactResult): ImpactResult {
  return {
    ...demo,
    source: 'rules',
    items: demo.items.map((i) => ({
      ...i,
      url: i.type === 'issue' ? `/browse/${i.nodeId}` : `/wiki/spaces/IAM/pages/${i.nodeId.slice(5)}`,
    })),
  };
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function invoke(key: string): Promise<unknown> {
  await wait(Number(params.get('delay') ?? 300));
  const demo = analyze(demoBundle(), 'demo');
  if (key === 'loadDemo') return demo;
  if (key === 'analyzeIssue') {
    const live = params.get('live') ?? 'demo';
    if (live === 'error') throw new Error('Simulated failure');
    if (live === 'empty') return { ...demo, items: [], edges: [], notifications: [], source: 'rules' };
    if (live === 'partial')
      return {
        ...live_(demo),
        coverage: { failed: ['Jira component search', '1 Confluence page could not be read in full'], capped: [], unavailable: [] },
      };
    return live_(demo);
  }
  // lastpost=empty: the bridge hands back {} (what broke v4.0.0); lastpost=sample: a stored record.
  if (key === 'getLastPost') {
    const mode = params.get('lastpost');
    if (mode === 'empty') return {};
    if (mode === 'sample')
      return {
        lastPost: {
          issueKey: 'AUTH-12',
          postedAt: new Date().toISOString(),
          commentId: '10001',
          mentionedCount: 2,
          followUps: ['AUTH-16'],
        },
      };
    return { lastPost: null };
  }
  if (key === 'approveAndPost') {
    const post = params.get('post');
    if (post === 'error') return { ok: false, error: 'Simulated: you do not have permission to comment.' };
    if (post === 'partial')
      return {
        ok: false,
        error: 'The comment could not be posted. You may not have permission to comment on this issue.',
        created: [{ key: 'AUTH-16', nodeId: 'AUTH-14', assigned: true, linked: true }],
      };
    if (post === 'stale') {
      const fresh = analyze(demoBundle(), 'rules');
      fresh.items.find((i) => i.nodeId === 'AUTH-14')!.reason += ' Status changed to Done.';
      return { ok: false, stale: true, error: 'Something changed since you reviewed this.', result: fresh };
    }
    if (post === 'duplicate')
      return {
        ok: false,
        duplicate: true,
        error: 'This heads-up was already posted a few minutes ago.',
        commentUrl: '/browse/AUTH-12?focusedCommentId=10001',
      };
    return {
      ok: true,
      commentUrl: '/browse/AUTH-12?focusedCommentId=10001',
      created: [{ key: 'AUTH-16', nodeId: 'AUTH-14', assigned: false, linked: true }],
      failedFollowUps: [],
      postedAt: new Date().toISOString(),
    };
  }
  throw new Error(`Unknown resolver ${key}`);
}

const MODAL_KEY = 'changeradar-preview-modal';

function modalContext(): unknown {
  const mode = params.get('modal');
  if (mode === 'demo') return { kind: 'graph', result: analyze(demoBundle(), 'demo'), selectedId: params.get('select') ?? undefined };
  if (mode === 'open') return JSON.parse(localStorage.getItem(MODAL_KEY) ?? 'null') ?? undefined;
  return undefined;
}

export const view = {
  getContext: async () => ({ siteUrl: 'https://example.atlassian.net', extension: { issue: { key: 'AUTH-12' }, modal: modalContext() } }),
  theme: { enable: async () => undefined },
  close: async () => window.close(),
};

/** Opens the modal view in a new tab, passing the context through localStorage. */
export class Modal {
  constructor(private opts: { context?: unknown; title?: string }) {}
  async open() {
    localStorage.setItem(MODAL_KEY, JSON.stringify(this.opts.context ?? null));
    window.open(`${location.pathname}?modal=open`, '_blank');
  }
}

export const rovo = {
  isEnabled: async () => params.get('rovo') !== 'off',
  open: async (opts: unknown) => console.info('rovo.open', opts),
};

export const router = {
  open: async (url: string) => console.info('router.open', url),
};
