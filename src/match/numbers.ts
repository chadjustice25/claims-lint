import { MONTH } from "../text/months.js";
import type { Span } from "../text/types.js";

// Number expressions (DESIGN.md 4.10). Pure: no file access, no output.
// Values are decimal strings and stay strings: they are compared and stepped
// digit by digit, never as binary floating point.

export interface NumberExpr extends Span {
  /** Exact decimal, no thousands separators: "12", "1200.5", "100.0". */
  value: string;
  range: boolean;
  open: boolean;
  /** Set when the number is a year or a date, which is not a count. `likely` is one that
   *  could be a count too ("in 2000 homes", "1900 to 2000 customers"): it is one when the
   *  noun comes straight after it. */
  year?: "certain" | "likely";
}

// ---- decimal strings ------------------------------------------------------

function parts(s: string): [string, string] {
  const dot = s.indexOf(".");
  const whole = dot < 0 ? s : s.slice(0, dot);
  const frac = dot < 0 ? "" : s.slice(dot + 1);
  let a = 0;
  while (a < whole.length && whole[a] === "0") a++;
  let b = frac.length;
  while (b > 0 && frac[b - 1] === "0") b--;
  return [whole.slice(a), frac.slice(0, b)];
}

/** Compare two non-negative decimals exactly: `0.3` equals `0.30`. */
export function compareDecimal(a: string, b: string): -1 | 0 | 1 {
  const [ai, af] = parts(a);
  const [bi, bf] = parts(b);
  if (ai.length !== bi.length) return ai.length < bi.length ? -1 : 1;
  if (ai !== bi) return ai < bi ? -1 : 1;
  if (af === bf) return 0;
  const n = Math.max(af.length, bf.length);
  const x = af.padEnd(n, "0");
  const y = bf.padEnd(n, "0");
  return x === y ? 0 : x < y ? -1 : 1;
}

/** One unit in the last written place: 5 is 6, 99.9 is 100.0, 0.30 is 0.31. */
function step(v: string): string {
  const d = v.split("");
  for (let i = d.length - 1; i >= 0; i--) {
    const c = d[i] as string;
    if (c === ".") continue;
    if (c === "9") {
      d[i] = "0";
    } else {
      d[i] = String.fromCharCode(c.charCodeAt(0) + 1);
      return d.join("");
    }
  }
  return "1" + d.join("");
}

function stripZeros(s: string): string {
  let a = 0;
  while (a < s.length - 1 && s[a] === "0") a++;
  return s.slice(a);
}

/** A whole number (digits only) times a small whole number. */
function mulSmall(v: string, k: number): string {
  const out: string[] = [];
  let carry = 0;
  for (let i = v.length - 1; i >= 0; i--) {
    const p = (v.charCodeAt(i) - 48) * k + carry;
    out.push(String.fromCharCode(48 + (p % 10)));
    carry = Math.floor(p / 10);
  }
  while (carry > 0) {
    out.push(String.fromCharCode(48 + (carry % 10)));
    carry = Math.floor(carry / 10);
  }
  return stripZeros(out.reverse().join(""));
}

/** Two whole numbers (digits only) added. */
function addWhole(a: string, b: string): string {
  const out: string[] = [];
  let carry = 0;
  let i = a.length - 1;
  let j = b.length - 1;
  while (i >= 0 || j >= 0 || carry > 0) {
    const s = (i >= 0 ? a.charCodeAt(i) - 48 : 0) + (j >= 0 ? b.charCodeAt(j) - 48 : 0) + carry;
    out.push(String.fromCharCode(48 + (s % 10)));
    carry = s >= 10 ? 1 : 0;
    i--;
    j--;
  }
  return stripZeros(out.reverse().join(""));
}

// ---- tokens ---------------------------------------------------------------

type Kind = "num" | "word" | "junk";

interface Tok {
  s: number;
  e: number;
  kind: Kind;
  /** The lower-case word (words only, and only when short). */
  w: string;
  /** The value without thousands separators (numbers only). */
  v: string;
  /** No decimal point (numbers only). */
  whole: boolean;
}

const RUN = /[\p{L}\p{M}\p{N}]+/gu;
const ALNUM = /[\p{L}\p{M}\p{N}]/uy;
const FRACTION_SLASH = "\u2044";
const MONTH_WORD = new RegExp(`^${MONTH}$`, "i");
/** The words that make a number open-ended after `or`: `12 or more`, `12 or longer` (DESIGN.md 4.10). */
const OR_MORE = new Set(["more", "longer", "greater", "higher"]);
const ALNUM_CHAR = /^[\p{L}\p{M}\p{N}]$/u;
const NUMBER_WORD = new Set(["hundred", "dozen", "dozens", "half"]);
const OR_MORE_AFTER = /(?:[^\S\n]+|[^\S\n]*\n[^\S\n]*)or(?:[^\S\n]+|[^\S\n]*\n[^\S\n]*)(?:more|longer|greater|higher)(?![\p{L}\p{Nd}])/iuy;

/** Where `or more` (or `or longer`, `or greater`, `or higher`) ends when it stands straight after
 *  `pos`, one run of whitespace between; undefined when it does not. The noun or unit of a count
 *  is followed by it: `12 hours or more` (DESIGN.md 4.10, "Open-ended after the noun"). */
export function orMoreAfter(text: string, pos: number): number | undefined {
  OR_MORE_AFTER.lastIndex = pos;
  const m = OR_MORE_AFTER.exec(text);
  return m === null ? undefined : pos + m[0].length;
}

function isDigit(c: string | undefined): boolean {
  return c !== undefined && c >= "0" && c <= "9";
}

function allDigits(s: string): boolean {
  for (let i = 0; i < s.length; i++) if (!isDigit(s[i])) return false;
  return s.length > 0;
}

function tokenize(text: string): Tok[] {
  const toks: Tok[] = [];
  const alnumAt = (k: number): boolean => {
    ALNUM.lastIndex = k;
    return k < text.length && ALNUM.test(text);
  };
  const runAt = (k: number): string => {
    // The alphanumeric run that starts at k.
    let e = k;
    while (e < text.length && alnumAt(e)) e += (text.codePointAt(e) as number) > 0xffff ? 2 : 1;
    return text.slice(k, e);
  };
  RUN.lastIndex = 0;
  for (let m = RUN.exec(text); m !== null; m = RUN.exec(text)) {
    const i = m.index;
    const r = m[0];
    if (!allDigits(r)) {
      toks.push({ s: i, e: i + r.length, kind: r.length <= 12 ? "word" : "junk", w: r.length <= 12 ? r.toLowerCase() : "", v: "", whole: false });
      continue;
    }
    let end = i + r.length;
    let v = r;
    // A fraction (1⁄2), or the tail of a dotted chain whose head is not a number (v1.2.3).
    let bad = text[i - 1] === FRACTION_SLASH || (text[i - 1] === "." && isDigit(text[i - 2]));
    if (r.length <= 3) {
      // Commas that group thousands: exactly three digits, then no letter or digit.
      while (
        text[end] === "," &&
        isDigit(text[end + 1]) &&
        isDigit(text[end + 2]) &&
        isDigit(text[end + 3]) &&
        !alnumAt(end + 4)
      ) {
        v += text.slice(end + 1, end + 4);
        end += 4;
      }
    }
    let whole = true;
    if (text[end] === "." && isDigit(text[end + 1])) {
      const f = runAt(end + 1);
      if (allDigits(f)) {
        v += "." + f;
        end += 1 + f.length;
        whole = false;
        // A second decimal point: a chain like 3.2.1 is not a number.
        if (text[end] === "." && isDigit(text[end + 1])) {
          while (text[end] === "." && isDigit(text[end + 1])) end += 1 + runAt(end + 1).length;
          bad = true;
        }
      } else {
        // Digits that touch a letter (13.5V): the whole of it is no number, not even the 13.
        end += 1 + f.length;
        bad = true;
      }
    }
    if (text[end] === FRACTION_SLASH) bad = true;
    RUN.lastIndex = end;
    toks.push(
      bad
        ? { s: i, e: end, kind: "junk", w: "", v: "", whole: false }
        : { s: i, e: end, kind: "num", w: "", v, whole },
    );
  }
  return toks;
}

// ---- forms ----------------------------------------------------------------

const UNITS = new Map<string, number>(
  [
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
    "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
  ].map((w, i) => [w, i]),
);
const TENS = new Map<string, number>(
  ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"].map((w, i) => [w, 20 + 10 * i]),
);

interface Atom {
  /** Tokens used. */
  n: number;
  v: string;
  whole: boolean;
}

interface Expr {
  /** Tokens used, counted from the first. */
  n: number;
  /** End offset in the text: a `+` is not a token. */
  end: number;
  v: string;
  range: boolean;
  open: boolean;
  /** A bare number: no range, no open-ended suffix. */
  plain: boolean;
}

/** The number tokens that are years or parts of dates (DESIGN.md 4.10, "Years"). */
function findYears(
  text: string,
  toks: Tok[],
  ws: (from: number, to: number) => boolean,
): Map<number, "certain" | "likely"> {
  const out = new Map<number, "certain" | "likely">();
  const word = (k: number): string => (toks[k]?.kind === "word" ? (toks[k] as Tok).w : "");
  const spaced = (k: number): boolean => toks[k + 1] !== undefined && ws((toks[k] as Tok).e, (toks[k + 1] as Tok).s);
  /** One run of whitespace, or one hyphen, between token k and the next: `2019 to 2023`, `2019-to-2023`. */
  const apartOne = (k: number): boolean => spaced(k) || text.slice((toks[k] as Tok).e, (toks[k + 1] as Tok).s) === "-";
  const size = (k: number): number => (toks[k] as Tok).e - (toks[k] as Tok).s;
  const isYear = (k: number): boolean => {
    const t = toks[k];
    return t?.kind === "num" && t.whole && size(k) === 4 && (t.v.startsWith("19") || t.v.startsWith("20"));
  };
  /** The value of a whole number of one or two digits, else -1. */
  const small = (k: number): number => {
    const t = toks[k];
    if (t?.kind !== "num" || !t.whole || size(k) > 2) return -1;
    return t.v.length === 1 ? t.v.charCodeAt(0) - 48 : (t.v.charCodeAt(0) - 48) * 10 + t.v.charCodeAt(1) - 48;
  };
  /** Is token k followed straight by the separator `c` and the number token after it? */
  const joined = (k: number, c: string): boolean => {
    const t = toks[k];
    const n = toks[k + 1];
    return t?.kind === "num" && n?.kind === "num" && n.s === t.e + 1 && text[t.e] === c;
  };
  /** The year that 4-digit year y1 and two digits y2 stand for: 2019-20 is 2020, 1999-00 is 2000.
   *  It must fall after y1 and in 2099 at the latest. */
  const shortYear = (y1: number, y2: number): boolean => {
    const a = (toks[y1] as Tok).v;
    const b = (toks[y2] as Tok).v;
    if (b.length !== 2) return false;
    const base = (a.charCodeAt(2) - 48) * 10 + a.charCodeAt(3) - 48; // the last two digits of y1
    const century = (a.charCodeAt(0) - 48) * 1000 + (a.charCodeAt(1) - 48) * 100;
    let e = century + (b.charCodeAt(0) - 48) * 10 + b.charCodeAt(1) - 48;
    if (e <= century + base) e += 100;
    return e <= 2099;
  };
  const capital = (k: number): boolean => /\p{Lu}/u.test(text[(toks[k] as Tok).s] as string);
  const month = (k: number): boolean => MONTH_WORD.test(word(k));
  /** Is the month token k followed by a full stop that belongs to it (`Sept. 2019`)? */
  const monthEnd = (k: number): number => ((toks[k] as Tok).e < text.length && text[(toks[k] as Tok).e] === "." ? (toks[k] as Tok).e + 1 : (toks[k] as Tok).e);
  const monthThen = (k: number, n: number): boolean => toks[n] !== undefined && ws(monthEnd(k), (toks[n] as Tok).s);

  interface Found {
    /** The last token of the date. */
    last: number;
    /** `year`: a bare year; `date`: more than that, no count at all; `day`: only the day of a
     *  month name, which counts when its noun comes straight after (`In May 12 engineers`). */
    kind: "year" | "date" | "day";
    /** The token of a `day`. */
    day?: number;
  }
  /** The date that starts at token k (`2019`, `May 2019`, `05/2019`, `2020/12/31`, `March 15, 2019`). */
  const dateAt = (k: number): Found | undefined => {
    if (isYear(k)) {
      for (const c of ["/", "-"]) {
        // Year, month and day, or year and month: 2020/12/31, 2024-03-15, 2024-03.
        const m = small(k + 1);
        if (!joined(k, c) || m < 1 || m > 12) continue;
        const d = small(k + 2);
        if (joined(k + 1, c) && d >= 1 && d <= 31) return { last: k + 2, kind: "date" };
        // 1990-12 may be a short year too: the reading that can still count wins.
        if (!shortYear(k, k + 1)) return { last: k + 1, kind: "date" };
      }
      return { last: k, kind: "year" };
    }
    if (month(k)) {
      // Month day, year: March 15, 2019. Month year: May 2019.
      const d = small(k + 1);
      if (monthThen(k, k + 1)) {
        if (isYear(k + 1)) return { last: k + 1, kind: "date" };
        if (d >= 1 && d <= 31) {
          const e = (toks[k + 1] as Tok).e;
          // A comma may follow the day, with or without a space after it.
          const y = (toks[k + 2] as Tok | undefined)?.s ?? -1;
          if (isYear(k + 2) && (text[e] === "," ? y === e + 1 || ws(e + 1, y) : ws(e, y))) return { last: k + 2, kind: "date" };
          if (capital(k)) return { last: k + 1, kind: "day", day: k + 1 };
        }
      }
      return undefined;
    }
    const n = small(k);
    // Day month year, day month: 15 March 2019, 15 March.
    if (n >= 1 && n <= 31 && month(k + 1) && ws((toks[k] as Tok).e, (toks[k + 1] as Tok).s)) {
      if (isYear(k + 2) && monthThen(k + 1, k + 2)) return { last: k + 2, kind: "date" };
      if (capital(k + 1)) return { last: k + 1, kind: "date" };
    }
    // With slashes or hyphens, the year last: 05/2019, 12/05/2019, 15-03-2024.
    for (const c of ["/", "-"]) {
      const ok = (j: number): boolean => (c === "/" ? small(j) >= 0 : small(j) >= 1 && small(j) <= 31);
      if (!ok(k) || !joined(k, c)) continue;
      if (isYear(k + 1) && (c === "/" || small(k) <= 12)) return { last: k + 1, kind: "date" };
      if (ok(k + 1) && joined(k + 1, c) && isYear(k + 2)) return { last: k + 2, kind: "date" };
    }
    return undefined;
  };
  const mark = (a: number, b: number, how: "certain" | "likely" = "certain"): void => {
    for (let i = a; i <= b; i++) if (how === "certain" || !out.has(i)) out.set(i, how);
  };
  /** A year, or the pair of years of a range, written `to`, `and` (after `between`), `or` or a dash. */
  const SPAN_GAP = /^\s*[-\u2013\u2014]\s*$/u;
  /** Years that follow one another: `2019, 2020 and 2021`. */
  const LIST_GAP = /^(?:\s*,\s*|\s+(?:and|or)\s+|\s*&\s*|\s*,\s*(?:and|or|&)\s+)$/iu;

  for (let k = 0; k < toks.length; k++) {
    const d = dateAt(k);
    if (d === undefined) continue;
    const last = d.last;
    if (d.kind === "day") {
      // The day of a month name counts only when its noun is straight after it.
      mark(d.day as number, d.day as number, "likely");
      k = last;
      continue;
    }
    if (d.kind === "date") mark(k, last);
    const before = k > 0 && spaced(k - 1) ? word(k - 1) : "";
    // A year straight before a comma, a colon, a semicolon or a closing bracket names a year.
    const after = text[(toks[last] as Tok).e];
    if (d.kind === "year" && after !== undefined && ",:;)]}".includes(after)) mark(k, last);
    // Joined to a year before it that is no count: `in 2019, 2020 and 2021`.
    if (d.kind === "year") {
      const p = isYear(k - 1) ? k - 1 : isYear(k - 2) && (word(k - 1) === "and" || word(k - 1) === "or") ? k - 2 : -1;
      if (p >= 0 && out.get(p) === "certain" && LIST_GAP.test(text.slice((toks[p] as Tok).e, (toks[k] as Tok).s))) {
        mark(k, last);
      }
    }
    // The other end of a range: after a dash, a slash, `to`, `or`, or the `and` of `between`.
    const nx = toks[last + 1];
    if (nx !== undefined) {
      const gap = text.slice((toks[last] as Tok).e, nx.s);
      const joint = word(last + 1);
      let far = -1;
      if (joint === "to" || joint === "or" || (joint === "and" && before === "between")) {
        if (toks[last + 2] !== undefined && apartOne(last) && apartOne(last + 1)) far = last + 2;
      } else if (SPAN_GAP.test(gap) || (gap === "/" && d.kind === "year")) far = last + 1;
      const farDate = far === -1 ? undefined : dateAt(far);
      if (farDate !== undefined && farDate.kind !== "day") {
        const end = farDate.last;
        // Two bare years with no space around the dash, or with a word between them, read as
        // a range of counts too. A date on either side, or a dash with spaces, does not.
        const bare = d.kind === "year" && farDate.kind === "year" && (far > last + 1 || gap.length === 1);
        mark(k, last, bare ? "likely" : "certain");
        mark(far, end, bare ? "likely" : "certain");
      } else if (far !== -1 && (word(far) === "present" || word(far) === "current")) {
        mark(k, last);
      } else if (far === last + 1 && gap.length === 1 && d.kind === "year" && shortYear(k, far)) {
        // 2019-20, 2019/20, 1999-00
        mark(k, far, "likely");
      }
    }
    if (before === "since" || before === "until" || before === "during") mark(k, last);
    if (before === "in" || before === "from") mark(k, last, "likely");
    k = last;
  }
  return out;
}

/** Every number expression of the text (DESIGN.md 4.10), in order, none overlapping.
 *  `lineStart` says that the text begins a line, so that the number of a list marker
 *  (`6. Item`, `6) Item`) at its start is no number. */
export function findNumbers(text: string, lineStart = false): NumberExpr[] {
  const toks = tokenize(text);
  const out: NumberExpr[] = [];

  const ws = (from: number, to: number): boolean => {
    // One run of whitespace holding at most one line break.
    if (to <= from) return false;
    let nl = 0;
    for (let i = from; i < to; i++) {
      const c = text[i] as string;
      if (c === "\n") {
        if (++nl > 1) return false;
      } else if (!/\s/u.test(c)) return false;
    }
    return true;
  };
  const hyphenJoin = (from: number, to: number): boolean => {
    // `-`, or `-` then a line break between two words.
    if (text[from] !== "-") return false;
    return to === from + 1 || ws(from + 1, to);
  };
  const rangeDash = (from: number, to: number): boolean => {
    const c = text[from];
    return to === from + 1 && (c === "-" || c === "\u2013" || c === "\u2014");
  };
  const word = (k: number, w?: string): Tok | undefined => {
    const t = toks[k];
    return t !== undefined && t.kind === "word" && (w === undefined || t.w === w) ? t : undefined;
  };
  /** Do the words on either side belong to one form: `up to 12`, `up-to-12`, `five-hundred`? */
  const linked = (from: number, to: number): boolean => ws(from, to) || hyphenJoin(from, to);
  /** The word at k, linked to the token before it. */
  const next = (k: number, w: string): boolean => {
    const t = word(k, w);
    const p = toks[k - 1];
    return t !== undefined && p !== undefined && linked(p.e, t.s);
  };

  /** A number word below 100: `seven`, `twenty`, `twenty-five`, `twenty five`. */
  const small = (k: number): { n: number; v: number } | undefined => {
    const t = word(k);
    if (t === undefined) return undefined;
    const u = UNITS.get(t.w);
    if (u !== undefined) return { n: 1, v: u };
    const tn = TENS.get(t.w);
    if (tn === undefined) return undefined;
    const nx = word(k + 1);
    if (nx !== undefined) {
      const uu = UNITS.get(nx.w);
      if (uu !== undefined && uu >= 1 && uu <= 9 && linked(t.e, nx.s)) {
        return { n: 2, v: tn + uu };
      }
    }
    return { n: 1, v: tn };
  };

  /** What may follow `hundred`: `and five`, `five`, `twenty-five`. */
  const additive = (k: number, v: string, n: number): Atom => {
    const prev = toks[k - 1] as Tok;
    let at = k;
    if (word(k, "and") !== undefined && linked(prev.e, (toks[k] as Tok).s)) at = k + 1;
    const s = small(at);
    const first = toks[at];
    const before = toks[at - 1];
    if (s !== undefined && s.v >= 1 && first !== undefined && before !== undefined && linked(before.e, first.s)) {
      // `one hundred and two hundred` are two numbers: a number that a `hundred` or a `dozen`
      // follows starts one of its own.
      const after = at + s.n;
      const ta = toks[after];
      const own = ta !== undefined && (next(after, "hundred") || next(after, "dozen"));
      if (!own) return { n: n + (at - k) + s.n, v: addWhole(v, String(s.v)), whole: true };
    }
    return { n, v, whole: true };
  };

  /** A whole number expression: digits, number words, `a hundred`, `half a dozen`, `5 dozen`. */
  const atom = (k: number): Atom | undefined => {
    const t = toks[k];
    if (t === undefined) return undefined;
    let base: Atom | undefined;
    if (t.kind === "num") {
      base = { n: 1, v: t.v, whole: t.whole };
    } else if (t.kind === "word") {
      if (t.w === "a") {
        if (next(k + 1, "hundred")) return additive(k + 2, "100", 2);
        if (next(k + 1, "dozen")) return { n: 2, v: "12", whole: true };
        return undefined;
      }
      if (t.w === "half") {
        if (next(k + 1, "dozen")) return { n: 2, v: "6", whole: true };
        if (next(k + 1, "a") && next(k + 2, "dozen")) return { n: 3, v: "6", whole: true };
        return undefined;
      }
      if (t.w === "hundred") return additive(k + 1, "100", 1);
      if (t.w === "dozen") return { n: 1, v: "12", whole: true };
      const s = small(k);
      if (s !== undefined) base = { n: s.n, v: String(s.v), whole: true };
    }
    if (base === undefined) return undefined;
    if (base.whole) {
      if (next(k + base.n, "hundred")) return additive(k + base.n + 1, mulSmall(base.v, 100), base.n + 1);
      if (next(k + base.n, "dozen")) return { n: base.n + 1, v: mulSmall(base.v, 12), whole: true };
    }
    return base;
  };

  const larger = (a: string, b: string): string => (compareDecimal(a, b) >= 0 ? a : b);
  const endOf = (k: number, n: number): number => (toks[k + n - 1] as Tok).e;

  /** What makes the number that ends with token `last` open-ended: `+`, or the words `or more`. */
  const tail = (last: number): { n: number; end: number; open: boolean } => {
    const end = (toks[last] as Tok).e;
    if (text[end] === "+") return { n: 0, end: end + 1, open: true };
    const w2 = word(last + 2);
    if (next(last + 1, "or") && w2 !== undefined && OR_MORE.has(w2.w) && next(last + 2, w2.w)) {
      return { n: 2, end: w2.e, open: true };
    }
    return { n: 0, end, open: false };
  };

  /** A number, a range or an open-ended number, starting at token k. */
  const expr = (k: number): Expr | undefined => {
    const a = atom(k);
    if (a === undefined) return undefined;
    const aEnd = endOf(k, a.n);
    const nk = k + a.n;
    const nx = toks[nk];
    // A range: `A-B`, `A to B`, `A or B`.
    let b: Atom | undefined;
    let bk = -1;
    if (nx !== undefined) {
      if (word(nk, "to") !== undefined || word(nk, "or") !== undefined) {
        const c = toks[nk + 1];
        if (linked(aEnd, nx.s) && c !== undefined && linked(nx.e, c.s)) bk = nk + 1;
      } else if (rangeDash(aEnd, nx.s)) {
        bk = nk;
      }
      if (bk >= 0) b = atom(bk);
    }
    if (b !== undefined) {
      const e = tail(bk + b.n - 1);
      return { n: bk + b.n + e.n - k, end: e.end, v: larger(a.v, b.v), range: true, open: e.open, plain: false };
    }
    const e = tail(nk - 1);
    return { n: a.n + e.n, end: e.end, v: a.v, range: false, open: e.open, plain: !e.open };
  };

  const years = findYears(text, toks, ws);
  /** An expression is a year when each of its numbers is. */
  const yearOf = (k: number, n: number): NumberExpr["year"] => {
    let y: NumberExpr["year"];
    for (let i = k; i < k + n; i++) {
      const tk = toks[i] as Tok;
      // A number written in words is no year: "from 2000 to ten hours" is a count.
      if (tk.kind === "word" && (UNITS.has(tk.w) || TENS.has(tk.w) || NUMBER_WORD.has(tk.w))) return undefined;
      if (tk.kind !== "num") continue;
      const m = years.get(i);
      if (m === undefined) return undefined;
      if (y !== "likely") y = m;
    }
    return y;
  };

  const emit = (k: number, n: number, end: number, v: string, range: boolean, open: boolean): number => {
    const e: NumberExpr = { start: (toks[k] as Tok).s, end, value: v, range, open };
    const y = open ? undefined : yearOf(k, n);
    if (y !== undefined) e.year = y;
    out.push(e);
    return k + n;
  };

  /** Words that start an open-ended or up-to form, and how many tokens they take. */
  const lead = (k: number): { n: number; kind: "more" | "least" | "upto" } | undefined => {
    const t = word(k);
    if (t === undefined) return undefined;
    switch (t.w) {
      case "over":
        return { n: 1, kind: "more" };
      case "more":
        return next(k + 1, "than") ? { n: 2, kind: "more" } : undefined;
      case "no":
      case "not":
        // `no more than 5` is a bound from above, `no fewer than 5` one from below.
        if (!next(k + 2, "than")) return undefined;
        if (next(k + 1, "more")) return { n: 3, kind: "upto" };
        return next(k + 1, "fewer") || next(k + 1, "less") ? { n: 3, kind: "least" } : undefined;
      case "at":
        return next(k + 1, "least") ? { n: 2, kind: "least" } : undefined;
      case "upwards":
        return next(k + 1, "of") ? { n: 2, kind: "least" } : undefined;
      case "up":
        return next(k + 1, "to") ? { n: 2, kind: "upto" } : undefined;
      case "as":
        return next(k + 1, "many") && next(k + 2, "as") ? { n: 3, kind: "upto" } : undefined;
      default:
        return undefined;
    }
  };

  /** Is the number of a list marker at the start of the line, as in `6. Item` or `6) Item`? */
  let lead0 = 0;
  while (lead0 < text.length && (text[lead0] === " " || text[lead0] === "\t")) lead0++;
  const listMarker = (t: Tok): boolean =>
    lineStart &&
    t.kind === "num" &&
    t.whole &&
    t.s === lead0 &&
    (text[t.e] === "." || text[t.e] === ")") &&
    (text[t.e + 1] === undefined || text[t.e + 1] === " " || text[t.e + 1] === "\t" || text[t.e + 1] === "\n");
  /** A number that stands later in a hyphenated word (`level-6`, `tier-six`) belongs to that
   *  word: the parts of a form (`10-to-12`, `five-hundred`) were read with its first part. */
  const laterPart = (t: Tok): boolean => t.s >= 2 && text[t.s - 1] === "-" && ALNUM_CHAR.test(text.slice(t.s - 2, t.s - 1));

  let k = 0;
  while (k < toks.length) {
    const t = toks[k] as Tok;
    if (listMarker(t) || (laterPart(t) && lead(k) === undefined)) {
      k++;
      continue;
    }
    if (t.kind === "word") {
      if (t.w === "dozens") {
        k = emit(k, 1, t.e, "24", false, true);
        continue;
      }
      // `from A to B`, `between A and B`
      if (t.w === "from" || t.w === "between") {
        const a = toks[k + 1] !== undefined && ws(t.e, (toks[k + 1] as Tok).s) ? atom(k + 1) : undefined;
        if (a !== undefined) {
          const m = k + 1 + a.n;
          const mid = t.w === "from" ? "to" : "and";
          if (word(m, mid) !== undefined && ws(endOf(k + 1, a.n), (toks[m] as Tok).s)) {
            const bt = toks[m + 1];
            const b = bt !== undefined && ws((toks[m] as Tok).e, bt.s) ? atom(m + 1) : undefined;
            if (b !== undefined) {
              const e = tail(m + b.n);
              k = emit(k, m + 1 + b.n + e.n - k, e.end, larger(a.v, b.v), true, e.open);
              continue;
            }
          }
        }
      }
      const l = lead(k);
      if (l !== undefined) {
        const nt = toks[k + l.n];
        const prev = toks[k + l.n - 1] as Tok;
        const e = nt !== undefined && linked(prev.e, nt.s) ? expr(k + l.n) : undefined;
        if (e !== undefined && e.plain) {
          const v = l.kind === "more" ? step(e.v) : e.v;
          k = emit(k, l.n + e.n, e.end, v, false, l.kind !== "upto");
          continue;
        }
        // Not a plain number after it: the word changes nothing, the number is read by itself.
        k++;
        continue;
      }
    }
    const e = expr(k);
    if (e !== undefined) {
      k = emit(k, e.n, e.end, e.v, e.range, e.open);
      continue;
    }
    k++;
  }
  return out;
}
