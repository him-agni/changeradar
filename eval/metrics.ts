/**
 * Ranking metrics for the held-out-links eval. Pure functions, unit-tested in tests/evalMetrics.test.ts.
 *
 * For one changed issue: `ranked` is what a method shows, best first; `relevant` is the held-out set.
 * recall@k: share of relevant items in the top k. hit@k: 1 if any is. MRR: 1 / rank of the first hit.
 */

export interface IssueScore {
  relevant: number;
  found: number;
  recall: number;
  hit: number;
  rr: number;
}

export function scoreIssue(ranked: string[], relevant: Set<string>, k: number): IssueScore {
  const top = ranked.slice(0, k);
  const found = top.filter((id) => relevant.has(id)).length;
  const first = top.findIndex((id) => relevant.has(id));
  return {
    relevant: relevant.size,
    found,
    recall: relevant.size ? found / relevant.size : 0,
    hit: found > 0 ? 1 : 0,
    rr: first >= 0 ? 1 / (first + 1) : 0,
  };
}

export interface Summary {
  issues: number;
  /** Mean of per-issue recall (each issue counts once). */
  macroRecall: number;
  /** Found links over all links (issues with many links count more). */
  microRecall: number;
  hitRate: number;
  mrr: number;
}

export function summarize(scores: IssueScore[]): Summary {
  const n = scores.length || 1;
  const sum = (f: (s: IssueScore) => number) => scores.reduce((a, s) => a + f(s), 0);
  const relevant = sum((s) => s.relevant);
  return {
    issues: scores.length,
    macroRecall: sum((s) => s.recall) / n,
    microRecall: relevant ? sum((s) => s.found) / relevant : 0,
    hitRate: sum((s) => s.hit) / n,
    mrr: sum((s) => s.rr) / n,
  };
}

/** Percentile bootstrap 95% interval of a per-issue mean, with a fixed seed so reruns match. */
export function bootstrap(values: number[], rounds = 2000, seed = 7): [number, number] {
  if (values.length === 0) return [0, 0];
  let s = seed >>> 0;
  const rand = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const means: number[] = [];
  for (let r = 0; r < rounds; r++) {
    let total = 0;
    for (let i = 0; i < values.length; i++) total += values[Math.floor(rand() * values.length)];
    means.push(total / values.length);
  }
  means.sort((a, b) => a - b);
  return [means[Math.floor(rounds * 0.025)], means[Math.floor(rounds * 0.975)]];
}
