/**
 * Jira retrieval, always as the current user so results respect their permissions.
 * Every query is capped; text is flattened and trimmed before it leaves this module.
 */
import api, { route } from '@forge/api';
import type { Candidate, ChangeInfo, Coverage, Person, RawEdge, StatusCategory, TextVersion } from '../types';
import { adfToText, MAX_TEXT, snippet } from '../core/text';
import { searchPhrases } from '../core/terms';
import { isOwnFollowUp } from '../core/approval';

const FIELDS = 'summary,description,status,assignee,components,parent,project,updated,labels';
const PER_QUERY = 25;
const MAX_COMPONENTS = 5;

interface JiraUser {
  accountId: string;
  displayName?: string;
}
interface JiraIssue {
  key: string;
  fields: {
    summary: string;
    description?: unknown;
    status: { name: string; statusCategory: { key: string } };
    assignee?: JiraUser | null;
    components?: { name: string }[];
    parent?: { key: string };
    project: { key: string };
    updated: string;
    labels?: string[];
    issuelinks?: {
      type: { name: string; inward: string; outward: string };
      inwardIssue?: { key: string };
      outwardIssue?: { key: string };
    }[];
  };
  changelog?: {
    histories: { created: string; items: { field: string; fromString?: string | null }[] }[];
  };
}

const browseUrl = (key: string) => `/browse/${key}`;

function category(key: string): StatusCategory {
  return key === 'done' ? 'done' : key === 'indeterminate' ? 'indeterminate' : 'new';
}

function person(u?: JiraUser | null): Person | undefined {
  return u ? { accountId: u.accountId, displayName: u.displayName } : undefined;
}

export function toCandidate(i: JiraIssue): Candidate {
  return {
    id: i.key,
    type: 'issue',
    title: i.fields.summary,
    text: adfToText(i.fields.description),
    url: browseUrl(i.key),
    status: i.fields.status.name,
    statusCategory: category(i.fields.status.statusCategory.key),
    owner: person(i.fields.assignee),
    components: (i.fields.components ?? []).map((c) => c.name),
    epicKey: i.fields.parent?.key,
    projectKey: i.fields.project.key,
    updated: i.fields.updated,
  };
}

/** The text before the most recent summary or description edit, from Jira's changelog. */
export function beforeVersion(issue: JiraIssue, afterText: string): TextVersion | undefined {
  const histories = [...(issue.changelog?.histories ?? [])].sort((a, b) => b.created.localeCompare(a.created));
  let title: string | undefined;
  let text: string | undefined;
  for (const h of histories) {
    for (const item of h.items) {
      if (item.field === 'summary' && title === undefined) title = item.fromString ?? '';
      if (item.field === 'description' && text === undefined) text = item.fromString ?? '';
    }
    if (title !== undefined || text !== undefined) break; // Only the latest edit.
  }
  if (title === undefined && text === undefined) return undefined;
  // The same limits as the current text, so both sides of the comparison are treated alike.
  return { title: title ?? issue.fields.summary, text: text === undefined ? afterText : text.slice(0, MAX_TEXT) };
}

/** Reads the changed issue with its links and history. Returns the raw issue for link handling. */
export async function getChange(issueKey: string): Promise<{ change: ChangeInfo; raw: JiraIssue }> {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=${FIELDS},issuelinks&expand=changelog`);
  if (!res.ok) throw new Error(`Jira ${res.status} reading ${issueKey}`);
  const raw = (await res.json()) as JiraIssue;
  const c = toCandidate(raw);
  const after = { title: c.title, text: c.text };
  return {
    raw,
    change: {
      key: raw.key,
      url: c.url,
      status: c.status ?? '',
      statusCategory: c.statusCategory ?? 'new',
      assignee: c.owner,
      projectKey: c.projectKey ?? '',
      components: c.components ?? [],
      epicKey: c.epicKey,
      updated: raw.fields.updated,
      before: beforeVersion(raw, c.text),
      after,
    },
  };
}

async function search(jql: string, max = PER_QUERY): Promise<JiraIssue[]> {
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql?jql=${jql}&maxResults=${max}&fields=${FIELDS}`);
  if (!res.ok) throw new Error(`Jira search ${res.status}`);
  return ((await res.json()) as { issues?: JiraIssue[] }).issues ?? [];
}

const quote = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
/** Exact-phrase text search, e.g. text ~ "\"sign in\"". */
const phrase = (s: string) => quote(`"${s}"`);

export interface JiraFindings {
  candidates: Candidate[];
  edges: RawEdge[];
  notes: string[];
  coverage: Coverage;
}

/** What a query is, for the user. Component names stay out: notes and logs carry ids and counts only. */
const QUERY_LABEL: Record<string, string> = {
  links: 'Jira linked issues',
  mentions: 'Jira search for mentions of the issue',
  epic: 'Jira search of the epic',
  component: 'Jira component search',
  similar: 'Jira search for similar summaries',
  'introduced terms': 'Jira text search for the new terms',
  'topic terms': 'Jira text search for the topic',
  'introduced terms elsewhere': 'Jira text search for the new terms in other projects',
  'topic terms elsewhere': 'Jira text search for the topic in other projects',
};

/** Jira project keys are upper-case letters, digits and underscores; anything else is not put in JQL. */
const PROJECT_KEY = /^[A-Z][A-Z0-9_]*$/;

/** A status code or error name, never a message: messages can carry issue text. */
export const errorCode = (e: unknown) => /\b(\d{3})\b/.exec(String((e as Error)?.message))?.[1] ?? (e as Error)?.name ?? 'error';

/** Runs the link, mention, epic, component and keyword queries in parallel. */
export async function findRelatedIssues(
  change: ChangeInfo,
  raw: JiraIssue,
  groups: { introduced: string[]; topic: string[]; title: string[] },
): Promise<JiraFindings> {
  const key = change.key;
  const edges: RawEdge[] = [];
  const notes: string[] = [];
  const failed = new Set<string>();
  const capped = new Set<string>();
  const found = new Map<string, Candidate>();
  // Follow-up tasks ChangeRadar created are its own output, not impact.
  const skip = new Set<string>();
  const add = (issues: JiraIssue[]) =>
    issues.forEach((i) => {
      if (i.key === key) return;
      if (isOwnFollowUp(i.fields, key)) skip.add(i.key);
      else found.set(i.key, toCandidate(i));
    });

  // Explicit links, from the changed issue's side.
  const linkKeys: string[] = [];
  for (const l of raw.fields.issuelinks ?? []) {
    const other = l.outwardIssue?.key ?? l.inwardIssue?.key;
    if (!other) continue;
    const label = l.outwardIssue ? l.type.outward : l.type.inward;
    const relation =
      l.type.name === 'Blocks' ? (l.outwardIssue ? 'blocks' : 'blocked-by') : l.type.name === 'Duplicate' ? 'duplicates' : 'relates';
    edges.push({ target: other, relation, origin: 'jira-link', snippet: `${key} ${label} ${other}`, detail: label, url: browseUrl(other) });
    linkKeys.push(other);
  }

  // One text query per term group, so common topic words cannot crowd out what the change introduces.
  // The change's own project first, then the rest of the site with fewer results: on a site with many
  // projects, a site-wide search fills up with other teams' issues. No ORDER BY: Jira Data Center then
  // orders by relevance, and Jira Cloud by newest first. Sorting by last update found almost none of
  // the related issues in the dataset eval (docs/eval.md).
  const project = PROJECT_KEY.test(change.projectKey) ? change.projectKey : '';
  const scope = (inProject: boolean) => (!project ? '' : inProject ? `project = ${project} AND ` : `project != ${project} AND `);
  const textQuery = (group: string[], inProject: boolean) => {
    if (!project && !inProject) return ''; // Without a project, the in-project query already searches the site.
    const clauses = group.flatMap(searchPhrases).map((p) => `text ~ ${phrase(p)}`);
    return clauses.length ? `${scope(inProject)}(${clauses.join(' OR ')}) AND key != ${key}` : '';
  };
  // Similar summaries: every one of the first two title terms in the summary, in the change's project.
  const similar = () => {
    const title = groups.title.slice(0, 2);
    if (title.length < 2) return '';
    const all = title.map(
      (t) =>
        `(${searchPhrases(t)
          .map((p) => `summary ~ ${phrase(p)}`)
          .join(' OR ')})`,
    );
    return `${scope(true)}${all.join(' AND ')} AND key != ${key}`;
  };
  const queries: [string, string, number][] = [
    ['links', linkKeys.length ? `key in (${linkKeys.join(',')})` : '', 50],
    ['mentions', `text ~ ${quote(key)} AND key != ${key}`, PER_QUERY],
    ['epic', change.epicKey ? `parent = ${change.epicKey} AND key != ${key}` : '', PER_QUERY],
    // One query per component, at most MAX_COMPONENTS, so an issue with many components cannot fan out.
    // Done work is included (it may need rework); the rules rank it lower and call it at most "maybe".
    ...change.components
      .slice(0, MAX_COMPONENTS)
      .map((c, i): [string, string, number] => [
        `component#${i + 1}`,
        `component = ${quote(c)} AND key != ${key} ORDER BY created DESC`,
        15,
      ]),
    ['similar', similar(), 15],
    ['introduced terms', textQuery(groups.introduced, true), 15],
    ['topic terms', textQuery(groups.topic, true), 15],
    ['introduced terms elsewhere', textQuery(groups.introduced, false), 10],
    ['topic terms elsewhere', textQuery(groups.topic, false), 10],
  ];

  const results = await Promise.all(
    queries.map(async ([name, jql, max]) => {
      if (!jql) return [name, [] as JiraIssue[]] as const;
      try {
        return [name, await search(jql, max)] as const;
      } catch (e) {
        notes.push(`jira ${name}: failed (${errorCode(e)})`);
        failed.add(QUERY_LABEL[name.replace(/#\d+$/, '')]);
        return [name, [] as JiraIssue[]] as const;
      }
    }),
  );
  if (change.components.length > MAX_COMPONENTS) {
    capped.add(`Jira component search (first ${MAX_COMPONENTS} of ${change.components.length} components)`);
  }
  // A query that returned its limit may have more matches than were checked.
  queries.forEach(([name, , max], i) => {
    if (results[i][1].length >= max) capped.add(QUERY_LABEL[name.replace(/#\d+$/, '')]);
  });

  for (const [name, issues] of results) {
    add(issues);
    notes.push(`jira ${name}: ${issues.length}`);
    for (const i of issues) {
      if (i.key === key || skip.has(i.key)) continue;
      if (name === 'mentions') {
        const text = adfToText(i.fields.description);
        const line = text.split('\n').find((l) => l.includes(key)) ?? `${i.key} mentions ${key}`;
        edges.push({ target: i.key, relation: 'mentions', origin: 'jira-jql', snippet: snippet(line), url: browseUrl(i.key) });
      } else if (name === 'epic') {
        edges.push({
          target: i.key,
          relation: 'same-epic',
          origin: 'jira-jql',
          snippet: `In epic ${change.epicKey}`,
          detail: change.epicKey,
        });
      } else if (name.startsWith('component#')) {
        const comp = change.components[Number(name.slice('component#'.length)) - 1];
        edges.push({ target: i.key, relation: 'same-component', origin: 'jira-jql', snippet: `Component: ${comp}`, detail: comp });
      }
    }
  }
  if (skip.size) notes.push(`jira follow-ups skipped: ${skip.size}`);
  return {
    candidates: [...found.values()],
    edges: edges.filter((e) => !skip.has(e.target)),
    notes,
    coverage: { failed: [...failed], capped: [...capped], unavailable: [] },
  };
}
