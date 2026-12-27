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
  const spaced = (k: number): boolean => ws((toks[k] as Tok).e, (toks[k + 1] as Tok).s);
  const size = (k: number): number => (toks[k] as Tok).e - (toks[k] as Tok).s;
  const isYear = (k: number): boolean => {
    const t = toks[k];
    return t?.kind === "num" && t.whole && size(k) === 4 && (t.v.startsWith("19") || t.v.startsWith("20"));
  };
  /** One or two digits with a `/` straight after them, and a number straight after that. */
  const slashed = (k: number): boolean => {
    const t = toks[k];
    const n = toks[k + 1];
    return t?.kind === "num" && t.whole && size(k) <= 2 && text[t.e] === "/" && n?.kind === "num" && n.s === t.e + 1;
  };
  /** The last token of the date that starts at k (`2019`, `May 2019`, `05/2019`, `12/05/2019`), or -1. */
  const dateAt = (k: number): number => {
    if (isYear(k)) return k;
    if (isYear(k + 1)) {
      if (slashed(k)) return k + 1;
      if (MONTH_WORD.test(word(k))) {
        const e = (toks[k] as Tok).e;
        if (ws(text[e] === "." ? e + 1 : e, (toks[k + 1] as Tok).s)) return k + 1;
      }
    }
    return slashed(k) && slashed(k + 1) && isYear(k + 2) ? k + 2 : -1;
  };
  const mark = (a: number, b: number, how: "certain" | "likely" = "certain"): void => {
    for (let i = a; i <= b; i++) if (how === "certain" || !out.has(i)) out.set(i, how);
  };

  for (let k = 0; k < toks.length; k++) {
    const last = dateAt(k);
    if (last === -1) continue;
    if (last > k) mark(k, last);
    const before = k > 0 && spaced(k - 1) ? word(k - 1) : "";
    // The other end of a range: after a dash, after `to`, or after the `and` of `between`.
    const nx = toks[last + 1];
    if (nx !== undefined) {
      const gap = text.slice((toks[last] as Tok).e, nx.s);
      const joint = word(last + 1);
      let far = -1;
      if (/^\s*[-\u2013\u2014]\s*$/u.test(gap)) far = last + 1;
      else if (joint === "to" || (joint === "and" && before === "between")) {
        if (toks[last + 2] !== undefined && spaced(last) && spaced(last + 1)) far = last + 2;
      }
      const end = far === -1 ? -1 : dateAt(far);
      if (end !== -1) {
        // Two bare years with no space around the dash, or with a word between them, read as
        // a range of counts too. A date on either side, or a dash with spaces, does not.
        const bare = last === k && end === far && (far > last + 1 || gap.length === 1);
        mark(k, last, bare ? "likely" : "certain");
        mark(far, end, bare ? "likely" : "certain");
      } else if (far !== -1 && (word(far) === "present" || word(far) === "current")) {
        mark(k, last);
      } else if (far === last + 1 && gap.length === 1 && nx.kind === "num" && nx.whole && size(far) === 2) {
        // 2019-20
        if (nx.v > (toks[last] as Tok).v.slice(2)) {
          mark(k, far, "likely");
        }
      }
    }
    if (before === "since" || before === "until" || before === "during") mark(k, last);
    if (before === "in" || before === "from") mark(k, last, "likely");
    k = last;
  }
  return out;
}

/** Every number expression of the text (DESIGN.md 4.10), in order, none overlapping. */
export function findNumbers(text: string): NumberExpr[] {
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
  /** The word at k, joined to the token before it by one whitespace run. */
  const next = (k: number, w: string): boolean => {
    const t = word(k, w);
    const p = toks[k - 1];
    return t !== undefined && p !== undefined && ws(p.e, t.s);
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
      if (uu !== undefined && uu >= 1 && uu <= 9 && (hyphenJoin(t.e, nx.s) || ws(t.e, nx.s))) {
        return { n: 2, v: tn + uu };
      }
    }
    return { n: 1, v: tn };
  };

  /** What may follow `hundred`: `and five`, `five`, `twenty-five`. */
  const additive = (k: number, v: string, n: number): Atom => {
    const prev = toks[k - 1] as Tok;
    let at = k;
    if (word(k, "and") !== undefined && ws(prev.e, (toks[k] as Tok).s)) at = k + 1;
    const s = small(at);
    const first = toks[at];
    const before = toks[at - 1];
    if (s !== undefined && s.v >= 1 && first !== undefined && before !== undefined && ws(before.e, first.s)) {
      return { n: n + (at - k) + s.n, v: addWhole(v, String(s.v)), whole: true };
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
    if (next(last + 1, "or") && next(last + 2, "more")) {
      return { n: 2, end: (toks[last + 2] as Tok).e, open: true };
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
      if (rangeDash(aEnd, nx.s)) {
        bk = nk;
      } else if ((word(nk, "to") !== undefined || word(nk, "or") !== undefined) && ws(aEnd, nx.s)) {
        const c = toks[nk + 1];
        if (c !== undefined && ws(nx.e, c.s)) bk = nk + 1;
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
      if ((toks[i] as Tok).kind !== "num") continue;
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

  let k = 0;
  while (k < toks.length) {
    const t = toks[k] as Tok;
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
        const e = nt !== undefined && ws(prev.e, nt.s) ? expr(k + l.n) : undefined;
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
