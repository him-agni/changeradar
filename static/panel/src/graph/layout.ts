/**
 * Radar layout: the changed issue sits at the centre, and items sit on elliptical rings around it,
 * affected nearest, then maybe, then unaffected. Every edge is a straight spoke from the
 * centre, so edges never cross nodes. A verdict group that does not fit on one ring spills onto the
 * next ring out. The rings are wider than tall so the radar fits the issue panel's shape.
 */
import type { ImpactItem, Verdict } from '../types';

export const ITEM_W = 156;
export const ITEM_H = 46;
export const CENTER_W = 190;
export const CENTER_H = 56;

/** Ring width divided by ring height. */
const ASPECT = 1.7;
/** Height of the innermost ring, clear of the centre node. */
const FIRST_RY = 112;
/** Gap between neighbouring rings. */
const RING_STEP = 92;
/** How far a ring moves out when its nodes would touch an inner ring. */
const GROW = 10;
/** Space kept between any two nodes. */
const MARGIN = 10;

/**
 * Affected items get the inner rings. Maybe and unaffected items share the outer rings (maybe first),
 * so a lone unaffected item does not push out a whole ring and shrink the graph.
 */
const GROUPS: Verdict[][] = [['affected'], ['maybe', 'unaffected']];

export interface Placed {
  nodeId: string;
  /** Centre of the node, with the changed issue at (0, 0). */
  x: number;
  y: number;
  ring: number;
}

export interface Ring {
  verdict: Verdict;
  rx: number;
  ry: number;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function overlaps(a: Box, b: Box): boolean {
  return Math.abs(a.x - b.x) * 2 < a.w + b.w + MARGIN * 2 && Math.abs(a.y - b.y) * 2 < a.h + b.h + MARGIN * 2;
}

/** n item boxes evenly spaced by angle round the ellipse, starting at the top. */
function ring(n: number, rx: number, ry: number, offset: number): Box[] {
  return Array.from({ length: n }, (_, i) => {
    const angle = -Math.PI / 2 + offset + (2 * Math.PI * i) / n;
    return { x: Math.round(rx * Math.cos(angle)), y: Math.round(ry * Math.sin(angle)), w: ITEM_W, h: ITEM_H };
  });
}

function clear(boxes: Box[], others: Box[]): boolean {
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) if (overlaps(boxes[i], boxes[j])) return false;
    for (const o of others) if (overlaps(boxes[i], o)) return false;
  }
  return true;
}

/** Places items in the order given (already ranked), grouped by verdict. */
export function radarLayout(items: ImpactItem[]): { placed: Placed[]; rings: Ring[] } {
  const placed: Placed[] = [];
  const rings: Ring[] = [];
  const taken: Box[] = [{ x: 0, y: 0, w: CENTER_W, h: CENTER_H }];

  for (const group of GROUPS) {
    const remaining = group.flatMap((v) => items.filter((i) => i.verdict === v));
    while (remaining.length > 0) {
      let ry = rings.length === 0 ? FIRST_RY : rings[rings.length - 1].ry + RING_STEP;
      // As many as fit on this ring without touching each other.
      let n = remaining.length;
      while (n > 1 && !clear(ring(n, ry * ASPECT, ry, 0), [])) n--;
      // Alternate rings start half a step round, so neighbours on adjacent rings do not line up.
      const offsets = rings.length % 2 === 1 ? [Math.PI / n, 0] : [0, Math.PI / n];
      const fit = (r: number) => offsets.map((o) => ring(n, r * ASPECT, r, o)).find((b) => clear(b, taken));
      let boxes = fit(ry);
      while (!boxes) boxes = fit((ry += GROW));
      const at = boxes;
      remaining.splice(0, n).forEach((item, i) => {
        placed.push({ nodeId: item.nodeId, x: at[i].x, y: at[i].y, ring: rings.length });
      });
      taken.push(...boxes);
      rings.push({ verdict: group[0], rx: ry * ASPECT, ry });
    }
  }
  return { placed, rings };
}
