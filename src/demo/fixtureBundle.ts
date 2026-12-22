/**
 * Builds a RetrievalBundle from fixtures/seed.json, as if retrieval had run on a site with the demo story.
 * Demo mode and the tests both use this, so they can never drift apart.
 */
import seed from '../../fixtures/seed.json';
import scenarioFile from '../../fixtures/scenarios.json';
import type { Candidate, ChangeInfo, Person, RawEdge, RetrievalBundle, StatusCategory } from '../types';

interface SeedIssue {
  id: string;
  project: string;
  type: string;
  summary: string;
  description: string[];
  assignee?: string;
  components?: string[];
  epic?: string;
  status?: string;
  changeAfterCreate?: { summary: string; description: string[] };
}

const DEMO_URL = '#demo';

/** Keys for projects that already exist on real sites; AUTH keys are sequential like on the seeded site. */
const FIXED_KEYS: Record<string, string> = {
  'plat-provisioning': 'PLAT-41',
  'plat-audit-log': 'PLAT-52',
  'mobl-push-copy': 'MOBL-7',
};

function demoKeys(issues: SeedIssue[]): Record<string, string> {
  const keys: Record<string, string> = { ...FIXED_KEYS };
  let n = 0;
  for (const i of issues) {
    if (i.project === 'AUTH') keys[i.id] = `AUTH-${++n}`;
  }
  return keys;
}

function category(status?: string): StatusCategory {
  if (status === 'Done') return 'done';
  if (status === 'In Progress') return 'indeterminate';
  return 'new';
}

function person(role: string | undefined): Person | undefined {
  if (!role) return undefined;
  const people = seed.people as Record<string, string>;
  return { accountId: `demo:${role}`, displayName: people[role] };
}

/** Link type labels as Jira shows them, from the changed issue's side. */
const LINK_LABEL: Record<string, [string, 'blocks' | 'relates' | 'duplicates']> = {
  Blocks: ['blocks', 'blocks'],
  Relates: ['relates to', 'relates'],
  Duplicate: ['duplicates', 'duplicates'],
};

/** A requirement change in the demo world. Every scenario runs over the same issues and pages. */
export interface DemoScenario {
  id: string;
  /** Short name for a scenario picker. */
  label: string;
  /** One line on what changes. */
  blurb: string;
  changedIssue: string;
  after: { summary: string; description: string[] };
  /** Jira links from the changed issue, in the seed's link format. */
  links: { type: string; to: string }[];
}

type ScenarioEntry = Omit<DemoScenario, 'after' | 'links'> & Partial<Pick<DemoScenario, 'after' | 'links'>>;

/** The main story (AUTH-12, from seed.story) first, then the other scenarios in fixtures/scenarios.json. */
export function demoScenarios(): DemoScenario[] {
  const issues = seed.issues as SeedIssue[];
  return (scenarioFile.scenarios as ScenarioEntry[]).map((s) => {
    const changed = issues.find((i) => i.id === s.changedIssue);
    if (!changed) throw new Error(`Unknown scenario issue ${s.changedIssue}`);
    return {
      ...s,
      after: s.after ?? changed.changeAfterCreate!,
      links: s.links ?? seed.links.filter((l) => l.from === changed.id).map(({ type, to }) => ({ type, to })),
    };
  });
}

type SeedPage = (typeof seed.pages)[number];

/** The seeded pages plus the pages the extra scenarios need (fixtures/scenarios.json). */
function demoPages(): SeedPage[] {
  return [...seed.pages, ...((scenarioFile as { pages?: SeedPage[] }).pages ?? [])];
}

/** The seed's link types seen from the other end, for links that point at the changed issue. */
const REVERSE_LABEL: Record<string, [string, 'blocked-by' | 'relates' | 'duplicates']> = {
  Blocks: ['is blocked by', 'blocked-by'],
  Relates: ['relates to', 'relates'],
  Duplicate: ['is duplicated by', 'duplicates'],
};

const wordRe = (key: string) => new RegExp(`\\b${key}\\b`);

/**
 * The demo world as retrieval would see it when one issue changes. With no arguments, the main
 * story (AUTH-12). `after` replaces the scenario's new summary and description (the web demo's
 * "edit the change").
 */
export function demoBundle(scenarioId = 'sso', afterOverride?: { summary: string; description: string[] }): RetrievalBundle {
  const issues = seed.issues as SeedIssue[];
  const keys = demoKeys(issues);
  const scenario = demoScenarios().find((s) => s.id === scenarioId);
  if (!scenario) throw new Error(`Unknown scenario ${scenarioId}`);
  const changed = issues.find((i) => i.id === scenario.changedIssue)!;
  const changeKey = keys[changed.id];
  const storyKey = keys[seed.story.changedIssue];
  const after = afterOverride ?? scenario.after;

  const change: ChangeInfo = {
    key: changeKey,
    url: DEMO_URL,
    status: changed.status ?? 'To Do',
    statusCategory: category(changed.status),
    assignee: person(changed.assignee),
    projectKey: changed.project,
    components: changed.components ?? [],
    epicKey: changed.epic ? keys[changed.epic] : undefined,
    updated: '2026-12-18T12:00:00.000Z',
    before: { title: changed.summary, text: changed.description.join('\n') },
    after: { title: after.summary, text: after.description.join('\n') },
  };

  const candidates: Candidate[] = [];
  const edges: RawEdge[] = [];
  const mentionsChange = wordRe(changeKey);

  for (const i of issues) {
    if (i.id === changed.id) continue;
    const key = keys[i.id];
    // Other issues as they are now: the main story's issue already has its new text.
    const now = i.changeAfterCreate ?? i;
    const text = now.description.join('\n').replace(/\bAUTH-12\b/g, storyKey);
    candidates.push({
      id: key,
      type: 'issue',
      title: now.summary,
      text,
      url: DEMO_URL,
      status: i.status ?? 'To Do',
      statusCategory: category(i.status),
      owner: person(i.assignee),
      components: i.components ?? [],
      epicKey: i.epic ? keys[i.epic] : undefined,
      projectKey: i.project,
    });
    for (const comp of i.components ?? []) {
      if (change.components.includes(comp)) {
        edges.push({ target: key, relation: 'same-component', origin: 'demo', snippet: `Component: ${comp}`, detail: comp });
      }
    }
    if (change.epicKey && i.epic && keys[i.epic] === change.epicKey) {
      edges.push({ target: key, relation: 'same-epic', origin: 'demo', snippet: `Epic: ${change.epicKey}`, detail: change.epicKey });
    }
    if (mentionsChange.test(text)) {
      const line = text.split('\n').find((l) => mentionsChange.test(l)) ?? text;
      edges.push({ target: key, relation: 'mentions', origin: 'demo', snippet: line.slice(0, 300) });
    }
  }

  for (const link of scenario.links) {
    const [label, relation] = LINK_LABEL[link.type] ?? [link.type.toLowerCase(), 'relates'];
    edges.push({
      target: keys[link.to],
      relation,
      origin: 'demo',
      snippet: `${changeKey} ${label} ${keys[link.to]}`,
      detail: label,
    });
  }
  for (const link of seed.links) {
    if (link.to !== changed.id) continue;
    const [label, relation] = REVERSE_LABEL[link.type] ?? [link.type.toLowerCase(), 'relates'];
    edges.push({
      target: keys[link.from],
      relation,
      origin: 'demo',
      snippet: `${changeKey} ${label} ${keys[link.from]}`,
      detail: label,
    });
  }

  for (const p of demoPages()) {
    candidates.push({
      id: `page:demo-${p.id}`,
      type: 'page',
      title: p.title,
      text: p.body.map(([, t]) => t).join('\n'),
      url: DEMO_URL,
      owner: person(p.owner),
      spaceKey: seed.space.key,
    });
  }

  return { change, candidates, edges, notes: ['source: demo fixture'] };
}

/** Maps fixture ids (auth-sso, page-qa-plan) to demo node ids, for tests. */
export function demoNodeIds(): Record<string, string> {
  const ids: Record<string, string> = { ...demoKeys(seed.issues as SeedIssue[]) };
  for (const p of demoPages()) ids[p.id] = `page:demo-${p.id}`;
  return ids;
}
