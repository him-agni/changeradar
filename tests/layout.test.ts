import { describe, expect, it } from 'vitest';
import { analyze } from '../src/core/analyze';
import { demoBundle } from '../src/demo/fixtureBundle';
import type { ImpactItem, Verdict } from '../src/types';
import { CENTER_H, CENTER_W, ITEM_H, ITEM_W, radarLayout } from '../static/panel/src/graph/layout';

/** Boxes overlap, with a small margin so neighbours never touch. */
function overlaps(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) {
  const gap = 6;
  return Math.abs(a.x - b.x) * 2 < a.w + b.w + gap && Math.abs(a.y - b.y) * 2 < a.h + b.h + gap;
}

function fake(verdicts: Verdict[]): ImpactItem[] {
  return verdicts.map((verdict, i) => ({
    nodeId: `X-${i}`,
    type: 'issue',
    title: `Item ${i}`,
    url: '#',
    verdict,
    confidence: 0.5,
    prescore: 0.5,
    reason: '',
    suggestedAction: '',
    edgeIds: ['e1'],
  }));
}

function expectNoOverlap(items: ImpactItem[]) {
  const { placed } = radarLayout(items);
  expect(placed).toHaveLength(items.length);
  const center = { x: 0, y: 0, w: CENTER_W, h: CENTER_H };
  const boxes = placed.map((p) => ({ x: p.x, y: p.y, w: ITEM_W, h: ITEM_H, id: p.nodeId }));
  for (let i = 0; i < boxes.length; i++) {
    expect(overlaps(boxes[i], center), `${boxes[i].id} overlaps the centre`).toBe(false);
    for (let j = i + 1; j < boxes.length; j++) {
      expect(overlaps(boxes[i], boxes[j]), `${boxes[i].id} overlaps ${boxes[j].id}`).toBe(false);
    }
  }
}

describe('radar layout', () => {
  it('places every demo item without overlaps', () => {
    expectNoOverlap(analyze(demoBundle(), 'demo').items);
  });

  it('puts affected items on rings inside the others, and never puts unaffected inside maybe', () => {
    const items = fake(['maybe', 'affected', 'unaffected', 'maybe', 'affected']);
    const { placed } = radarLayout(items);
    const ring = (id: string) => placed.find((p) => p.nodeId === id)!.ring;
    expect(ring('X-1')).toBeLessThan(ring('X-0'));
    expect(ring('X-4')).toBeLessThan(ring('X-2'));
    expect(ring('X-0')).toBeLessThanOrEqual(ring('X-2'));
  });

  it('fits the demo story in the panel without shrinking text below 80%', () => {
    const { rings } = radarLayout(analyze(demoBundle(), 'demo').items);
    const outer = rings[rings.length - 1];
    const scale = Math.min(730 / (outer.rx * 2 + ITEM_W), 470 / (outer.ry * 2 + ITEM_H));
    expect(scale).toBeGreaterThanOrEqual(0.8);
  });

  it.each([
    ['25 maybe', Array<Verdict>(25).fill('maybe')],
    [
      '12 affected, 10 maybe, 3 unaffected',
      [...Array<Verdict>(12).fill('affected'), ...Array<Verdict>(10).fill('maybe'), ...Array<Verdict>(3).fill('unaffected')],
    ],
    ['1 of each', ['affected', 'maybe', 'unaffected'] as Verdict[]],
    ['2 affected', ['affected', 'affected'] as Verdict[]],
  ])('never overlaps with %s', (_, verdicts) => {
    expectNoOverlap(fake(verdicts));
  });
});
