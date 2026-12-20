/**
 * Retrieval entry point: reads the changed issue, then searches Jira and Confluence in parallel.
 * Confluence failures (not installed, no access) never stop the analysis; they become a note.
 */
import api, { assumeTrustedRoute } from '@forge/api';
import type { ChangeInfo, RetrievalBundle } from '../types';
import { changeTerms, queryGroups } from '../core/terms';
import { findRelatedIssues, getChange } from './jira';
import { findRelatedPages } from './confluence';

export { getChange };

/** Fills in display names for owners that only have an account id (page owners). */
async function nameOwners(bundle: RetrievalBundle): Promise<void> {
  const missing = [...new Set(bundle.candidates.filter((c) => c.owner && !c.owner.displayName).map((c) => c.owner!.accountId))];
  if (missing.length === 0) return;
  // route`` encodes one value per slot, so build the repeated accountId parameter ourselves.
  const query = missing.map((id) => `accountId=${encodeURIComponent(id)}`).join('&');
  try {
    const res = await api.asUser().requestJira(assumeTrustedRoute(`/rest/api/3/user/bulk?${query}&maxResults=50`));
    if (!res.ok) return;
    const { values } = (await res.json()) as { values?: { accountId: string; displayName: string }[] };
    const names = new Map((values ?? []).map((u) => [u.accountId, u.displayName]));
    for (const c of bundle.candidates) {
      if (c.owner && !c.owner.displayName) c.owner.displayName = names.get(c.owner.accountId);
    }
  } catch {
    // Names are cosmetic; account ids still work for mentions.
  }
}

export async function retrieve(change: ChangeInfo, raw: Parameters<typeof findRelatedIssues>[1]): Promise<RetrievalBundle> {
  const ct = changeTerms(change.after, change.before);
  const groups = queryGroups(ct);
  const [jira, confluence] = await Promise.all([
    findRelatedIssues(change, raw, { ...groups, title: ct.title }),
    findRelatedPages(change, groups, ct),
  ]);
  const bundle: RetrievalBundle = {
    change,
    candidates: [...jira.candidates, ...confluence.candidates],
    edges: [...jira.edges, ...confluence.edges],
    notes: [`terms: ${groups.introduced.length}+${groups.topic.length}`, ...jira.notes, ...confluence.notes],
    coverage: {
      failed: [...jira.coverage.failed, ...confluence.coverage.failed],
      capped: [...jira.coverage.capped, ...confluence.coverage.capped],
      unavailable: confluence.coverage.unavailable,
    },
  };
  await nameOwners(bundle);
  return bundle;
}
