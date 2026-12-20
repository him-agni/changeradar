/**
 * A polite, cached client for two public Jira sites, plus a stand-in for Forge's api.asUser() that
 * serves ChangeRadar's own Jira Cloud calls from them.
 *
 * - apache: issues.apache.org/jira, Jira Server/DC. Cloud REST v3 paths are translated to v2.
 * - redhat: redhat.atlassian.net, Jira Cloud. ChangeRadar's v3 requests are sent as they are.
 *
 * Anonymous and read-only, generic User-Agent, at most 2 requests in flight and 300 ms between starts.
 * Every response is cached on disk (eval/.cache/<site>, not committed), so a rerun makes no requests.
 * The changed issue's own links are removed (held out): they are the answer the eval scores against.
 * Confluence answers 404, so the analysis treats it as not on the site.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Site {
  name: 'apache' | 'redhat';
  base: string;
  cloud: boolean;
}
export const SITES: Record<Site['name'], Site> = {
  apache: { name: 'apache', base: 'https://issues.apache.org/jira', cloud: false },
  redhat: { name: 'redhat', base: 'https://redhat.atlassian.net', cloud: true },
};

/**
 * What-if variants of ChangeRadar's two text searches, applied by rewriting their JQL here so the
 * product code stays as shipped:
 * - relevance: drop "ORDER BY updated DESC", so Jira orders matches by relevance.
 * - project: relevance, and only in the changed issue's project.
 * - atTime: every ChangeRadar search limited to issues created up to 30 days after the change, as if the
 *   panel had been opened when the change was made (this eval runs years later).
 * Note: Jira Cloud's search API returns newest first without ORDER BY (even with ORDER BY relevance),
 * so "relevance" only changes the order on Jira Data Center (Apache).
 */
export type Variant = 'shipped' | 'relevance' | 'project' | 'atTime';

/** The site the current run reads, the issue whose links are held out, and the variant. */
export const current = { site: SITES.apache, holdout: '', project: '', until: '', variant: 'shipped' as Variant };

/** Rewrites a ChangeRadar text search for the current variant; other queries pass unchanged. */
export function variantJql(jql: string): string {
  if (current.variant === 'atTime') {
    const [where, order] = jql.split(' ORDER BY ');
    return `${where} AND created <= "${current.until}"${order ? ` ORDER BY ${order}` : ''}`;
  }
  if (current.variant === 'shipped' || !jql.startsWith('(text ~') || !jql.endsWith(' ORDER BY updated DESC')) return jql;
  const relevance = jql.slice(0, -' ORDER BY updated DESC'.length);
  return current.variant === 'project' ? `project = ${current.project} AND ${relevance}` : relevance;
}
export const stats = { requests: 0, cached: 0 };

const UA = 'changeradar-eval';
const GAP_MS = 300;
const MAX_IN_FLIGHT = 2;
let inFlight = 0;
let lastStart = 0;
const waiting: (() => void)[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function slot(): Promise<void> {
  while (inFlight >= MAX_IN_FLIGHT) await new Promise<void>((r) => waiting.push(r));
  inFlight++;
  const wait = lastStart + GAP_MS - Date.now();
  lastStart = Math.max(Date.now(), lastStart + GAP_MS);
  if (wait > 0) await sleep(wait);
}
function release() {
  inFlight--;
  waiting.shift()?.();
}

interface Cached {
  status: number;
  body: unknown;
}

/** GET a REST path on the current site, from the cache when possible. */
export async function get(path: string): Promise<Cached> {
  const dir = join(__dirname, '.cache', current.site.name);
  const file = join(dir, `${createHash('sha1').update(path).digest('hex')}.json`);
  if (existsSync(file)) {
    stats.cached++;
    return JSON.parse(readFileSync(file, 'utf8')) as Cached;
  }
  for (let attempt = 0; ; attempt++) {
    await slot();
    let res: Response;
    try {
      stats.requests++;
      res = await fetch(current.site.base + path, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    } finally {
      release();
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await sleep((Number(res.headers.get('retry-after')) || 2 ** attempt * 5) * 1000);
      continue;
    }
    const text = await res.text();
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = { errorMessages: [`non-JSON response (${res.status})`] };
    }
    const out: Cached = { status: res.status, body };
    if (res.status < 500 && res.status !== 429) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, JSON.stringify(out));
    }
    return out;
  }
}

export interface Page {
  issues: any[];
  /** Where the next page starts, if there is one. */
  next?: string;
}

/** One page of a JQL search, on either API. */
export async function search(jql: string, maxResults: number, fields: string, from?: string): Promise<Page> {
  if (current.site.cloud) {
    const q = new URLSearchParams({ jql, maxResults: String(maxResults), fields });
    if (from) q.set('nextPageToken', from);
    const r = await get(`/rest/api/3/search/jql?${q}`);
    if (r.status !== 200) throw new Error(`Jira search ${r.status}`);
    const body = r.body as { issues: any[]; nextPageToken?: string; isLast?: boolean };
    return { issues: body.issues, next: body.isLast === false ? body.nextPageToken : undefined };
  }
  const startAt = Number(from ?? 0);
  const q = new URLSearchParams({ jql, maxResults: String(maxResults), fields, startAt: String(startAt) });
  const r = await get(`/rest/api/2/search?${q}`);
  if (r.status !== 200) throw new Error(`Jira search ${r.status}`);
  const body = r.body as { total: number; issues: any[] };
  const end = startAt + body.issues.length;
  return { issues: body.issues, next: body.issues.length && end < body.total ? String(end) : undefined };
}

const response = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

/** Serves ChangeRadar's Jira Cloud calls (route-encoded paths) from the current site. */
export async function requestJira(path: string) {
  const url = new URL(path, 'https://site.invalid');
  const issue = /^\/rest\/api\/3\/issue\/([A-Z][A-Z0-9]+-\d+)$/.exec(url.pathname);
  if (issue) {
    const r = await get(current.site.cloud ? path : `/rest/api/2/issue/${issue[1]}${url.search}`);
    const body = r.body as { key?: string; fields?: Record<string, unknown> };
    if (r.status === 200 && body.key === current.holdout && body.fields) {
      return response(200, { ...body, fields: { ...body.fields, issuelinks: [] } });
    }
    return response(r.status, r.body);
  }
  if (url.pathname === '/rest/api/3/search/jql') {
    const q = new URLSearchParams(url.search);
    const jql = q.get('jql') ?? '';
    q.set('jql', variantJql(jql));
    // Unchanged queries keep their exact path, so they share the cache with the shipped run.
    const changed = q.get('jql') !== jql;
    const r = await get(current.site.cloud ? (changed ? `/rest/api/3/search/jql?${q}` : path) : `/rest/api/2/search?${q}`);
    return response(r.status, r.body);
  }
  // user/bulk and anything else: not part of this eval.
  return response(404, {});
}

export async function requestConfluence() {
  return response(404, {});
}

/** Forge's route tag: values are URL-encoded into the path. */
export const route = (parts: TemplateStringsArray, ...values: unknown[]) =>
  parts.reduce((s, p, i) => s + p + (i < values.length ? encodeURIComponent(String(values[i])) : ''), '');
