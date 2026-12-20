/**
 * The planted answer key, run 5 times: accuracy, run-to-run stability, invented ids and cost.
 * The analysis has no model in it, so the 5 runs should be identical; this checks that they are.
 *
 * Run: npm run eval
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import answerKey from '../fixtures/answer-key.json';
import { ALGORITHM_VERSION, analyze } from '../src/core/analyze';
import { demoBundle, demoNodeIds } from '../src/demo/fixtureBundle';

const RUNS = 5;
const NOW = new Date('2026-12-20T00:00:00Z');

describe('answer key, 5 runs', () => {
  it('scores each run against fixtures/answer-key.json', () => {
    const ids = demoNodeIds();
    const runs = Array.from({ length: RUNS }, () => {
      const bundle = demoBundle();
      const t0 = performance.now();
      const result = analyze(bundle, 'demo', NOW);
      const ms = performance.now() - t0;
      const verdictOf = (id: string) => result.items.find((i) => i.nodeId === ids[id])?.verdict ?? 'unaffected';
      const known = new Set(bundle.candidates.map((c) => c.id));
      const edgeIds = new Set(result.edges.map((e) => e.id));
      const connected = answerKey.items.filter((i) => i.how !== 'none');
      return {
        verdictsCorrect: answerKey.items.filter((i) => verdictOf(i.id) === i.verdict).length,
        verdictsTotal: answerKey.items.length,
        connectedShown: connected.filter((i) => result.items.some((x) => x.nodeId === ids[i.id])).length,
        connectedTotal: connected.length,
        // An item the retrieval never returned would be invented.
        inventedItems: result.items.filter((i) => !known.has(i.nodeId)).length,
        itemsWithoutEvidence: result.items.filter((i) => i.edgeIds.length === 0 || i.edgeIds.some((e) => !edgeIds.has(e))).length,
        longSnippets: result.edges.filter((e) => e.evidence.snippet.length > 300).length,
        // The report and the Rovo agent list these first.
        conflicts: result.items.filter((i) => i.edgeIds.some((e) => result.edges.find((x) => x.id === e)?.relation === 'conflict')).length,
        shown: result.items.length,
        ms: Number(ms.toFixed(2)),
        hash: createHash('sha256')
          .update(JSON.stringify({ ...result, generatedAt: '' }))
          .digest('hex')
          .slice(0, 16),
      };
    });
    const out = {
      algorithm: ALGORITHM_VERSION,
      runs,
      identical: new Set(runs.map((r) => r.hash)).size === 1,
      modelCalls: 0,
      costUsd: 0,
    };
    writeFileSync(join(__dirname, 'results', 'answer-key.json'), JSON.stringify(out, null, 1));
    expect(out.identical).toBe(true);
    expect(runs.every((r) => r.inventedItems === 0 && r.itemsWithoutEvidence === 0 && r.longSnippets === 0)).toBe(true);
  });
});
