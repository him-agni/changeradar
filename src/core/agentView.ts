/**
 * What the Rovo agent's analyze-impact action returns: the panel's analysis, compact and evidence-first.
 * Pure, so the tests can check it against the demo fixture.
 */
import type { ImpactResult } from '../types';
import { snippet } from './text';

/** The change's own description, trimmed: the agent needs it to judge what the change means for each item. */
const CHANGE_TEXT = 600;
/** Items beyond this are the weakest; the panel still shows them. */
const MAX_AGENT_ITEMS = 15;

/** Compact, evidence-first view of a result for the Rovo agent. */
export function forAgent(r: ImpactResult) {
  const edges = new Map(r.edges.map((e) => [e.id, e]));
  const shown = r.items.slice(0, MAX_AGENT_ITEMS);
  const shownIds = new Set(shown.map((i) => i.nodeId));
  return {
    issueKey: r.issueKey,
    change: {
      before: r.change.before && { title: r.change.before.title, description: snippet(r.change.before.text, CHANGE_TEXT) },
      after: { title: r.change.after.title, description: snippet(r.change.after.text, CHANGE_TEXT) },
      introduces: r.change.addedTerms,
    },
    summary: r.summary,
    // How complete the search was. When complete is false, items may be missing: say so first.
    coverage: {
      complete: (r.coverage?.failed.length ?? 0) === 0,
      failedSearches: r.coverage?.failed ?? [],
      limitedSearches: r.coverage?.capped ?? [],
      notSearched: r.coverage?.unavailable ?? [],
      itemsHere: shown.length,
      itemsInPanel: r.items.length,
    },
    items: shown.map((i) => ({
      id: i.nodeId,
      type: i.type,
      title: i.title,
      status: i.status,
      owner: i.owner?.displayName,
      where: i.where,
      ruleVerdict: i.verdict,
      confidence: i.confidence,
      reason: i.reason,
      evidence: i.edgeIds.map((id) => {
        const e = edges.get(id)!;
        return { edgeId: id, relation: e.relation, kind: e.kind, source: e.evidence.origin, snippet: e.evidence.snippet };
      }),
    })),
    peopleToNotify: r.notifications
      .map((n) => ({ name: n.displayName, items: n.nodeIds.filter((id) => shownIds.has(id)) }))
      .filter((p) => p.items.length > 0),
  };
}
