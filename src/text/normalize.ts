import type { MappedText } from "./types.js";

// Normalisation (DESIGN.md 4.2), keeping a map from every character of the
// result back to the source. Pure: no file access, no output.

/** The identity map to start from. */
export function mapped(source: string): MappedText {
  const n = source.length;
  const at = new Array<number>(n);
  const end = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    at[i] = i;
    end[i] = i + 1;
  }
  return { text: source, at, end };
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function isAscii(s: string): boolean {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) >= 0x80) return false;
  return true;
}

// Note marks (DESIGN.md 4.2): a superscript digit, a circled number, `™` or `℠`.
const NOTE_MARK =
  /^[\u00B2\u00B3\u00B9\u2070\u2074-\u2079\u2120\u2122\u2460-\u2473\u24EA-\u24FF\u2776-\u2793\u3251-\u325F\u32B1-\u32BF]$/u;
// What a note mark may not stand after: nothing, whitespace, an opening bracket or quote.
const BEFORE_NOTE = /^[\s\u0085\p{Zs}\p{Ps}\p{Pi}"']$/u;

/** Is this one character a note mark's character (DESIGN.md 4.2)? Where one stands after a
 *  letter, normalisation leaves it as it is; it is no letter, no digit and no part of a word. */
export function isNoteMark(ch: string): boolean {
  return NOTE_MARK.test(ch);
}

/** Follows marks (indexes in a text) through a pass that rewrites it in pieces. */
class Tracker {
  readonly out: number[];
  private i = 0;
  constructor(private readonly marks: number[]) {
    this.out = new Array<number>(marks.length);
  }

  /** The input [from, to) became output from `outStart`; `linear` when each character stayed. */
  piece(from: number, to: number, outStart: number, linear: boolean): void {
    while (this.i < this.marks.length && (this.marks[this.i] as number) < to) {
      const m = this.marks[this.i] as number;
      this.out[this.i] = linear ? outStart + (m - from) : outStart;
      this.i++;
    }
  }

  finish(total: number): void {
    while (this.i < this.marks.length) this.out[this.i++] = total;
  }
}

interface Pass {
  m: MappedText;
  marks: number[];
}

function nfkcPass(input: MappedText, marks: number[]): Pass {
  const src = input.text;
  const parts: string[] = [];
  const at: number[] = [];
  const end: number[] = [];
  const tr = new Tracker(marks);
  let outLen = 0;

  const emit = (from: number, to: number, nfkc: string): void => {
    const cluster = src.slice(from, to);
    parts.push(nfkc);
    tr.piece(from, to, outLen, nfkc === cluster);
    outLen += nfkc.length;
    if (nfkc === cluster) {
      for (let k = from; k < to; k++) {
        at.push(input.at[k] as number);
        end.push(input.end[k] as number);
      }
      return;
    }
    // What NFKC changed is the middle; the characters it left at either end keep their own
    // source, so a hidden character that stands in the same cluster is not handed a letter's column.
    const a = Array.from(cluster);
    const n = Array.from(nfkc);
    let p = 0;
    while (p < a.length && p < n.length && a[p] === n[p]) p++;
    let s = 0;
    while (s < a.length - p && s < n.length - p && a[a.length - 1 - s] === n[n.length - 1 - s]) s++;
    const unit: number[] = []; // index in src of each code point of the cluster
    let u = from;
    for (const c of a) {
      unit.push(u);
      u += c.length;
    }
    unit.push(u);
    const midFrom = unit[p] as number;
    const midTo = unit[a.length - s] as number;
    const wholeA = input.at[from] as number;
    const wholeE = input.end[to - 1] as number;
    const midA = midTo > midFrom ? (input.at[midFrom] as number) : wholeA;
    const midE = midTo > midFrom ? (input.end[midTo - 1] as number) : wholeE;
    for (let k = 0; k < n.length; k++) {
      const c = n[k] as string;
      let ra = midA;
      let re = midE;
      if (k < p) {
        ra = input.at[unit[k] as number] as number;
        re = input.end[(unit[k + 1] as number) - 1] as number;
      } else if (k >= n.length - s) {
        const j = a.length - (n.length - k);
        ra = input.at[unit[j] as number] as number;
        re = input.end[(unit[j + 1] as number) - 1] as number;
      }
      for (let q = 0; q < c.length; q++) {
        at.push(ra);
        end.push(re);
      }
    }
  };

  let from = -1; // start of the pending group
  let to = -1;
  let pending = "";
  let pendingAscii = false;
  let pendingNote = false;
  let prev: string | undefined; // the last character before the cluster that is not a format character
  for (const g of graphemes.segment(src)) {
    const s = g.segment;
    const gStart = g.index;
    const gEnd = gStart + s.length;
    const ascii = isAscii(s);
    let nf: string;
    let note = false;
    if (ascii) {
      nf = s;
    } else {
      // A note mark, after any hidden characters of its cluster, that stands after a character
      // that is not whitespace or an opening bracket or quote, stays as it is.
      const core = s.replace(/^\p{Cf}+/u, "");
      note = prev !== undefined && NOTE_MARK.test(core) && !BEFORE_NOTE.test(prev);
      nf = note ? s : s.normalize("NFKC");
    }
    if (ascii) prev = s[s.length - 1] as string;
    else {
      for (const ch of s) if (!/\p{Cf}/u.test(ch)) prev = ch;
    }
    if (from === -1) {
      from = gStart;
      to = gEnd;
      pending = nf;
      pendingAscii = ascii;
      pendingNote = note;
      continue;
    }
    if (!(ascii && pendingAscii) && !note && !pendingNote) {
      const joined = src.slice(from, gEnd).normalize("NFKC");
      if (joined !== pending + nf) {
        to = gEnd;
        pending = joined;
        pendingAscii = false;
        continue;
      }
    }
    emit(from, to, pending);
    from = gStart;
    to = gEnd;
    pending = nf;
    pendingAscii = ascii;
    pendingNote = note;
  }
  if (from !== -1) emit(from, to, pending);
  tr.finish(outLen);
  return { m: { text: parts.join(""), at, end }, marks: tr.out };
}

/** Step 1: NFKC, one grapheme cluster at a time, so the map survives. Two
 *  neighbouring clusters that compose (compatibility jamo) are treated as one.
 *  Note marks are left as they are (DESIGN.md 4.2). */
export function applyNfkc(input: MappedText): MappedText {
  return nfkcPass(input, []).m;
}

// Steps 2 to 5 in one pass: Cf deleted; curly quotes; space separators; U+0085, U+2028,
// U+2029; U+2010, U+2011. U+0020 itself needs no work. Step 6 changes nothing.
const STEP_2_TO_5 = /[\p{Cf}\u2018\u2019\u201C\u201D\u0085\u2028\u2029\u2010\u2011]|(?! )\p{Zs}/gu;

function replacement(ch: string): string {
  switch (ch) {
    case "\u2018":
    case "\u2019":
      return "'";
    case "\u201C":
    case "\u201D":
      return '"';
    case "\u0085":
    case "\u2028":
      return "\n";
    case "\u2029":
      return "\n\n";
    case "\u2010":
    case "\u2011":
      return "-";
  }
  return /\p{Cf}/u.test(ch) ? "" : " ";
}

function steps2To5(input: MappedText, marks: number[]): Pass {
  const src = input.text;
  const parts: string[] = [];
  const at: number[] = [];
  const end: number[] = [];
  const tr = new Tracker(marks);
  let outLen = 0;
  const copy = (from: number, to: number): void => {
    if (to <= from) return;
    parts.push(src.slice(from, to));
    tr.piece(from, to, outLen, true);
    outLen += to - from;
    for (let k = from; k < to; k++) {
      at.push(input.at[k] as number);
      end.push(input.end[k] as number);
    }
  };
  let last = 0;
  STEP_2_TO_5.lastIndex = 0;
  for (let m = STEP_2_TO_5.exec(src); m !== null; m = STEP_2_TO_5.exec(src)) {
    copy(last, m.index);
    const ch = m[0];
    const rep = replacement(ch);
    parts.push(rep);
    tr.piece(m.index, m.index + ch.length, outLen, false);
    outLen += rep.length;
    // A replacement character maps to the whole source range of the character it replaces.
    const a = input.at[m.index] as number;
    const e = input.end[m.index + ch.length - 1] as number;
    for (let k = 0; k < rep.length; k++) {
      at.push(a);
      end.push(e);
    }
    last = m.index + ch.length;
  }
  copy(last, src.length);
  tr.finish(outLen);
  return { m: { text: parts.join(""), at, end }, marks: tr.out };
}

/** Steps 1 to 6 of DESIGN.md 4.2, in order. Step 1 runs again when step 2 had something
 *  to delete: a hidden character may have stood between a letter and its accent. */
export function normalize(input: MappedText): MappedText {
  return normalizeMarked(input, []).m;
}

/** `normalize`, and where each of `marks` (indexes in the input text, a mark equal to the length
 *  of the text allowed) stands in the result. A mark inside something that was rewritten as
 *  a whole goes to the start of what it became. */
export function normalizeMarked(input: MappedText, marks: number[]): { m: MappedText; marks: number[] } {
  const order = marks.map((_, i) => i).sort((x, y) => (marks[x] as number) - (marks[y] as number));
  const sorted = order.map((i) => marks[i] as number);
  const a = nfkcPass(input, sorted);
  const b = steps2To5(a.m, a.marks);
  let r: Pass = b;
  if (/\p{Cf}/u.test(input.text)) r = nfkcPass(b.m, b.marks);
  const out = new Array<number>(marks.length);
  for (let k = 0; k < order.length; k++) out[order[k] as number] = r.marks[k] as number;
  return { m: r.m, marks: out };
}
