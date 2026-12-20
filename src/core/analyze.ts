/**
 * Deterministic impact analysis: RetrievalBundle -> ImpactResult.
 *
 * 1. Work out the change's terms, and which terms the change introduces (new text vs Jira history).
 * 2. Add text evidence to each candidate: shared terms, and "conflict" sentences that state an
 *    exclusive rule (only / no other / will not ...) about something the change touches.
 * 3. Pre-score every candidate from its edges, then assign a verdict with explicit rules.
 * 4. Every shown item carries at least one edge, and every reason is built from those edges.
 */
import { FULL_COVERAGE } from '../types';
import type { Candidate, Edge, ImpactItem, ImpactResult, Notification, RawEdge, Relation, RetrievalBundle, Verdict } from '../types';
import { changeTerms, terms, type ChangeTerms } from './terms';
import { sentences, snippet } from './text';
import { linkedCount } from './summary';

export const MAX_ITEMS = 25;
export const ALGORITHM_VERSION = 'rules-8';

const EXPLICIT: ReadonlySet<Relation> = new Set(['blocks', 'blocked-by', 'relates', 'duplicates', 'mentions']);
const STRONG_LINKS: ReadonlySet<Relation> = new Set(['blocks', 'blocked-by', 'duplicates', 'mentions']);

/** "Will not X", "cannot X": a statement that rules something out. If it shares the change's terms, it conflicts. */
const NEGATION_CUE =
  /\b(will not|won't|must not|cannot|can't|there is no(?! other)|not (?:integrate|support|allow|offer)|(?:is|are) not supported|unsupported|out of scope|not in scope|not planned|no plans? to)\b/i;
/**
 * "Only X", "no other way": a statement that limits things to X. It conflicts when X is the old way, and
 * agrees with the change when X is what the change introduces ("Only SSO login is allowed").
 */
const EXCLUSIVE_CUE = /\b(only|no other)\b/i;

interface TextSignal {
  /** Distinctive change terms the item shares (not introduced by the change). */
  core: string[];
  /** Terms the change introduces that the item mentions. */
  added: string[];
  /** Generic shared words: weak signal only. */
  generic: string[];
  titleMatch: boolean;
  bestSentence?: string;
  conflict?: string;
}

/**
 * How many of the change's distinctive terms count, title first. A long bug report has dozens of terms
 * (stack traces, config names), and matching all of them makes every issue on the site look related.
 * Terms the change introduces always count.
 */
export const KEY_TERMS = 12;

/** Compares a candidate's text with the change's terms. */
export function textSignal(c: Candidate, ct: ChangeTerms): TextSignal {
  const addedSet = new Set(ct.added);
  const changeSet = new Set([...ct.all.slice(0, KEY_TERMS), ...ct.added]);
  const titleTerms = new Set(terms(c.title));
  const bodyTerms = new Set(terms(`${c.title}\n${c.text}`));

  const matched = ct.all.filter((t) => changeSet.has(t) && bodyTerms.has(t));
  const added = matched.filter((t) => addedSet.has(t));
  const core = matched.filter((t) => !addedSet.has(t));
  const generic = ct.generic.filter((t) => bodyTerms.has(t));
  const titleMatch = [...titleTerms].some((t) => changeSet.has(t));

  // The quoted sentence should show what the change introduces when the item mentions it,
  // so an introduced term outweighs any number of shared topic words.
  let bestSentence: string | undefined;
  let bestScore = 0;
  let conflict: string | undefined;
  for (const s of sentences(c.text)) {
    const st = terms(s).filter((t) => changeSet.has(t));
    const score = st.length + 10 * st.filter((t) => addedSet.has(t)).length;
    if (score > bestScore) {
      bestScore = score;
      bestSentence = s;
    }
    // A conflict needs something new to conflict with: a change without an edit adds nothing. Then the
    // sentence either rules out what the change adds ("will not support SSO"), or limits things to the
    // old way ("email is the only way to sign in"). Bug reports say "cannot" and "only" all the time;
    // without these conditions, every one of them would read as a conflict.
    const mentionsNew = st.some((t) => addedSet.has(t));
    const rulesOutNew = mentionsNew && NEGATION_CUE.test(s);
    const limitsToOld = st.length > 0 && !mentionsNew && EXCLUSIVE_CUE.test(s);
    if (!conflict && addedSet.size > 0 && (rulesOutNew || limitsToOld)) conflict = s;
  }
  return { core, added, generic, titleMatch, bestSentence, conflict };
}

const EXPLICIT_WEIGHT: Partial<Record<Relation, number>> = {
  blocks: 1.0,
  'blocked-by': 0.9,
  duplicates: 0.7,
  relates: 0.6,
  mentions: 0.5,
};

interface Scored {
  candidate: Candidate;
  edges: RawEdge[];
  signal: TextSignal;
  prescore: number;
  verdict: Verdict;
  confidence: number;
}

function has(edges: RawEdge[], ...relations: Relation[]) {
  return edges.some((e) => relations.includes(e.relation));
}

/** Pre-score from edges, text overlap and status. Also the whole result when no AI is used. */
export function prescore(c: Candidate, edges: RawEdge[], s: TextSignal, changeAssignee?: string): number {
  const overlap = s.core.length + s.added.length > 0;
  let explicit = 0;
  for (const e of edges) {
    let w = EXPLICIT_WEIGHT[e.relation] ?? 0;
    if (e.relation === 'relates' && !overlap) w = 0.25;
    explicit = Math.max(explicit, w);
  }
  const structure = Math.min(0.4, (has(edges, 'same-component') ? 0.4 : 0) + (has(edges, 'same-epic') ? 0.3 : 0));
  const text = Math.min(0.7, 0.15 * s.core.length + 0.2 * s.added.length + 0.03 * s.generic.length + (s.titleMatch ? 0.15 : 0));
  const conflict = s.conflict ? 0.5 : 0;

  let score = explicit + structure + text + conflict;
  if (c.statusCategory === 'done') score *= 0.5;
  else if (c.statusCategory === 'indeterminate') score *= 1.15;
  if (changeAssignee && c.owner?.accountId === changeAssignee) score += 0.05;
  return Math.round(score * 100) / 100;
}

export const MAYBE_THRESHOLD = 0.25;
export const ACTIVE_AFFECTED_THRESHOLD = 0.9;

/**
 * Verdict rules, in order. Structure alone (same epic or component) and generic words alone are never
 * evidence of impact.
 * - affected: a blocking link, a conflict sentence, or work in progress that either mentions what the
 *   change introduces or scores high on shared terms and structure.
 * - done work is at most "maybe": it may need rework, but nothing is in flight.
 */
export function verdictFor(c: Candidate, edges: RawEdge[], s: TextSignal, score: number): Verdict {
  const overlap = s.core.length + s.added.length > 0;
  if (!overlap && !edges.some((e) => STRONG_LINKS.has(e.relation))) return 'unaffected';
  if (c.statusCategory === 'done') return score >= MAYBE_THRESHOLD ? 'maybe' : 'unaffected';
  const active = c.statusCategory === 'indeterminate';
  if (has(edges, 'blocks', 'blocked-by') || s.conflict) return 'affected';
  if (active && (s.added.length > 0 || score >= ACTIVE_AFFECTED_THRESHOLD)) return 'affected';
  return score >= MAYBE_THRESHOLD ? 'maybe' : 'unaffected';
}

function confidenceFor(verdict: Verdict, score: number, s: TextSignal): number {
  const c =
    verdict === 'affected'
      ? 0.55 + score / 4
      : verdict === 'maybe'
        ? 0.35 + Math.min(0.3, score / 4)
        : s.core.length + s.added.length === 0
          ? 0.75
          : 0.5;
  return Math.round(Math.min(0.95, c) * 100) / 100;
}

function listTerms(t: string[]): string {
  const shown = t.slice(0, 4).map((x) => (x.length <= 4 ? x.toUpperCase() : x));
  return shown.length <= 1 ? shown.join('') : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

function whereOf(c: Candidate): string | undefined {
  if (c.type === 'page') return c.spaceKey ? `Confluence space ${c.spaceKey}` : undefined;
  return c.projectKey ? `Jira project ${c.projectKey}` : undefined;
}

/** Builds the reason from the strongest evidence, so every sentence is checkable. */
function reasonFor(changeKey: string, x: Scored): string {
  const { edges, signal: s, verdict, candidate: c } = x;
  const parts: string[] = [];
  const link = edges.find((e) => EXPLICIT.has(e.relation) && e.relation !== 'mentions');
  if (verdict === 'unaffected' && link) {
    return `Linked to ${changeKey} (${link.detail ?? link.relation}), but shares no terms with the change.`;
  }
  if (has(edges, 'blocks')) parts.push(`Blocked by ${changeKey}`);
  else if (has(edges, 'blocked-by')) parts.push(`Blocks ${changeKey}`);
  else if (link) parts.push(`Linked to ${changeKey} (${link.detail ?? link.relation})`);
  if (has(edges, 'mentions')) parts.push(`mentions ${changeKey} directly`);
  if (s.conflict) parts.push(`says "${snippet(s.conflict, 110)}"`);
  if (s.added.length) parts.push(`mentions ${listTerms(s.added)}, which the change introduces`);
  else if (s.core.length) parts.push(`covers ${listTerms(s.core)}`);
  const comp = edges.find((e) => e.relation === 'same-component');
  if (comp && parts.length < 3) parts.push(`shares the ${comp.detail} component`);
  if (c.status && c.statusCategory !== 'new') parts.push(`status ${c.status}`);
  const text = parts.join('; ');
  return text.charAt(0).toUpperCase() + text.slice(1) + '.';
}

function actionFor(x: Scored): string {
  const { candidate: c, verdict, signal } = x;
  if (verdict === 'unaffected') return 'No action needed';
  if (c.type === 'page') {
    if (signal.conflict && /decision/i.test(c.title)) return 'Revisit this decision before approving the change';
    return verdict === 'affected' ? 'Update the page for the new behavior' : 'Check whether the page needs an update';
  }
  if (verdict === 'affected') {
    return /\b(test|qa)\b/i.test(c.title) ? 'Add test cases for the new behavior' : 'Review scope and acceptance criteria';
  }
  return 'Confirm with the owner';
}

const VERDICT_RANK: Record<Verdict, number> = { affected: 0, maybe: 1, unaffected: 2 };

/**
 * Order within a verdict: the pre-score, plus what predicted related issues on real Jira data
 * (docs/eval.md): someone wrote the issue key, the summaries share the change's title terms, and the
 * item is in the change's own project. Ordering only; verdicts do not use it.
 */
export function rankScore(x: Pick<Scored, 'candidate' | 'edges' | 'prescore'>, ct: ChangeTerms, projectKey: string): number {
  const titleTerms = new Set(terms(x.candidate.title));
  const titleSim = ct.title.length ? ct.title.filter((t) => titleTerms.has(t)).length / ct.title.length : 0;
  const mentioned = has(x.edges, 'mentions') ? 0.3 : 0;
  const elsewhere =
    x.candidate.type === 'issue' && x.candidate.projectKey !== projectKey && !x.edges.some((e) => EXPLICIT.has(e.relation)) ? 0.15 : 0;
  return x.prescore + mentioned + 0.3 * titleSim - elsewhere;
}

export function analyze(bundle: RetrievalBundle, source: 'rules' | 'demo' = 'rules', now = new Date()): ImpactResult {
  const { change } = bundle;
  const ct = changeTerms(change.after, change.before);

  // Group retrieval edges by candidate, and add text evidence.
  const byTarget = new Map<string, RawEdge[]>();
  for (const e of bundle.edges) {
    if (!byTarget.has(e.target)) byTarget.set(e.target, []);
    byTarget.get(e.target)!.push(e);
  }

  const scored: Scored[] = [];
  for (const c of bundle.candidates) {
    if (c.id === change.key) continue;
    const edges = [...(byTarget.get(c.id) ?? [])];
    const s = textSignal(c, ct);
    const matchedTerms = [...s.added, ...s.core];
    if (matchedTerms.length && s.bestSentence) {
      edges.push({
        target: c.id,
        relation: 'text-match',
        origin: 'text-analysis',
        snippet: snippet(s.bestSentence),
        url: c.url,
        detail: matchedTerms.join(', '),
      });
    }
    if (s.conflict) {
      edges.push({ target: c.id, relation: 'conflict', origin: 'text-analysis', snippet: snippet(s.conflict), url: c.url });
    }
    if (edges.length === 0) continue; // Never show an item without evidence.
    const score = prescore(c, edges, s, change.assignee?.accountId);
    const verdict = verdictFor(c, edges, s, score);
    scored.push({ candidate: c, edges, signal: s, prescore: score, verdict, confidence: confidenceFor(verdict, score, s) });
  }

  // Inferred-only items with no impact are noise: count them but do not show them.
  const visible = scored.filter((x) => x.verdict !== 'unaffected' || x.edges.some((e) => EXPLICIT.has(e.relation)));
  const rank = new Map(visible.map((x) => [x, rankScore(x, ct, change.projectKey)]));
  visible.sort((a, b) => VERDICT_RANK[a.verdict] - VERDICT_RANK[b.verdict] || rank.get(b)! - rank.get(a)!);
  const shown = visible.slice(0, MAX_ITEMS);

  const edges: Edge[] = [];
  const items: ImpactItem[] = shown.map((x) => {
    const edgeIds: string[] = [];
    for (const e of x.edges) {
      const id = `e${edges.length + 1}`;
      edgeIds.push(id);
      edges.push({
        id,
        source: change.key,
        target: x.candidate.id,
        kind: EXPLICIT.has(e.relation) ? 'explicit' : 'inferred',
        relation: e.relation,
        detail: e.detail,
        evidence: {
          origin: e.origin,
          snippet: e.snippet,
          url: e.url,
          terms: e.relation === 'text-match' ? [...x.signal.added, ...x.signal.core] : undefined,
        },
      });
    }
    return {
      nodeId: x.candidate.id,
      type: x.candidate.type,
      title: x.candidate.title,
      url: x.candidate.url,
      status: x.candidate.status,
      owner: x.candidate.owner,
      where: whereOf(x.candidate),
      verdict: x.verdict,
      confidence: x.confidence,
      prescore: x.prescore,
      reason: reasonFor(change.key, x),
      suggestedAction: actionFor(x),
      edgeIds,
    };
  });

  const count = (v: Verdict) => items.filter((i) => i.verdict === v).length;
  const linked = linkedCount(items, edges);
  const found = count('affected') + count('maybe');
  const summary =
    `"${change.after.title}": ${count('affected')} affected and ${count('maybe')} maybe affected ` +
    `across ${items.filter((i) => i.type === 'issue').length} issues and ${items.filter((i) => i.type === 'page').length} pages. ` +
    `Jira links show ${linked}; ChangeRadar found ${found} that need a look.`;

  return {
    issueKey: change.key,
    change: { before: change.before, after: change.after, addedTerms: ct.added, changeTerms: ct.all },
    summary,
    items,
    edges,
    notifications: notificationsFor(items),
    source,
    generatedAt: now.toISOString(),
    issueUpdatedAt: change.updated,
    stats: {
      candidates: bundle.candidates.length,
      shown: items.length,
      explicit: edges.filter((e) => e.kind === 'explicit').length,
      inferred: edges.filter((e) => e.kind === 'inferred').length,
    },
    notes: bundle.notes,
    coverage: {
      ...(bundle.coverage ?? FULL_COVERAGE),
      capped: [
        ...(bundle.coverage?.capped ?? []),
        ...(visible.length > shown.length ? [`items shown (top ${shown.length} of ${visible.length})`] : []),
      ],
    },
  };
}

/** One drafted note per owner of an affected or maybe item. */
function notificationsFor(items: ImpactItem[]): Notification[] {
  const byOwner = new Map<string, ImpactItem[]>();
  for (const i of items) {
    if (i.verdict === 'unaffected' || !i.owner) continue;
    if (!byOwner.has(i.owner.accountId)) byOwner.set(i.owner.accountId, []);
    byOwner.get(i.owner.accountId)!.push(i);
  }
  return [...byOwner.entries()].map(([accountId, owned]) => ({
    accountId,
    displayName: owned[0].owner?.displayName,
    nodeIds: owned.map((i) => i.nodeId),
    // The comment's intro already says what is changing, so each note only names the person's items.
    message:
      'Please check ' +
      owned
        .map(
          (i) => `${i.type === 'page' ? `"${i.title}"` : i.nodeId} (${i.verdict === 'affected' ? 'likely affected' : 'may be affected'})`,
        )
        .join(', ') +
      '.',
  }));
}
