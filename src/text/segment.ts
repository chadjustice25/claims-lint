import type { Format } from "../rules/schema.js";
import { isNoteMark, mapped, normalize } from "./normalize.js";
import type { MappedText, Paragraph, Span } from "./types.js";

// Paragraphs and segments (DESIGN.md 4.6). Pure: no file access, no output.

const BUILT_IN_ABBREVIATIONS = [
  "e.g.", "i.e.", "etc.", "vs.", "inc.", "ltd.", "co.", "corp.", "mr.", "ms.", "mrs.",
  "dr.", "sr.", "jr.", "st.", "no.", "u.s.", "a.m.", "p.m.", "bros.", "approx.",
  "jan.", "feb.", "mar.", "apr.", "may.", "jun.", "jul.", "aug.", "sep.", "sept.",
  "oct.", "nov.", "dec.",
];

const BULLET = /^[ \t]*(?:[-*+\u2022]|\d+[.)])(?:[ \t]|$)/;
const NUMBER_MARKER = /^[ \t]*\d+\.(?=[ \t]|$)/;
const HASH_HEADING = /^[ \t]*#{1,6}(?:[ \t]|$)/;
const TABLE_ROW = /^[ \t]*\|/;
// An opening bracket or quote of any script (Ps, Pi), and the ASCII ones that can be either.
const OPENER = /^[\p{Ps}\p{Pi}<"']$/u;
// What may stand between a full stop and the white space after it: closing quotes and brackets of
// any script (Pe, Pf), the ASCII quotes, and note marks.
const CLOSER = /^[\p{Pe}\p{Pf}"']$/u;

/** A list item line (DESIGN.md 4.6 rule 3): `-`, `*`, `+`, `•`, or digits then `.`
 *  or `)`, after any leading spaces or tabs, and followed by a space, a tab or
 *  the end of the line. */
export function isBullet(line: string): boolean {
  return BULLET.test(line);
}

/** A heading line of a `.txt` file (DESIGN.md 2.5): a non-bullet line of 30
 *  characters or fewer that does not end in `.`, `!`, `?`, `:`, `;` or `,`.
 *  The line is measured without its surrounding whitespace, and a line with
 *  nothing else on it is not a heading. */
export function isTxtHeading(line: string): boolean {
  const t = line.trim();
  if (t === "" || isBullet(line)) return false;
  let n = 0;
  for (const _ of t) {
    if (++n > 30) return false;
  }
  return !".!?:;,".includes(t[t.length - 1] as string);
}

function isWs(c: string): boolean {
  return c === " " || c === "\n" || c === "\t" || /\s/.test(c);
}

function abbreviationSet(extra: string[]): Set<string> {
  const set = new Set(BUILT_IN_ABBREVIATIONS);
  for (const e of extra) {
    const n = normalize(mapped(e)).text.toLowerCase();
    if (n === "") continue;
    set.add(n.endsWith(".") ? n : n + ".");
  }
  return set;
}

/** The index just past the closing quotes, closing brackets and note marks that start at `from`. */
function skipClosers(text: string, from: number, to: number): number {
  let k = from;
  while (k < to) {
    const cp = String.fromCodePoint(text.codePointAt(k) as number);
    if (!CLOSER.test(cp) && !isNoteMark(cp)) break;
    k += cp.length;
  }
  return k;
}

/** The first character after `from` that is not white space, or "" at the end of the text. */
function nextVisible(text: string, from: number): string {
  let k = from;
  while (k < text.length && isWs(text[k] as string)) k++;
  return k < text.length ? String.fromCodePoint(text.codePointAt(k) as number) : "";
}

/** Is the word that ends at text[dot] (a `.`) an abbreviation or an initial? */
function endsAbbreviation(text: string, lineStart: number, dot: number, abbr: Set<string>): boolean {
  let k = dot;
  while (k > lineStart && !isWs(text[k - 1] as string)) k--;
  while (k < dot) {
    const cp = String.fromCodePoint(text.codePointAt(k) as number);
    if (!OPENER.test(cp)) break;
    k += cp.length;
  }
  const word = text.slice(k, dot + 1);
  if (abbr.has(word.toLowerCase())) return true;
  // An initial: one capital letter, then the dot.
  return word.length >= 2 && /^\p{Lu}\.$/u.test(word);
}

export interface ParagraphOptions {
  format: Format;
  newlineIsBoundary: boolean;
  abbreviations: string[];
}

interface Line {
  start: number;
  end: number; // excludes the line break
}

function trimSpan(text: string, start: number, end: number): Span | null {
  while (start < end && isWs(text[start] as string)) start++;
  while (end > start && isWs(text[end - 1] as string)) end--;
  return end > start ? { start, end } : null;
}

/** Split a normalised text into paragraphs, and each paragraph into segments.
 *  Spans leave out surrounding whitespace; an empty one is not returned. */
export function paragraphs(t: MappedText, opts: ParagraphOptions): Paragraph[] {
  const text = t.text;
  const abbr = abbreviationSet(opts.abbreviations);
  const isTxt = opts.format === "txt";

  // Lines.
  const lines: Line[] = [];
  let s = 0;
  for (;;) {
    const nl = text.indexOf("\n", s);
    if (nl === -1) {
      lines.push({ start: s, end: text.length });
      break;
    }
    lines.push({ start: s, end: nl });
    s = nl + 1;
  }

  // Group lines into paragraphs: arrays of line indexes [from, to].
  const groups: [number, number][] = [];
  let from = -1;
  let prevBullet = false;
  const close = (to: number): void => {
    if (from !== -1) groups.push([from, to]);
    from = -1;
  };
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i] as Line;
    const line = text.slice(ln.start, ln.end);
    if (line.trim() === "") {
      close(i - 1);
      prevBullet = false;
      continue;
    }
    const bullet = isBullet(line);
    if (from !== -1 && isTxt && (isTxtHeading(line) || (prevBullet && !bullet))) close(i - 1);
    if (from === -1) from = i;
    prevBullet = bullet;
  }
  close(lines.length - 1);

  const out: Paragraph[] = [];
  for (const [a, b] of groups) {
    const pStart = (lines[a] as Line).start;
    const pEnd = (lines[b] as Line).end;
    const span = trimSpan(text, pStart, pEnd);
    if (span === null) continue;
    const segments: Span[] = [];
    let segStart = pStart;
    const cut = (to: number): void => {
      const sp = trimSpan(text, segStart, to);
      if (sp !== null) segments.push(sp);
    };
    for (let i = a; i <= b; i++) {
      const ln = lines[i] as Line;
      if (i > a) {
        const line = text.slice(ln.start, ln.end);
        if (
          opts.newlineIsBoundary ||
          isBullet(line) ||
          HASH_HEADING.test(line) ||
          TABLE_ROW.test(line)
        ) {
          cut((lines[i - 1] as Line).end);
          segStart = ln.start;
        }
      }
      // The `.` of a numbered list marker ("1. item") does not end a sentence.
      const lineText = text.slice(ln.start, ln.end);
      const marker = NUMBER_MARKER.exec(lineText);
      const markerEnd = marker !== null ? ln.start + marker[0].length : -1;
      for (let j = ln.start; j < ln.end; j++) {
        const c = text[j] as string;
        if (c !== "." && c !== "!" && c !== "?") continue;
        if (j + 1 === markerEnd) continue;
        // Followed, after any closing quotes, closing brackets and note marks, by whitespace or
        // the end of the paragraph (a line break counts).
        const after = skipClosers(text, j + 1, ln.end);
        if (after < ln.end && !isWs(text[after] as string)) continue;
        if (c === "." && endsAbbreviation(text, ln.start, j, abbr)) continue;
        // After a closer, a lower-case letter means that the sentence goes on: the "Wow!" battery.
        if (after > j + 1 && /^\p{Ll}$/u.test(nextVisible(text, after))) continue;
        cut(after);
        segStart = after;
        j = after - 1;
      }
    }
    cut(pEnd);
    out.push({ start: span.start, end: span.end, segments });
  }
  return out;
}
