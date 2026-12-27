import { splitLines } from "../text/scope.js";

// Positions in a source text and the source line a finding is shown with
// (DESIGN.md 5.2). Pure: no file access, no output. Built once per file, so
// many findings on one long line cost time linear in that line, not one scan
// of it per finding.

export interface Position {
  line: number;
  col: number;
}

export class LineIndex {
  private readonly starts: number[];
  private readonly ends: number[];
  /** Per line: offsets of the high surrogate of every well-formed pair. */
  private readonly pairs = new Map<number, number[]>();
  private readonly trims = new Map<number, [number, number]>();

  constructor(readonly source: string) {
    const lines = splitLines(source);
    this.starts = lines.map((l) => l.start);
    this.ends = lines.map((l) => l.end);
  }

  get lineCount(): number {
    return this.starts.length;
  }

  /** 0-based index of the line that holds the offset. */
  private lineIdx(offset: number): number {
    let lo = 0;
    let hi = this.starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((this.starts[mid] as number) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  private pairsOf(idx: number): number[] {
    let p = this.pairs.get(idx);
    if (p === undefined) {
      p = [];
      const to = this.ends[idx] as number;
      for (let i = this.starts[idx] as number; i < to - 1; i++) {
        const c = this.source.charCodeAt(i);
        if (c >= 0xd800 && c <= 0xdbff) {
          const d = this.source.charCodeAt(i + 1);
          if (d >= 0xdc00 && d <= 0xdfff) {
            p.push(i);
            i++;
          }
        }
      }
      this.pairs.set(idx, p);
    }
    return p;
  }

  /** 1-based line of a UTF-16 offset. */
  lineAt(offset: number): number {
    return this.lineIdx(offset) + 1;
  }

  /** 1-based line and column of a UTF-16 offset. A column counts code points. */
  position(offset: number): Position {
    const idx = this.lineIdx(offset);
    const from = this.starts[idx] as number;
    const p = this.pairsOf(idx);
    // Pairs lying wholly before the offset: high surrogate at or before offset - 2.
    let lo = 0;
    let hi = p.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((p[mid] as number) <= offset - 2) lo = mid + 1;
      else hi = mid;
    }
    return { line: idx + 1, col: offset - from + 1 - lo };
  }

  /** The text of a 1-based line, without its line break. */
  lineText(line: number): string {
    const i = line - 1;
    return this.source.slice(this.starts[i] as number, this.ends[i] as number);
  }

  /** [start, end) offsets of the line without the whitespace around it. */
  trimmed(line: number): [number, number] {
    const i = line - 1;
    let t = this.trims.get(i);
    if (t === undefined) {
      let a = this.starts[i] as number;
      let b = this.ends[i] as number;
      while (a < b && this.source[a]?.trim() === "") a++;
      while (b > a && this.source[b - 1]?.trim() === "") b--;
      t = [a, b];
      this.trims.set(i, t);
    }
    return t;
  }
}

const LIMIT = 160;
const BEFORE = 40;

// What DESIGN.md 5.2 writes as <U+XXXX>: the characters 4.2 deletes (Cf), every
// space separator but U+0020, U+2028, U+2029 and U+0080 to U+009F.
const INVISIBLE = /[\p{Cf}\p{Zs}\u2028\u2029\u0080-\u009f]/gu;

export function showInvisible(s: string): string {
  return s.replace(INVISIBLE, (c) =>
    c === " " ? c : "<U+" + (c.codePointAt(0) as number).toString(16).toUpperCase().padStart(4, "0") + ">",
  );
}

function isLow(c: number): boolean {
  return c >= 0xdc00 && c <= 0xdfff;
}

/** Move `n` code points back from `at`, not past `floor`. */
function back(s: string, at: number, n: number, floor: number): number {
  let i = at;
  for (let k = 0; k < n && i > floor; k++) {
    i--;
    if (i > floor && isLow(s.charCodeAt(i))) i--;
  }
  return i;
}

/** Move up to `n` code points forward from `at`, not past `ceil`. */
function forward(s: string, at: number, n: number, ceil: number): number {
  let i = at;
  for (let k = 0; k < n && i < ceil; k++) {
    const c = s.charCodeAt(i);
    i += c >= 0xd800 && c <= 0xdbff && i + 1 < ceil && isLow(s.charCodeAt(i + 1)) ? 2 : 1;
  }
  return i;
}

/** The source line of a finding as `text:` shows it: without the whitespace
 *  around it, invisible characters written out, and above 160 characters cut
 *  to 160 starting at most 40 before the finding, `...` at each cut end. The
 *  work is proportional to what is shown, not to the length of the line. */
export function textLine(index: LineIndex, line: number, offset: number): string {
  const s = index.source;
  const [a, b] = index.trimmed(line);
  let from = a;
  let to = b;
  // Cheap bound first: 160 or fewer UTF-16 units are 160 or fewer characters.
  if (b - a > LIMIT) {
    if (forward(s, a, LIMIT, b) < b) {
      const p = Math.min(Math.max(offset, a), b);
      from = back(s, p, BEFORE, a);
      to = forward(s, from, LIMIT, b);
    }
  }
  let out = showInvisible(s.slice(from, to));
  if (from > a) out = "..." + out;
  if (to < b) out += "...";
  return out;
}
