/**
 * Stand-in for @forge/bridge on the public web demo (site/demo). It runs the panel's real analysis
 * and approval code on the demo story, in the browser, and never writes anywhere:
 *   Analyze impact   runs the rules on the demo story as if it were this site's AUTH-12
 *   Approve and post builds the exact comment and tasks with the real approval code, then shows them
 *   Rovo, links      explain what they open in Jira
 * The page around the panel (site/demo/index.html) provides window.changeRadarDemo for the overlays.
 */
import { ALGORITHM_VERSION, analyze } from '../../../src/core/analyze';
import { demoBundle } from '../../../src/demo/fixtureBundle';
import {
  ApprovalError,
  adfToText,
  buildComment,
  buildPostRecord,
  buildTask,
  planApproval,
  planDigest,
  type ApprovalRequest,
  type PostRecord,
} from '../../../src/core/approval';
import type { ImpactResult } from '../../../src/types';

interface DemoHost {
  showModal(): void;
  showNote(title: string, paragraphs: string[], pre?: string): void;
}

const host = (): DemoHost | undefined => (window.parent as unknown as { changeRadarDemo?: DemoHost }).changeRadarDemo;

function note(title: string, paragraphs: string[], pre?: string) {
  const h = host();
  if (h) h.showNote(title, paragraphs, pre);
  else window.alert([title, ...paragraphs, pre ?? ''].join('\n\n'));
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const COMMENT_URL = '/demo/comment';

/** The demo story as a live result: posting allowed, links kept as demo anchors so nothing navigates away. */
const live = (): ImpactResult => ({ ...analyze(demoBundle(), 'demo'), source: 'rules', generatedAt: new Date().toISOString() });

let lastPost: PostRecord | null = null;
let lastComment = '';
let nextTask = 23;

function approve(req: ApprovalRequest) {
  // The same checks the resolver makes: explicit approval, a plan that matches what was reviewed.
  let plan;
  try {
    plan = planApproval(req, live());
  } catch (e) {
    const err = e as ApprovalError;
    return { ok: false, stale: err.stale, error: err.message };
  }
  const digest = planDigest(plan);
  if (req.digest !== digest) return { ok: false, error: 'Something changed since you reviewed this.' };
  if (lastPost && lastPost.digest === digest && Date.now() - Date.parse(lastPost.postedAt) < 10 * 60_000)
    return { ok: false, duplicate: true, error: 'This heads-up was already posted a few minutes ago.', commentUrl: COMMENT_URL };

  const created = plan.followUps.map((i) => ({ key: `AUTH-${nextTask++}`, nodeId: i.nodeId, assigned: !!i.owner, linked: true }));
  const postedAt = new Date().toISOString();
  lastComment = adfToText(buildComment(plan, undefined, created));
  const tasks = plan.followUps.map((i, n) => `${created[n].key}: ${buildTask(i, plan.issueKey, undefined).summary}`);
  if (tasks.length) lastComment += `\n\n— Follow-up tasks that would be created —\n${tasks.join('\n')}`;
  lastPost = buildPostRecord(plan, { commentId: 'demo', created, postedAt, digest, algorithm: ALGORITHM_VERSION });
  return { ok: true, commentUrl: COMMENT_URL, created, failedFollowUps: [], postedAt };
}

export async function invoke(key: string, payload?: Record<string, unknown>): Promise<unknown> {
  await wait(key === 'getLastPost' ? 50 : 700);
  if (key === 'loadDemo') return analyze(demoBundle(), 'demo');
  if (key === 'analyzeIssue') return live();
  if (key === 'getLastPost') return { lastPost };
  if (key === 'approveAndPost') return approve(payload ?? {});
  throw new Error(`Unknown resolver ${key}`);
}

const MODAL_KEY = 'changeradar-demo-modal';
const params = new URLSearchParams(location.search);

export const view = {
  getContext: async () => ({
    siteUrl: location.origin,
    extension: {
      issue: { key: 'AUTH-12' },
      modal: params.get('modal') === 'open' ? (JSON.parse(localStorage.getItem(MODAL_KEY) ?? 'null') ?? undefined) : undefined,
    },
  }),
  theme: { enable: async () => undefined },
  close: async () => undefined,
};

/** Jira opens a full-screen modal; the demo page opens the same view in an overlay. */
export class Modal {
  constructor(private opts: { context?: unknown; title?: string }) {}
  async open() {
    localStorage.setItem(MODAL_KEY, JSON.stringify(this.opts.context ?? null));
    const h = host();
    if (h) h.showModal();
    else window.open(`${location.pathname}?modal=open`, '_blank');
  }
}

export const rovo = {
  isEnabled: async () => true,
  open: async (opts: { prompt?: string }) =>
    note(
      'Opens the ChangeRadar agent in Rovo',
      [
        'In Jira, this button opens Rovo chat with the ChangeRadar agent and asks:',
        `“${opts.prompt ?? 'What does changing AUTH-12 affect?'}”`,
        'The agent calls a read-only action that runs this same analysis, then explains the conflicts and who to tell, citing the evidence. It cannot post or edit anything.',
        'Rovo runs inside an Atlassian site, so it is not part of this web demo.',
      ],
    ),
};

export const router = {
  open: async (url: string) => {
    if (url === COMMENT_URL && lastComment)
      return note(
        'The comment ChangeRadar would post on AUTH-12',
        ['Built by the same approval code the app uses. In this demo nothing is posted. In Jira, the @mentions notify each person.'],
        lastComment,
      );
    note('Opens in Jira', [`In Jira, this opens ${url} in a new tab.`]);
  },
};
