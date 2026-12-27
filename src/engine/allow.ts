import { compileTerm, findTerm } from "../match/terms.js";
import type { AllowEntry, CaseMode } from "../rules/schema.js";
import { mapped, normalize } from "../text/normalize.js";
import type { Span } from "../text/types.js";
import { byStart, resolveOverlaps } from "./context.js";
import type { Allowed, Checked, RuleOptions } from "./types.js";

// Exceptions (DESIGN.md 3): occurrence masking (3.2) and counting (3.3).

/** Every match of the terms, in order of start, the longer first when two start together. */
export function occurrences(terms: string[], mode: CaseMode, text: string): Span[] {
  const out: Span[] = [];
  for (const term of terms) for (const s of findTerm(compileTerm(term, mode), text)) out.push(s);
  return byStart(out);
}

/** A term as `against` compares it: normalised, whitespace collapsed, and folded
 *  when the rule is case-insensitive (DESIGN.md 1.7: `against` follows the case setting). */
export function termKey(term: string, mode: CaseMode): string {
  const n = normalize(mapped(term)).text.replace(/\s+/gu, " ");
  return mode === "sensitive" ? n : n.toLowerCase();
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

  /** Does any entry cover the span? Such an occurrence of a near term is absent. */
  any(s: Span): boolean {
    return this.first(s) !== undefined;
  }

  /** Is the occurrence absent when paired with near term `j` (-1: no near term)? */
  maskedFor(s: Span, j: number): boolean {
    for (const e of this.entries) {
      if (!this.covers(e, s)) continue;
      if (j < 0 || e.against === null || e.against.has(j)) return true;
    }
    return false;
  }
}

/** The masked occurrences as a report counts them (DESIGN.md 3.3): every occurrence of the
 *  rule's own terms that an allow match covers, once, for the first entry that covers it.
 *  Left out are those that still gave a finding and those on a line the filter leaves out. */
export function countMasked(
  rule: string,
  allow: AllowSet,
  found: Span[],
  reported: Span[],
  t: Checked,
  opts: RuleOptions,
): Allowed[] {
  if (allow.size === 0) return [];
  const used = new Set(reported.map((s) => `${s.start}-${s.end}`));
  const out: Allowed[] = [];
  for (const o of found) {
    const by = allow.first(o);
    if (by === undefined || used.has(`${o.start}-${o.end}`) || !opts.counts(t.lineOf(o.start))) continue;
    out.push({ start: o.start, end: o.end, rule, allow: by });
  }
  return resolveOverlaps(out);
}
