/**
 * The headline numbers for a result: an impact level with its reason, and how much ChangeRadar
 * found beyond Jira's own links. Pure, shared by the panel's summary strip, the Markdown report
 * and the analysis summary sentence.
 */
import type { Coverage, Edge, ImpactItem, ImpactResult, Relation } from '../types';

export type ImpactLevel = 'high' | 'medium' | 'low';

export interface ImpactOverview {
  level: ImpactLevel;
  /** Why the level is what it is, in one short sentence. */
  reason: string;
  /** Items with a statement the change contradicts. */
  conflicts: number;
  affected: number;
  maybe: number;
  unaffected: number;
  issues: number;
  pages: number;
  /** Owners of affected and maybe items. */
  people: number;
  /** Items connected to the change by a Jira issue link. */
  jiraLinked: number;
  /** Affected and maybe items: what needs a look. */
  found: number;
  /** Some searches failed: the counts are a lower bound. */
  incomplete: boolean;
}

/**
 * What the user must know about the search itself, or nothing when it was complete. Failed searches
 * come first: they mean items may be missing, so a low count is not a clean bill of health.
 */
export function coverageNotes(coverage: Coverage | undefined): { incomplete?: string; unavailable?: string } {
  if (!coverage) return {};
  return {
    incomplete: coverage.failed.length
      ? `Some searches failed, so items may be missing: ${coverage.failed.join('; ')}. Analyze again to retry.`
      : undefined,
    unavailable: coverage.unavailable.length
      ? `Not searched: ${coverage.unavailable.join(', ')} is not available to you on this site.`
      : undefined,
  };
}

/** Issue-link relations. Mentions are explicit too, but they are not Jira links. */
const LINK_RELATIONS: ReadonlySet<Relation> = new Set(['blocks', 'blocked-by', 'relates', 'duplicates']);

/** Items connected by a Jira issue link. Counted by relation, so demo links count like live ones. */
export function linkedCount(items: ImpactItem[], edges: Edge[]): number {
  const byId = new Map(edges.map((e) => [e.id, e]));
  return items.filter((i) => i.edgeIds.some((id) => LINK_RELATIONS.has(byId.get(id)?.relation as Relation))).length;
}

export function hasConflict(item: ImpactItem, edges: Map<string, Edge>): boolean {
  return item.edgeIds.some((id) => edges.get(id)?.relation === 'conflict');
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function impactOverview(result: Pick<ImpactResult, 'items' | 'edges' | 'notifications'> & { coverage?: Coverage }): ImpactOverview {
  const { items, edges } = result;
  const byId = new Map(edges.map((e) => [e.id, e]));
  const count = (v: ImpactItem['verdict']) => items.filter((i) => i.verdict === v).length;
  const affected = count('affected');
  const maybe = count('maybe');
  const conflicts = items.filter((i) => hasConflict(i, byId)).length;

  // Fixed thresholds, so the level is as checkable as the verdicts.
  let level: ImpactLevel;
  let reason: string;
  if (conflicts > 0) {
    level = 'high';
    reason = `${plural(conflicts, 'item states', 'items state')} something this change contradicts.`;
  } else if (affected >= 3) {
    level = 'high';
    reason = `${plural(affected, 'item is', 'items are')} likely affected.`;
  } else if (affected > 0 || maybe >= 3) {
    level = 'medium';
    reason = affected > 0 ? `${plural(affected, 'item is', 'items are')} likely affected.` : `${maybe} items may be affected.`;
  } else {
    level = 'low';
    reason = maybe > 0 ? `Only ${plural(maybe, 'item', 'items')} may be affected.` : 'Nothing connected looks affected.';
  }

  const incomplete = (result.coverage?.failed.length ?? 0) > 0;
  if (incomplete) reason += ' Some searches failed, so there may be more.';

  return {
    level,
    reason,
    conflicts,
    affected,
    maybe,
    unaffected: count('unaffected'),
    issues: items.filter((i) => i.type === 'issue').length,
    pages: items.filter((i) => i.type === 'page').length,
    people: result.notifications.length,
    jiraLinked: linkedCount(items, edges),
    found: affected + maybe,
    incomplete,
  };
}
