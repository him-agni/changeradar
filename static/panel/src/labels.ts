/** Plain-language labels for relations, origins and items, shared by the graph, list and drawer. */
import type { Edge, ImpactItem, Origin, Relation } from './types';

/** Strongest first: the graph labels each spoke with the item's strongest relation. */
const STRENGTH: Relation[] = [
  'blocks',
  'blocked-by',
  'conflict',
  'duplicates',
  'mentions',
  'relates',
  'text-match',
  'same-component',
  'same-epic',
];

export function relationLabel(relation: Relation, changeKey: string): string {
  switch (relation) {
    case 'blocks':
      return `Blocked by ${changeKey}`;
    case 'blocked-by':
      return `Blocks ${changeKey}`;
    case 'relates':
      return `Linked: relates to ${changeKey}`;
    case 'duplicates':
      return `Linked: duplicates ${changeKey}`;
    case 'mentions':
      return `Mentions ${changeKey}`;
    case 'same-component':
      return 'Same component';
    case 'same-epic':
      return 'Same epic';
    case 'text-match':
      return 'Shares terms with the change';
    case 'conflict':
      return 'States something the change contradicts';
  }
}

/** Short spoke label, shown only for Jira links and mentions. */
export function spokeLabel(relation: Relation): string | undefined {
  switch (relation) {
    case 'blocks':
      return 'blocks';
    case 'blocked-by':
      return 'blocked by';
    case 'relates':
      return 'relates';
    case 'duplicates':
      return 'duplicates';
    case 'mentions':
      return 'mentions';
    default:
      // Conflicts are tagged on the node instead: inner spokes are too short to show a label.
      return undefined;
  }
}

export function originLabel(origin: Origin): string {
  switch (origin) {
    case 'jira-link':
      return 'Jira issue link';
    case 'jira-jql':
      return 'Jira search (JQL)';
    case 'confluence-cql':
      return 'Confluence search (CQL)';
    case 'text-analysis':
      return 'Text comparison';
    case 'demo':
      return 'Demo fixture';
  }
}

/** Strongest evidence first. */
export function byStrength(edges: Edge[]): Edge[] {
  return [...edges].sort((a, b) => STRENGTH.indexOf(a.relation) - STRENGTH.indexOf(b.relation));
}

export function strongest(edges: Edge[]): Edge | undefined {
  return byStrength(edges)[0];
}

/** Jira links and mentions are explicit; everything else ChangeRadar inferred. */
export function hasExplicit(edges: Edge[]): boolean {
  return edges.some((e) => e.kind === 'explicit');
}

/** Issue key for issues; "Page" for Confluence pages. */
export function itemLabel(item: ImpactItem): string {
  return item.type === 'issue' ? item.nodeId : 'Page';
}

export function percent(n: number): string {
  return `${Math.round(n * 100)}%`;
}

/** Demo items have no real URL. */
/** Site paths (/browse/..., /wiki/...) and https links only: demo "#" links and other schemes are not opened. */
export function hasLink(url?: string): url is string {
  return !!url && ((url.startsWith('/') && !url.startsWith('//')) || url.startsWith('https://'));
}
