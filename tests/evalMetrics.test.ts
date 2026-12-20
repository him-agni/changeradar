import { describe, expect, it } from 'vitest';
import { bootstrap, scoreIssue, summarize } from '../eval/metrics';

describe('eval metrics', () => {
  it('scores recall, hit and reciprocal rank within the top k', () => {
    const s = scoreIssue(['A', 'B', 'C', 'D'], new Set(['C', 'D', 'Z']), 3);
    expect(s).toEqual({ relevant: 3, found: 1, recall: 1 / 3, hit: 1, rr: 1 / 3 });
    expect(scoreIssue(['A'], new Set(['B']), 25)).toMatchObject({ found: 0, hit: 0, rr: 0 });
  });

  it('separates macro (per issue) from micro (per link) recall', () => {
    const s = summarize([scoreIssue(['A'], new Set(['A']), 25), scoreIssue([], new Set(['B', 'C', 'D']), 25)]);
    expect(s.macroRecall).toBe(0.5);
    expect(s.microRecall).toBe(0.25);
    expect(s.hitRate).toBe(0.5);
    expect(s.mrr).toBe(0.5);
  });

  it('gives a fixed, ordered bootstrap interval', () => {
    const v = [0, 0, 1, 1, 0.5];
    const [lo, hi] = bootstrap(v);
    expect(lo).toBeLessThanOrEqual(0.5);
    expect(hi).toBeGreaterThanOrEqual(0.5);
    expect(bootstrap(v)).toEqual([lo, hi]);
  });
});
