/**
 * Confluence retrieval, as the current user. CQL finds pages that mention the issue key or the change's
 * terms; bodies are fetched only for the 10 most promising pages to keep the analysis fast.
 */
import api, { route } from '@forge/api';
import type { Candidate, ChangeInfo, Coverage, RawEdge } from '../types';
import { errorCode } from './jira';
import { mentionedAccountIds, snippet, storageToText } from '../core/text';
import { searchPhrases, terms } from '../core/terms';

const SEARCH_LIMIT = 15;
const BODY_LIMIT = 12;

interface CqlResult {
  content?: { id: string; type: string; title: string; _links?: { webui?: string } };
  excerpt?: string;
  lastModified?: string;
  resultGlobalContainer?: { title?: string };
}

async function cql(query: string): Promise<CqlResult[]> {
  const res = await api.asUser().requestConfluence(route`/wiki/rest/api/search?cql=${query}&limit=${SEARCH_LIMIT}`);
  if (!res.ok) throw new Error(`Confluence search ${res.status}`);
  return ((await res.json()) as { results?: CqlResult[] }).results ?? [];
}

interface PageBody {
  title: string;
  ownerId?: string;
  authorId?: string;
  body?: { storage?: { value?: string } };
  _links?: { webui?: string };
}

async function pageBody(id: string): Promise<PageBody | undefined> {
  const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${id}?body-format=storage`);
  return res.ok ? ((await res.json()) as PageBody) : undefined;
}

const quote = (s: string) => `"${s.replace(/"/g, '\\"')}"`;
const pageUrl = (webui?: string) => (webui ? `/wiki${webui}` : '/wiki');
const clean = (excerpt?: string) => (excerpt ?? '').replace(/@@@(end)?hl@@@/g, '').replace(/<[^>]+>/g, '');

export interface ConfluenceFindings {
  candidates: Candidate[];
  edges: RawEdge[];
  notes: string[];
  coverage: Coverage;
}

const SEARCH_LABEL: Record<string, string> = {
  mentions: 'Confluence search for mentions of the issue',
  'introduced terms': 'Confluence text search for the new terms',
  'topic terms': 'Confluence text search for the topic',
};
/** Statuses that mean the user cannot reach Confluence here (not installed, or no access), not a failure. */
const UNREACHABLE = new Set(['401', '403', '404']);

export async function findRelatedPages(
  change: ChangeInfo,
  groups: { introduced: string[]; topic: string[] },
  ct: { all: string[]; added: string[] },
): Promise<ConfluenceFindings> {
  const notes: string[] = [];
  const edges: RawEdge[] = [];
  const failed: string[] = [];
  const capped: string[] = [];
  const unreachable: string[] = [];
  let ran = 0;
  // One CQL query per term group, so common topic words cannot crowd out what the change introduces.
  const textCql = (group: string[]) => {
    const phrases = group.flatMap(searchPhrases);
    return phrases.length ? `type = page AND (${phrases.map((p) => `text ~ ${quote(p)}`).join(' OR ')})` : '';
  };

  const run = async (name: string, q: string) => {
    if (!q) return [] as CqlResult[];
    ran += 1;
    try {
      const r = await cql(q);
      notes.push(`confluence ${name}: ${r.length}`);
      if (r.length >= SEARCH_LIMIT) capped.push(SEARCH_LABEL[name]);
      return r;
    } catch (e) {
      const code = errorCode(e);
      notes.push(`confluence ${name}: unavailable (${code})`);
      (UNREACHABLE.has(code) ? unreachable : failed).push(SEARCH_LABEL[name]);
      return [] as CqlResult[];
    }
  };
  const [mentions, introduced, topic] = await Promise.all([
    run('mentions', `type = page AND text ~ ${quote(change.key)}`),
    run('introduced terms', textCql(groups.introduced)),
    run('topic terms', textCql(groups.topic)),
  ]);

  // Rank search hits by shared terms in title and excerpt; terms the change introduces count double.
  const termSet = new Set(ct.all);
  const addedSet = new Set(ct.added);
  const mentionIds = new Set(mentions.map((r) => r.content?.id));
  const hits = new Map<string, CqlResult>();
  for (const r of [...mentions, ...introduced, ...topic]) if (r.content?.type === 'page') hits.set(r.content.id, r);
  const ranked = [...hits.values()]
    .map((r) => ({
      r,
      score:
        (mentionIds.has(r.content!.id) ? 10 : 0) +
        terms(`${r.content!.title}\n${clean(r.excerpt)}`)
          .filter((t) => termSet.has(t))
          .reduce((sum, t) => sum + (addedSet.has(t) ? 2 : 1), 0),
    }))
    .sort((a, b) => b.score - a.score);
  if (ranked.length > BODY_LIMIT) capped.push(`Confluence pages read in full (top ${BODY_LIMIT} of ${ranked.length})`);
  ranked.length = Math.min(ranked.length, BODY_LIMIT);

  // One unreadable page must not stop the analysis: it falls back to its search excerpt.
  const pages = await Promise.all(
    ranked.map(({ r }) =>
      pageBody(r.content!.id).then(
        (b) => ({ r, b }),
        () => ({ r, b: undefined }),
      ),
    ),
  );
  const unread = pages.filter((p) => !p.b).length;
  if (unread) failed.push(`${unread} Confluence ${unread === 1 ? 'page' : 'pages'} could not be read in full`);

  const candidates: Candidate[] = [];
  for (const { r, b } of pages) {
    const id = `page:${r.content!.id}`;
    const html = b?.body?.storage?.value ?? '';
    const text = html ? storageToText(html) : clean(r.excerpt);
    // An "Owner:" mention at the top of the page wins; otherwise the page owner, then its author.
    const ownerId = mentionedAccountIds(html.slice(0, 600))[0] ?? b?.ownerId ?? b?.authorId;
    const url = pageUrl(b?._links?.webui ?? r.content!._links?.webui);
    candidates.push({
      id,
      type: 'page',
      title: r.content!.title,
      text,
      url,
      owner: ownerId ? { accountId: ownerId } : undefined,
      spaceKey: r.resultGlobalContainer?.title,
      updated: r.lastModified,
    });
    if (mentionIds.has(r.content!.id)) {
      const line = text.split('\n').find((l) => l.includes(change.key)) ?? `Mentions ${change.key}`;
      edges.push({ target: id, relation: 'mentions', origin: 'confluence-cql', snippet: snippet(line), url });
    }
  }
  notes.push(`confluence bodies: ${candidates.length - unread} of ${candidates.length}`);
  // Every search unreachable: Confluence is not there for this user, which is normal on a Jira-only site.
  const unavailable = ran > 0 && unreachable.length === ran ? ['Confluence'] : [];
  if (!unavailable.length) failed.push(...unreachable);
  return { candidates, edges, notes, coverage: { failed, capped, unavailable } };
}
