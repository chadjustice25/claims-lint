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

/** Step 1: NFKC, one grapheme cluster at a time, so the map survives. Two
 *  neighbouring clusters that compose (compatibility jamo) are treated as one. */
export function applyNfkc(input: MappedText): MappedText {
  const src = input.text;
  const parts: string[] = [];
  const at: number[] = [];
  const end: number[] = [];

  const emit = (from: number, to: number, nfkc: string): void => {
    const cluster = src.slice(from, to);
    parts.push(nfkc);
    if (nfkc === cluster) {
      for (let k = from; k < to; k++) {
        at.push(input.at[k] as number);
        end.push(input.end[k] as number);
      }
    } else {
      const a = input.at[from] as number;
      const e = input.end[to - 1] as number;
      for (let k = 0; k < nfkc.length; k++) {
        at.push(a);
        end.push(e);
      }
    }
  };

  let from = -1; // start of the pending group
  let to = -1;
  let pending = "";
  let pendingAscii = false;
  for (const g of graphemes.segment(src)) {
    const s = g.segment;
    const gStart = g.index;
    const gEnd = gStart + s.length;
    const ascii = isAscii(s);
    const nf = ascii ? s : s.normalize("NFKC");
    if (from === -1) {
      from = gStart;
      to = gEnd;
      pending = nf;
      pendingAscii = ascii;
      continue;
    }
    if (!(ascii && pendingAscii)) {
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
  }
  if (from !== -1) emit(from, to, pending);
  return { text: parts.join(""), at, end };
}

// Steps 2 to 5 in one pass: Cf deleted; curly quotes; space separators; U+2028,
// U+2029; U+2010, U+2011. U+0020 itself needs no work. Step 6 changes nothing.
const STEP_2_TO_5 = /[\p{Cf}\u2018\u2019\u201C\u201D\u2028\u2029\u2010\u2011]|(?! )\p{Zs}/gu;

function replacement(ch: string): string {
  switch (ch) {
    case "\u2018":
    case "\u2019":
      return "'";
    case "\u201C":
    case "\u201D":
      return '"';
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

function applySteps2To5(input: MappedText): MappedText {
  const src = input.text;
  const parts: string[] = [];
  const at: number[] = [];
  const end: number[] = [];
  const copy = (from: number, to: number): void => {
    if (to <= from) return;
    parts.push(src.slice(from, to));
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
  return { text: parts.join(""), at, end };
}

/** Steps 1 to 6 of DESIGN.md 4.2, in order. Step 1 runs again when step 2 had something
 *  to delete: a hidden character may have stood between a letter and its accent. */
export function normalize(input: MappedText): MappedText {
  const out = applySteps2To5(applyNfkc(input));
  return /\p{Cf}/u.test(input.text) ? applyNfkc(out) : out;
}
