import { compileTerm, findTerm } from "../match/terms.js";
import type { AllowEntry, CaseMode } from "../rules/schema.js";
import { mapped, normalize } from "../text/normalize.js";
import type { Span } from "../text/types.js";
import { byStart } from "./context.js";
import type { Allowed, Checked, RuleOptions } from "./types.js";

// Exceptions (DESIGN.md 3): occurrence masking (3.2) and counting (3.3).

/** Every match of the terms, in order of start, the longer first when two start together. */
export function occurrences(terms: string[], mode: CaseMode, text: string): Span[] {
  const out: Span[] = [];
  for (const term of terms) for (const s of findTerm(compileTerm(term, mode), text)) out.push(s);
  return byStart(out);
}

const canonCache = new Map<string, string>();

/** The one character the matcher cannot tell from `c` when it ignores case: the least of
 *  the characters that simple case mapping reaches from `c` and that a case-insensitive
 *  pattern of `c` does match. Mappings that give more than one character (U+0130 to `i` and
 *  a dot) are no simple mappings: the matcher does not take them either (DESIGN.md 3.2). */
function canon(c: string): string {
  const hit = canonCache.get(c);
  if (hit !== undefined) return hit;
  const single = (x: string): string => (Array.from(x).length === 1 ? x : c);
  const lo = single(c.toLowerCase());
  const up = single(c.toUpperCase());
  const cands = [c, lo, up, single(up.toLowerCase()), single(lo.toUpperCase())];
  const same = new RegExp(`^${c.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")}$`, "iu");
  let best = c;
  for (const x of cands) if (x < best && same.test(x)) best = x;
  canonCache.set(c, best);
  return best;
}

/** A term as `against` compares it: normalised, whitespace collapsed, and in a
 *  case-insensitive rule each character reduced to the one the matcher cannot tell from it.
 *  Two terms have the same key when the matching of DESIGN.md 4.4 and 4.5 cannot tell them
 *  apart (DESIGN.md 3.2, rule 3). */
export function termKey(term: string, mode: CaseMode): string {
  const n = normalize(mapped(term)).text.replace(/\s+/gu, " ");
  return mode === "sensitive" ? n : Array.from(n, canon).join("");
}

interface Entry {
  id: string;
  starts: number[];
  /** maxEnd[i] is the largest end among matches 0..i. */
  maxEnd: number[];
  /** The near terms the mask applies to; null for all of them. */
  against: Set<number> | null;
}

export class AllowSet {
  private readonly entries: Entry[] = [];

  /** `nearKeys` are the rule's `near` terms as `termKey` writes them, in order. */
  constructor(
    allow: readonly AllowEntry[],
    mode: CaseMode,
    text: string,
    nearKeys: readonly string[],
  ) {
    for (const e of allow) {
      const ms = occurrences(e.terms, mode, text);
      const starts: number[] = [];
      const maxEnd: number[] = [];
      let m = -1;
      for (const s of ms) {
        starts.push(s.start);
        m = Math.max(m, s.end);
        maxEnd.push(m);
      }
      let against: Set<number> | null = null;
      if (e.against !== undefined) {
        against = new Set<number>();
        for (const a of e.against) {
          const k = termKey(a, mode);
          nearKeys.forEach((nk, j) => {
            if (nk === k) (against as Set<number>).add(j);
          });
        }
      }
      this.entries.push({ id: e.id, starts, maxEnd, against });
    }
  }

  get size(): number {
    return this.entries.length;
  }

  private covers(e: Entry, s: Span): boolean {
    let lo = 0;
    let hi = e.starts.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((e.starts[mid] as number) <= s.start) lo = mid + 1;
      else hi = mid;
    }
    return lo > 0 && (e.maxEnd[lo - 1] as number) >= s.end;
  }

  /** The id of the first entry whose match covers the span entirely, or undefined. */
  first(s: Span): string | undefined {
    for (const e of this.entries) if (this.covers(e, s)) return e.id;
    return undefined;
  }

  /** Does any entry cover the span? */
  any(s: Span): boolean {
    return this.first(s) !== undefined;
  }

  /** The id of the first entry that covers the span and applies to near term `j` (-1: every
   *  entry that covers it applies). */
  firstFor(s: Span, j: number): string | undefined {
    for (const e of this.entries) {
      if (this.covers(e, s) && (j < 0 || e.against === null || e.against.has(j))) return e.id;
    }
    return undefined;
  }

  /** Is the occurrence absent when paired with near term `j` (-1: no near term)? For an
   *  occurrence of a `near` term, `j` is its own term: an entry masks it only when its
   *  `against` lists that term (DESIGN.md 3.2, rule 3). */
  maskedFor(s: Span, j: number): boolean {
    return this.firstFor(s, j) !== undefined;
  }
}

/** The masked occurrences as a report counts them (DESIGN.md 3.3): every occurrence of the
 *  rule's own terms (`own`: anchors or nouns) that an allow match covers, and every occurrence of
 *  a near term that an entry masks for that term (`near[j]`), once, for the first entry that does.
 *  Occurrences that overlap are counted each, and two with the same span once. Left out are
 *  those that still gave a finding and those on a line the filter leaves out. */
export function countMasked(
  rule: string,
  allow: AllowSet,
  own: Span[],
  near: Span[][],
  reported: Span[],
  t: Checked,
  opts: RuleOptions,
): Allowed[] {
  if (allow.size === 0) return [];
  const used = new Set(reported.map((s) => `${s.start}-${s.end}`));
  const seen = new Set<string>();
  const out: Allowed[] = [];
  const take = (o: Span, by: string | undefined): void => {
    const key = `${o.start}-${o.end}`;
    if (by === undefined || used.has(key) || seen.has(key) || !opts.counts(t.lineOf(o.start))) return;
    seen.add(key);
    out.push({ start: o.start, end: o.end, rule, allow: by });
  };
  for (const o of own) take(o, allow.first(o));
  near.forEach((list, j) => {
    for (const o of list) take(o, allow.firstFor(o, j));
  });
  return out.sort((a, b) => a.start - b.start || b.end - a.end);
}
