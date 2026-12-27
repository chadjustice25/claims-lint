import type { Span } from "../text/types.js";
import { distance } from "../text/words.js";
import { firstSolid, segOf } from "./context.js";
import type { Index } from "./context.js";

// Proximity (DESIGN.md 4.7): which occurrence of a `near` term is the nearest.

export interface NearHit {
  /** Index of the near term the occurrence belongs to. */
  term: number;
  span: Span;
  distance: number;
}

function firstWithEndAfter(list: Span[], pos: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((list[mid] as Span).end > pos) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

function firstStartingAt(list: Span[], pos: number, from: number): number {
  let lo = from;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((list[mid] as Span).start >= pos) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** For each near term that `skip` does not exclude, its nearest occurrences on each side
 *  of `a` in the same segment within `limit` words, and the one that overlaps it.
 *  Returned nearest first (ties: the earlier, then the longer). A term's farther
 *  occurrences can never be better than these, so they are not looked at. */
export function nearHits(
  lists: Span[][],
  a: Span,
  ix: Index,
  text: string,
  ws: Span[],
  limit: number,
  skip: (term: number) => boolean,
): NearHit[] {
  const seg = segOf(ix, firstSolid(text, a));
  const out: NearHit[] = [];
  for (let j = 0; j < lists.length; j++) {
    if (skip(j)) continue;
    const list = lists[j] as Span[];
    const m = firstWithEndAfter(list, a.start);
    const r = firstStartingAt(list, a.end, m);
    const cand = new Set<number>([m - 1, m, r]);
    let best: NearHit | undefined;
    for (const c of cand) {
      const o = list[c];
      if (o === undefined) continue;
      if (seg === -1 || segOf(ix, firstSolid(text, o)) !== seg) continue;
      const d = distance(ws, a, o);
      if (d > limit) continue;
      const h: NearHit = { term: j, span: o, distance: d };
      if (best === undefined || better(h, best)) best = h;
    }
    if (best !== undefined) out.push(best);
  }
  return out.sort((x, y) => (better(x, y) ? -1 : better(y, x) ? 1 : 0));
}

function better(x: NearHit, y: NearHit): boolean {
  if (x.distance !== y.distance) return x.distance < y.distance;
  if (x.span.start !== y.span.start) return x.span.start < y.span.start;
  return x.span.end - x.span.start > y.span.end - y.span.start;
}
