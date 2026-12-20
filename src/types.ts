/**
 * Shared shapes for ChangeRadar. Retrieval produces a RetrievalBundle; analysis turns it into an
 * ImpactResult. The panel, the Rovo action and the tests all use these types.
 */

export interface Person {
  accountId: string;
  displayName?: string;
}

/** Jira status category: to do, in progress, done. */
export type StatusCategory = 'new' | 'indeterminate' | 'done';

export interface TextVersion {
  title: string;
  text: string;
}

/** The issue being changed, with its text before and after the latest edit when Jira's history has it. */
export interface ChangeInfo {
  key: string;
  url: string;
  status: string;
  statusCategory: StatusCategory;
  assignee?: Person;
  projectKey: string;
  components: string[];
  epicKey?: string;
  updated: string;
  before?: TextVersion;
  after: TextVersion;
}

export type NodeType = 'issue' | 'page';

/** Something the change might affect: a Jira issue or a Confluence page. */
export interface Candidate {
  /** Issue key (AUTH-14) or "page:<id>". */
  id: string;
  type: NodeType;
  title: string;
  /** Plain text of the description or page body (already trimmed for size). */
  text: string;
  url: string;
  status?: string;
  statusCategory?: StatusCategory;
  owner?: Person;
  components?: string[];
  epicKey?: string;
  projectKey?: string;
  spaceKey?: string;
  updated?: string;
}

/**
 * How a candidate connects to the change, from the candidate's point of view:
 * - blocks: the change blocks this item. blocked-by: this item blocks the change.
 * - relates / duplicates: Jira link of that kind.
 * - mentions: the item's text contains the changed issue's key.
 * - same-component / same-epic: shared Jira structure, no link.
 * - text-match: shares terms with the change. conflict: states something the change contradicts.
 */
export type Relation =
  'blocks' | 'blocked-by' | 'relates' | 'duplicates' | 'mentions' | 'same-component' | 'same-epic' | 'text-match' | 'conflict';

/** Where the evidence came from. */
export type Origin = 'jira-link' | 'jira-jql' | 'confluence-cql' | 'text-analysis' | 'demo';

export type EdgeKind = 'explicit' | 'inferred';

export interface Evidence {
  origin: Origin;
  /** At most 300 characters; shown to the user and to Rovo. */
  snippet: string;
  url?: string;
  /** Terms from the change that this evidence matched, for text-match and conflict edges. */
  terms?: string[];
}

/** An edge found by retrieval, before ids and kinds are assigned. */
export interface RawEdge {
  target: string;
  relation: Relation;
  origin: Origin;
  snippet: string;
  url?: string;
  /** Free-form detail such as the component name or Jira link label. */
  detail?: string;
}

/**
 * How complete the search was, in words a user can act on. A result with failed searches is a lower
 * bound, not a clean bill of health.
 */
export interface Coverage {
  /** Searches or reads that failed, e.g. "Jira component search". */
  failed: string[];
  /** Searches that returned their limit, so older matches were not checked. */
  capped: string[];
  /** Sources the user cannot reach on this site, e.g. Confluence on a Jira-only site. */
  unavailable: string[];
}

export const FULL_COVERAGE: Coverage = { failed: [], capped: [], unavailable: [] };

export interface RetrievalBundle {
  change: ChangeInfo;
  candidates: Candidate[];
  edges: RawEdge[];
  /** Ids and counts only, for the footer and logs (never issue text). */
  notes: string[];
  coverage?: Coverage;
}

export interface Edge {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
  relation: Relation;
  detail?: string;
  evidence: Evidence;
}

export type Verdict = 'affected' | 'maybe' | 'unaffected';

export interface ImpactItem {
  nodeId: string;
  type: NodeType;
  title: string;
  url: string;
  status?: string;
  owner?: Person;
  /** Where the item lives, e.g. "Jira project AUTH" or "Confluence space Human Resources". */
  where?: string;
  verdict: Verdict;
  /** 0 to 1. */
  confidence: number;
  prescore: number;
  reason: string;
  suggestedAction: string;
  edgeIds: string[];
}

export interface Notification {
  accountId: string;
  displayName?: string;
  message: string;
  nodeIds: string[];
}

export interface ImpactResult {
  issueKey: string;
  change: { before?: TextVersion; after: TextVersion; addedTerms: string[]; changeTerms: string[] };
  summary: string;
  items: ImpactItem[];
  edges: Edge[];
  notifications: Notification[];
  source: 'rules' | 'demo';
  generatedAt: string;
  issueUpdatedAt: string;
  stats: { candidates: number; shown: number; explicit: number; inferred: number };
  notes: string[];
  coverage: Coverage;
}
