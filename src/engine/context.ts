import type { Span } from "../text/types.js";
import type { Checked } from "./types.js";

// Shared helpers of the rule types: segment and line lookup, quoting, overlap.

export interface Index {
  segStart: number[];
  segEnd: number[];
  paraStart: number[];
  paraEnd: number[];
  /** Runs of text offsets that share one source line: run r is [runStart[r], runStart[r+1]). */
  runStart: number[];
}

const cache = new WeakMap<Checked, Index>();

export function indexOf(t: Checked): Index {
  const hit = cache.get(t);
  if (hit !== undefined) return hit;
  const ix: Index = { segStart: [], segEnd: [], paraStart: [], paraEnd: [], runStart: [] };
  for (const p of t.paragraphs) {
    ix.paraStart.push(p.start);
    ix.paraEnd.push(p.end);
    for (const s of p.segments) {
      ix.segStart.push(s.start);
      ix.segEnd.push(s.end);
    }
  }
  let prev = -1;
  for (let i = 0; i < t.text.length; i++) {
    const l = t.lineOf(i);
    if (l !== prev) {
      ix.runStart.push(i);
      prev = l;
    }
  }
  cache.set(t, ix);
  return ix;
}

/** The index of the range that holds pos, or -1. Ranges are sorted and disjoint. */
function holder(starts: number[], ends: number[], pos: number): number {
  let lo = 0;
  let hi = starts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((starts[mid] as number) <= pos) lo = mid + 1;
    else hi = mid;
  }
  const i = lo - 1;
  return i >= 0 && pos < (ends[i] as number) ? i : -1;
}

export function segOf(ix: Index, pos: number): number {
  return holder(ix.segStart, ix.segEnd, pos);
}

export function paraOf(ix: Index, pos: number): number {
  return holder(ix.paraStart, ix.paraEnd, pos);
}

/** The range of text offsets that share the source line of pos. */
export function lineRange(ix: Index, size: number, pos: number): [number, number, number] {
  let lo = 0;
  let hi = ix.runStart.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((ix.runStart[mid] as number) <= pos) lo = mid + 1;
    else hi = mid;
  }
  const r = Math.max(0, lo - 1);
  const a = ix.runStart[r] ?? 0;
  const b = r + 1 < ix.runStart.length ? (ix.runStart[r + 1] as number) : size;
  return [r, a, b];
}

function isSpace(c: string): boolean {
  return /\s/u.test(c);
}

/** The offset of the first character of the span that is not whitespace: the one
 *  that says which segment an occurrence is in (DESIGN.md 4.8). */
export function firstSolid(text: string, s: Span): number {
  for (let i = s.start; i < s.end; i++) if (!isSpace(text[i] as string)) return i;
  return s.start;
}

/** Text as a reason quotes it: whitespace collapsed to single spaces, and above
 *  60 characters cut to the first 57 and `...` (DESIGN.md 4.8). Only as much of the text
 *  is read as the quote needs, so quoting a long phrase takes constant time. */
export function quote(s: string): string {
  const out: string[] = [];
  let run = false;
  for (const ch of s) {
    if (isSpace(ch)) {
      if (run) continue;
      run = true;
      out.push(" ");
    } else {
      run = false;
      out.push(ch);
    }
    if (out.length > 60) return out.slice(0, 57).join("") + "...";
  }
  return out.join("");
}

/** DESIGN.md 4.12: the longest span is kept first, then the next longest that
 *  overlaps nothing kept; of two equally long, the earlier. The result is in
 *  order of start. */
export function resolveOverlaps<T extends Span>(items: T[]): T[] {
  if (items.length < 2) return items.slice();
  const order = items.slice().sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
  const kept: T[] = []; // sorted by start, disjoint
  for (const it of order) {
    let lo = 0;
    let hi = kept.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((kept[mid] as T).start >= it.start) hi = mid;
      else lo = mid + 1;
    }
    const before = lo > 0 ? (kept[lo - 1] as T) : undefined;
    const after = lo < kept.length ? (kept[lo] as T) : undefined;
    if (before !== undefined && before.end > it.start) continue;
    if (after !== undefined && after.start < it.end) continue;
    kept.splice(lo, 0, it);
  }
  return kept;
}

/** Sort spans by start, the longer first when two start together. */
export function byStart<T extends Span>(items: T[]): T[] {
  return items.sort((a, b) => a.start - b.start || b.end - a.end);
}
