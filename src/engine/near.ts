import type { Span } from "../text/types.js";
import { distance } from "../text/words.js";
import { firstSolid, segOf } from "./context.js";
import type { Index } from "./context.js";

// Proximity (DESIGN.md 4.7, 4.8): which occurrence of a `near` term is the nearest.

export interface NearHit {
  /** Index of the near term the occurrence belongs to. */
  term: number;
  span: Span;
  distance: number;
}

/** The occurrences of one `near` term, in order of start (the longer first), ready to be
 *  searched by segment. Only an occurrence in the segment of the anchor is a candidate. */
export class NearList {
  /** The offset that says which segment an occurrence is in (DESIGN.md 4.8). Never decreases. */
  private readonly solid: number[] = [];
  /** The largest end among the occurrences of the same segment up to this one. */
  private readonly maxEnd: number[] = [];

  constructor(
    readonly spans: Span[],
    text: string,
    ix: Index,
  ) {
    let prev = -2;
    let m = 0;
    for (const o of spans) {
      const p = firstSolid(text, o);
      const s = segOf(ix, p);
      m = s === prev && s !== -1 ? Math.max(m, o.end) : o.end;
      prev = s;
      this.solid.push(p);
      this.maxEnd.push(m);
    }
  }

  /** The first index whose offset `of` is at least pos, in [from, to). */
  private lower(of: (i: number) => number, pos: number, from: number, to: number): number {
    let lo = from;
    let hi = to;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (of(mid) >= pos) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }

  /** The nearest occurrence in the segment [segStart, segEnd) within `limit` words of `a`,
   *  and its distance. Of those at the least distance: the earlier, then the longer. */
  nearest(a: Span, segStart: number, segEnd: number, ws: Span[], limit: number): { span: Span; distance: number } | undefined {
    const sp = this.spans;
    const lo = this.lower((i) => this.solid[i] as number, segStart, 0, sp.length);
    const hi = this.lower((i) => this.solid[i] as number, segEnd, lo, sp.length);
    if (lo === hi) return undefined;
    // [lo, p) start before the anchor, [p, hi) at or after its start.
    const p = this.lower((i) => (sp[i] as Span).start, a.start, lo, hi);
    let best = Infinity;
    if (p > lo) best = distance(ws, { start: a.start - 1, end: this.maxEnd[p - 1] as number }, a);
    if (p < hi) best = Math.min(best, distance(ws, a, sp[p] as Span));
    if (best > limit) return undefined;
    // Those at that distance end late enough (before the anchor) or start early enough (after it).
    if (p > lo) {
      const wl = this.lower((i) => (ws[i] as Span).end, a.start + 1, 0, ws.length); // first word ending after a.start
      const x = wl - best - 1 >= 0 ? (ws[wl - best - 1] as Span).start + 1 : -Infinity;
      const i = this.lower((k) => this.maxEnd[k] as number, x, lo, p);
      if (i < p) return { span: sp[i] as Span, distance: best };
    }
    // Nothing before the anchor is as near, so the nearest after it is the earliest one.
    return { span: sp[p] as Span, distance: best };
  }
}

/** For each near term that `skip` does not exclude, its nearest occurrence in the segment
 *  of `a` within `limit` words. Returned nearest first (ties: the earlier, then the longer). */
export function nearHits(
  lists: NearList[],
  a: Span,
  ix: Index,
  text: string,
  ws: Span[],
  limit: number,
  skip: (term: number) => boolean,
): NearHit[] {
  const seg = segOf(ix, firstSolid(text, a));
  const out: NearHit[] = [];
  if (seg === -1) return out;
  const s = ix.segStart[seg] as number;
  const e = ix.segEnd[seg] as number;
  for (let j = 0; j < lists.length; j++) {
    if (skip(j)) continue;
    const h = (lists[j] as NearList).nearest(a, s, e, ws, limit);
    if (h !== undefined) out.push({ term: j, span: h.span, distance: h.distance });
  }
  return out.sort((x, y) => (better(x, y) ? -1 : better(y, x) ? 1 : 0));
}

function better(x: NearHit, y: NearHit): boolean {
  if (x.distance !== y.distance) return x.distance < y.distance;
  if (x.span.start !== y.span.start) return x.span.start < y.span.start;
  return x.span.end - x.span.start > y.span.end - y.span.start;
}
