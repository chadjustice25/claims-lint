import { compareDecimal, findNumbers } from "../match/numbers.js";
import type { NumberExpr } from "../match/numbers.js";
import type { CeilingRule } from "../rules/schema.js";
import type { Span } from "../text/types.js";
import { AllowSet, occurrences, termKey } from "./allow.js";
import { firstSolid, indexOf, quote, resolveOverlaps, segOf } from "./context.js";
import type { Index } from "./context.js";
import { nearHits } from "./near.js";
import type { Allowed, Checked, Finding, RuleOptions, RuleResult } from "./types.js";

// ceiling (DESIGN.md 4.10).

const numberCache = new WeakMap<Checked, NumberExpr[]>();

/** The number expressions of each segment, read on its own: a phrase that ran on into
 *  the next segment ("up to" ending a heading) would leave its noun behind. */
function numbersOf(t: Checked, ix: Index): NumberExpr[] {
  const hit = numberCache.get(t);
  if (hit !== undefined) return hit;
  const out: NumberExpr[] = [];
  ix.segStart.forEach((a, s) => {
    for (const n of findNumbers(t.text.slice(a, ix.segEnd[s]))) {
      out.push({ ...n, start: n.start + a, end: n.end + a });
    }
  });
  numberCache.set(t, out);
  return out;
}

/** A number as a plain decimal string, never in exponent form. */
export function decimalString(n: number): string {
  const s = String(n);
  const e = s.indexOf("e");
  if (e < 0) return s;
  const mant = s.slice(0, e);
  const exp = parseInt(s.slice(e + 1), 10);
  const dot = mant.indexOf(".");
  const digits = mant.replace(".", "");
  const point = (dot < 0 ? mant.length : dot) + exp;
  if (point >= digits.length) return digits + "0".repeat(point - digits.length);
  if (point <= 0) return "0." + "0".repeat(-point) + digits;
  return digits.slice(0, point) + "." + digits.slice(point);
}

function partCount(s: string): number {
  let n = 0;
  for (const p of s.split("-")) if (/[\p{L}\p{M}\p{N}]/u.test(p)) n++;
  return n;
}

/** The words between a number and a noun after it (DESIGN.md 4.7, 4.10). A word that
 *  holds the end of the number or the start of the noun, as `8-data-engineers` does,
 *  is read part by part: the parts between are gap words. */
function gapWords(text: string, ws: Span[], a: number, b: number): number {
  if (b < a) return 0;
  let l = 0;
  let h = ws.length;
  while (l < h) {
    const mid = (l + h) >> 1;
    if ((ws[mid] as Span).start >= a) h = mid;
    else l = mid + 1;
  }
  const lo = l;
  h = ws.length;
  while (l < h) {
    const mid = (l + h) >> 1;
    if ((ws[mid] as Span).end > b) h = mid;
    else l = mid + 1;
  }
  let n = Math.max(0, l - lo);
  // The word that continues past the end of the number.
  const w = holderWord(ws, a - 1);
  if (w !== undefined && w.end > a) n += partCount(text.slice(a, Math.min(w.end, b)));
  // The word that holds the start of the noun, when it is another word.
  const v = holderWord(ws, b);
  if (v !== undefined && v.start < b && (w === undefined || v.start !== w.start || w.end <= a)) {
    n += partCount(text.slice(Math.max(v.start, a), b));
  }
  return n;
}

/** The word that holds the character at pos, if any. */
function holderWord(ws: Span[], pos: number): Span | undefined {
  let lo = 0;
  let hi = ws.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((ws[mid] as Span).start <= pos) lo = mid + 1;
    else hi = mid;
  }
  const w = ws[lo - 1];
  return w !== undefined && pos < w.end ? w : undefined;
}

export function runCeiling(rule: CeilingRule, t: Checked, opts: RuleOptions): RuleResult {
  const mode = rule.case ?? opts.case;
  const text = t.text;
  const ix: Index = indexOf(t);
  const maxStr = decimalString(rule.max);
  const nearKeys = (rule.near?.terms ?? []).map((n) => termKey(n, mode));
  const allow = new AllowSet(rule.allow, mode, text, nearKeys);
  const lists: Span[][] = (rule.near?.terms ?? []).map((n) =>
    occurrences([n], mode, text).filter((o) => !allow.any(o)),
  );
  const nouns = occurrences(rule.nouns, mode, text);

  const firstNounFrom = (pos: number): number => {
    let lo = 0;
    let hi = nouns.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((nouns[mid] as Span).start >= pos) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };

  /** The noun that counts for a number, given the near term it is paired with
   *  (-1: none), and the masked nouns passed over on the way. */
  const pick = (n: NumberExpr, seg: number, j: number): { noun?: Span; skipped: Span[] } => {
    const skipped: Span[] = [];
    for (let i = firstNounFrom(n.end); i < nouns.length; i++) {
      const o = nouns[i] as Span;
      if (segOf(ix, firstSolid(text, o)) !== seg) break;
      if (gapWords(text, t.words, n.end, o.start) > rule.gap_words) break;
      if (allow.maskedFor(o, j)) {
        skipped.push(o);
        continue;
      }
      return { noun: o, skipped };
    }
    return { skipped };
  };

  const findings: Finding[] = [];
  const allowedAt = new Map<number, Allowed>();
  for (const n of numbersOf(t, ix)) {
    if (!opts.counts(t.lineOf(n.start))) continue;
    const seg = segOf(ix, n.start);
    let classes: number[] = [-1];
    if (rule.near !== undefined) {
      classes = nearHits(lists, n, ix, text, t.words, rule.near.words, () => false).map((h) => h.term);
    }
    let noun: Span | undefined;
    let passed: Span[] = [];
    for (const j of classes) {
      const p = pick(n, seg, j);
      if (p.noun !== undefined) {
        noun = p.noun;
        passed = p.skipped;
        break;
      }
      if (passed.length === 0) passed = p.skipped;
    }
    const f = noun === undefined ? undefined : decide(rule, n, noun, text, maxStr);
    if (f !== undefined) {
      findings.push(f);
      continue;
    }
    for (const o of passed) {
      const by = allow.first(o);
      if (by !== undefined && !allowedAt.has(o.start)) {
        allowedAt.set(o.start, { start: o.start, end: o.end, rule: rule.id, allow: by });
      }
    }
  }
  // Each finding is about its own number, so none is dropped as a duplicate (DESIGN.md 4.12).
  findings.sort((a, b) => a.start - b.start);
  return { findings, allowed: resolveOverlaps([...allowedAt.values()]) };
}

function decide(
  rule: CeilingRule,
  n: NumberExpr,
  noun: Span,
  text: string,
  maxStr: string,
): Finding | undefined {
  const phrase = quote(text.slice(n.start, noun.end));
  const cmp = compareDecimal(n.value, maxStr);
  let severity = rule.severity;
  let reason: string;
  if (n.open && cmp >= 0) {
    reason = `${rule.id} ${n.value}+ exceeds ceiling ${maxStr} in "${phrase}"`;
  } else if (cmp > 0) {
    reason = `${rule.id} ${n.value} exceeds ceiling ${maxStr} in "${phrase}"`;
  } else if (cmp === 0 && !n.range && rule.bare_upper_bound === "advisory") {
    severity = "advisory";
    reason = `${rule.id} upper bound ${maxStr} stated without a range in "${phrase}"`;
  } else {
    return undefined;
  }
  return { start: n.start, end: noun.end, rule: rule.id, severity, reason };
}
