/**
 * Sampling, link lookup and the two baselines for the held-out-links eval. Shared by the full run
 * (jira-holdout.eval.ts) and the tuning loop (tune.eval.ts).
 */
import { MAX_ITEMS } from '../src/core/analyze';
import { adfToText } from '../src/core/text';
import { search } from './jiraSites';

export const WINDOW = ['2024-01-01', '2024-07-01'];
const K = MAX_ITEMS;

export interface Link {
  key: string;
  type: string;
}

/** Issues from the window with 1-10 links and a description, evenly spaced by key so the pick is fixed. */
export async function sample(project: string, perProject: number) {
  const pool: { key: string; created: string; links: Link[] }[] = [];
  const jql = `project = ${project} AND created >= ${WINDOW[0]} AND created < ${WINDOW[1]} ORDER BY key ASC`;
  for (let from: string | undefined; ;) {
    const page = await search(jql, 100, 'issuelinks,description,created', from);
    for (const i of page.issues) {
      const links = new Map<string, string>();
      for (const l of i.fields.issuelinks ?? []) {
        const other = l.outwardIssue?.key ?? l.inwardIssue?.key;
        if (other && other !== i.key && !links.has(other)) links.set(other, l.type.name);
      }
      if (links.size >= 1 && links.size <= 10 && adfToText(i.fields.description).trim().length >= 80) {
        pool.push({ key: i.key, created: i.fields.created, links: [...links].map(([key, type]) => ({ key, type })) });
      }
    }
    if (!(from = page.next)) break;
  }
  const n = Math.min(perProject, pool.length);
  return { poolSize: pool.length, picked: Array.from({ length: n }, (_, i) => pool[Math.floor((i * pool.length) / n)]) };
}

/** The linked issues that still exist, with current keys, creation dates and projects. */
export async function existing(keys: string[]): Promise<Map<string, { created: string; project: string }>> {
  const fields = 'created,project';
  const found = await search(`key in (${keys.join(',')})`, 50, fields).catch(async () => {
    // A deleted or hidden key fails the whole query; look the others up one by one.
    const one = await Promise.all(keys.map((k) => search(`key = ${k}`, 1, fields).catch(() => ({ issues: [] }))));
    return { issues: one.flatMap((p) => p.issues) };
  });
  return new Map(found.issues.map((i: any) => [i.key, { created: i.fields.created, project: i.fields.project.key }]));
}

const jqlString = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** The date 30 days after an issue was created, in JQL's format: "the time the change was made". */
export const atTime = (created: string) => new Date(Date.parse(created) + 30 * 864e5).toISOString().slice(0, 10).replace(/-/g, '/');

/**
 * Baseline 1: Jira's own text search on the summary's words, in the same project, in Jira's default
 * order (relevance on Data Center; newest first on Cloud). With `until`, only issues created by then.
 */
export async function textBaseline(key: string, project: string, summary: string, until?: string): Promise<string[]> {
  const words = [...new Set((summary.toLowerCase().match(/[a-z][a-z0-9]+/g) ?? []).filter((w) => w.length >= 3))].slice(0, 8);
  if (!words.length) return [];
  const bound = until ? ` AND created <= "${until}"` : '';
  const jql = `project = ${project} AND key != ${key}${bound} AND (${words.map((w) => `text ~ ${jqlString(w)}`).join(' OR ')})`;
  return (await search(jql, K, 'summary')).issues.map((i) => i.key);
}

/** Baseline 2: the newest issues in the same component (or project) when the issue was written. */
export async function componentBaseline(key: string, project: string, components: string[], created: string): Promise<string[]> {
  const until = atTime(created);
  const scope = components.length ? ` AND component in (${components.map(jqlString).join(', ')})` : '';
  const jql = `project = ${project}${scope} AND key != ${key} AND created <= "${until}" ORDER BY created DESC`;
  return (await search(jql, K, 'summary')).issues.map((i) => i.key);
}
