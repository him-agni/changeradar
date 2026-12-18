/**
 * Builds a RetrievalBundle from fixtures/seed.json, as if retrieval had run on a site with the demo story.
 * Demo mode and the tests both use this, so they can never drift apart.
 */
import seed from '../../fixtures/seed.json';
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

export function demoBundle(): RetrievalBundle {
  const issues = seed.issues as SeedIssue[];
  const keys = demoKeys(issues);
  const changed = issues.find((i) => i.id === seed.story.changedIssue)!;
  const changeKey = keys[changed.id];
  const after = changed.changeAfterCreate!;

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

  for (const i of issues) {
    if (i.id === changed.id) continue;
    const key = keys[i.id];
    const text = i.description.join('\n').replace(/\bAUTH-12\b/g, changeKey);
    candidates.push({
      id: key,
      type: 'issue',
      title: i.summary,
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
    if (text.includes(changeKey)) {
      const line = text.split('\n').find((l) => l.includes(changeKey)) ?? text;
      edges.push({ target: key, relation: 'mentions', origin: 'demo', snippet: line.slice(0, 300) });
    }
  }

  for (const link of seed.links) {
    if (link.from !== changed.id) continue;
    const [label, relation] = LINK_LABEL[link.type] ?? [link.type.toLowerCase(), 'relates'];
    edges.push({
      target: keys[link.to],
      relation,
      origin: 'demo',
      snippet: `${changeKey} ${label} ${keys[link.to]}`,
      detail: label,
    });
  }

  for (const p of seed.pages) {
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
  for (const p of seed.pages) ids[p.id] = `page:demo-${p.id}`;
  return ids;
}
