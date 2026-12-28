import { compareDecimal, findNumbers, orMoreAfter } from "../match/numbers.js";
import type { NumberExpr } from "../match/numbers.js";
import type { CeilingRule } from "../rules/schema.js";
import type { Span } from "../text/types.js";
import { AllowSet, countMasked, occurrences, termKey } from "./allow.js";
import { firstSolid, indexOf, quote, segOf } from "./context.js";
import type { Index } from "./context.js";
import { NearList, nearHits } from "./near.js";
import type { Checked, Finding, RuleOptions, RuleResult } from "./types.js";

// ceiling (DESIGN.md 4.10).

const numberCache = new WeakMap<Checked, NumberExpr[]>();

/** The number expressions of each segment, read on its own: a phrase that ran on into
 *  the next segment ("up to", then "12 engineers" as a line of its own) would leave its
 *  noun behind. */
function numbersOf(t: Checked, ix: Index): NumberExpr[] {
  const hit = numberCache.get(t);
  if (hit !== undefined) return hit;
  const out: NumberExpr[] = [];
  ix.segStart.forEach((a, s) => {
    // A segment that starts a line may start with the number of a list marker, which is no count.
    let b = a;
    while (b > 0 && (t.text[b - 1] === " " || t.text[b - 1] === "\t")) b--;
    const lineStart = b === 0 || t.text[b - 1] === "\n";
    for (const n of findNumbers(t.text.slice(a, ix.segEnd[s]), lineStart)) {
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

/** Counts of the parts of hyphenated words, by offset, so that the parts between a number and
 *  its noun are counted in constant time wherever they stand (DESIGN.md 4.10). A part is the text
 *  between two hyphens (or the ends of the span counted); only a part that holds a letter,
 *  a mark or a number counts. */
class Parts {
  /** The first alphanumeric character at or after each offset (the text's length if none). */
  private readonly next: Int32Array;
  /** hyphenFirst[i]: the alphanumeric characters before i whose part starts with them, because
   *  the nearest alphanumeric character or hyphen before each is a hyphen. */
  private readonly hyphenFirst: Int32Array;

  constructor(text: string) {
    const n = text.length;
    this.next = new Int32Array(n + 1);
    this.hyphenFirst = new Int32Array(n + 1);
    const alnum = new Uint8Array(n);
    let lastWasHyphen = true;
    let h = 0;
    for (let i = 0; i < n; ) {
      const cp = text.codePointAt(i) as number;
      const w = cp > 0xffff ? 2 : 1;
      this.hyphenFirst[i] = h;
      if (cp === 45) {
        lastWasHyphen = true;
      } else if (/[\p{L}\p{M}\p{N}]/u.test(String.fromCodePoint(cp))) {
        alnum[i] = 1;
        if (lastWasHyphen) h++;
        lastWasHyphen = false;
      }
      if (w === 2) this.hyphenFirst[i + 1] = this.hyphenFirst[i] as number;
      i += w;
    }
    this.hyphenFirst[n] = h;
    let nx = n;
    this.next[n] = n;
    for (let i = n - 1; i >= 0; i--) {
      if (alnum[i] === 1) nx = i;
      this.next[i] = nx;
    }
  }

  /** The parts of text[a, b) that hold an alphanumeric character. */
  count(a: number, b: number): number {
    if (b <= a) return 0;
    const f = this.next[a] as number;
    if (f >= b) return 0;
    // The first part of the span counts; each later one starts after a hyphen.
    return 1 + ((this.hyphenFirst[b] as number) - (this.hyphenFirst[f + 1] as number));
  }
}

const partsCache = new WeakMap<Checked, Parts>();

/** The words between a number and a noun after it (DESIGN.md 4.7, 4.10). A word that
 *  holds the end of the number or the start of the noun, as `8-data-engineers` does,
 *  is read part by part: the parts between are gap words. A hyphenated word wholly
 *  between them is one word. */
function gapWords(parts: Parts, ws: Span[], a: number, b: number): number {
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
  if (w !== undefined && w.end > a) n += parts.count(a, Math.min(w.end, b));
  // The word that holds the start of the noun, when it is another word.
  const v = holderWord(ws, b);
  if (v !== undefined && v.start < b && (w === undefined || v.start !== w.start || w.end <= a)) {
    n += parts.count(Math.max(v.start, a), b);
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
  let parts = partsCache.get(t);
  if (parts === undefined) {
    parts = new Parts(text);
    partsCache.set(t, parts);
  }
  const maxStr = decimalString(rule.max);
  const nearKeys = (rule.near?.terms ?? []).map((n) => termKey(n, mode));
  const allow = new AllowSet(rule.allow, mode, text, nearKeys);
  const nears = (rule.near?.terms ?? []).map((n) => occurrences([n], mode, text));
  const lists = nears.map((l, j) => new NearList(l.filter((o) => !allow.maskedFor(o, j)), text, ix));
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

  /** The noun that counts for a number (DESIGN.md 4.10): the nouns are tried in the order they
   *  stand, and a noun is taken when some near term of `classes` leaves it unmasked and the
   *  year rule lets it count. */
  const pick = (n: NumberExpr, seg: number, classes: number[]): Span | undefined => {
    for (let i = firstNounFrom(n.end); i < nouns.length; i++) {
      const o = nouns[i] as Span;
      if (segOf(ix, firstSolid(text, o)) !== seg) break;
      if (gapWords(parts as Parts, t.words, n.end, o.start) > rule.gap_words) break;
      // "In 2019, mentored engineers" names a year; "in 2000 homes" and "in 2000-hour tests" count.
      if (n.year === "likely" && !/^(\s*|-)$/u.test(text.slice(n.end, o.start))) continue;
      if (classes.some((j) => !allow.maskedFor(o, j))) return o;
    }
    return undefined;
  };

  const findings: Finding[] = [];
  const reported: Span[] = [];
  for (const n of numbersOf(t, ix)) {
    if (n.year === "certain" || !opts.counts(t.lineOf(n.start))) continue;
    const seg = segOf(ix, n.start);
    let classes: number[] = [-1];
    if (rule.near !== undefined) {
      classes = nearHits(lists, n, ix, text, t.words, rule.near.words, () => false).map((h) => h.term);
    }
    const noun = pick(n, seg, classes);
    if (noun === undefined) continue;
    // `12 hours or more` reads as `12+ hours`, straight after the noun or unit (DESIGN.md 4.10).
    const tail = n.open ? undefined : orMoreAfter(text, noun.end);
    const f = decide(rule, n, noun, tail !== undefined && tail <= (ix.segEnd[seg] as number) ? tail : undefined, text, maxStr);
    if (f === undefined) continue;
    findings.push(f);
    reported.push(noun);
  }
  // Each finding is about its own number, so none is dropped as a duplicate (DESIGN.md 4.12).
  findings.sort((a, b) => a.start - b.start);
  return { findings, allowed: countMasked(rule.id, allow, nouns, nears, reported, t, opts) };
}

function decide(
  rule: CeilingRule,
  n: NumberExpr,
  noun: Span,
  tail: number | undefined,
  text: string,
  maxStr: string,
): Finding | undefined {
  const end = tail ?? noun.end;
  const open = n.open || tail !== undefined;
  const phrase = quote(text.slice(n.start, end));
  const cmp = compareDecimal(n.value, maxStr);
  let severity = rule.severity;
  let reason: string;
  if (open && cmp >= 0) {
    reason = `${rule.id} ${n.value}+ exceeds ceiling ${maxStr} in "${phrase}"`;
  } else if (cmp > 0) {
    reason = `${rule.id} ${n.value} exceeds ceiling ${maxStr} in "${phrase}"`;
  } else if (cmp === 0 && !n.range && rule.bare_upper_bound === "advisory") {
    severity = "advisory";
    reason = `${rule.id} upper bound ${maxStr} stated without a range in "${phrase}"`;
  } else {
    return undefined;
  }
  return { start: n.start, end, rule: rule.id, severity, reason };
}
