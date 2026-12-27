import type { Format, LineSelector, LinesFilter } from "../rules/schema.js";
import { MONTH } from "./months.js";
import { mapped, normalize } from "./normalize.js";
import { regionText } from "./region.js";
import type { RegionText } from "./region.js";
import type { Region } from "./scope.js";
import { splitLines } from "./scope.js";
import { isBullet, isTxtHeading } from "./segment.js";

// Line filters (DESIGN.md 2.5). Pure: no file access, no output. Lines are
// 1-based line numbers of the whole file.

// A date: YYYY, M/YYYY, MM/YYYY or an English month name and YYYY. A range: a date, then
// a hyphen, an en dash, an em dash or the word `to`, then a date, `Present` or `Current`.
// The first year may be left out between two month names: June - August 2019.
const MONTH_YEAR = `${MONTH}\\.?[ \\t]+[0-9]{4}`;
const DATE = `(?:${MONTH_YEAR}|(?:(?:0?[1-9]|1[0-2])/)?[0-9]{4})`;
const TO = "(?:[ \\t]*[-\\u2013\\u2014][ \\t]*|[ \\t]+to[ \\t]+)";
const DATED = new RegExp(
  `(?<![\\p{L}\\p{N}/])(?:${DATE}${TO}(?:${DATE}|Present|Current)|${MONTH}\\.?${TO}${MONTH_YEAR})(?![\\p{L}\\p{N}/])`,
  "iu",
);

function isAscii(s: string): boolean {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) >= 0x80) return false;
  return true;
}

/** Text as DESIGN.md 4.2 normalises it. */
function norm(s: string): string {
  return isAscii(s) ? s : normalize(mapped(s)).text;
}

/** Text as DESIGN.md 4.2 normalises it, and in lower case. */
function foldText(s: string): string {
  return norm(s).toLowerCase();
}

function hasDateRange(text: string): boolean {
  return DATED.test(text);
}

interface Head {
  line: number;
  depth: number;
  /** Heading text, normalised and in lower case; filled in when a section selector needs it. */
  text: string;
}

/** The selectors of a filter. */
export function selectorsOf(filter: LinesFilter): LineSelector[] {
  return "only" in filter ? filter.only : filter.skip;
}

/** The 1-based lines of `region` that any of the selectors selects (DESIGN.md 2.5).
 *  `given` is the region's `regionText`, when the caller has it: parsing Markdown is slow.
 *  `skipping` says that the lines will be left out, not checked. A top block that no heading
 *  ends could be the whole text, so then it selects nothing: every line stays checked.
 *
 *  Whether a line is blank, a bullet or (in `.txt`) a heading is decided on its normalised text,
 *  and a date counts when a reader sees it: in `.md` the flattened text, each block of it apart. */
export function selectLines(
  source: string,
  region: Region,
  format: Format,
  selectors: LineSelector[],
  given?: RegionText,
  skipping = false,
): Set<number> {
  const out = new Set<number>();
  if (selectors.length === 0) return out;
  const text = source.slice(region.start, region.end);
  const src = splitLines(text);
  const first = region.firstLine;
  const rawLines: (string | undefined)[] = new Array<string | undefined>(src.length);
  /** The normalised text of source line k. */
  const lineText = (k: number): string => {
    let t = rawLines[k];
    if (t === undefined) {
      const l = src[k] as { start: number; end: number };
      t = norm(text.slice(l.start, l.end));
      rawLines[k] = t;
    }
    return t;
  };
  const nLines = region.lastLine - region.firstLine + 1;
  const count = Math.max(0, Math.min(nLines, src.length));
  const wantsDated = selectors.includes("dated");
  const wantsTop = selectors.includes("top_block");
  const sections = selectors.flatMap((s) => (typeof s === "object" ? [foldText(s.section)] : []));
  const needHeadings = wantsTop || sections.length > 0;

  // Headings, in the order they stand.
  let heads: Head[] = [];
  let flat: RegionText | undefined;
  if (needHeadings || (wantsDated && format === "md")) {
    if (format === "md") {
      flat = given ?? regionText(source, region, format);
      heads = flat.headings.map((h) => ({ line: h.line, depth: h.depth, text: "" }));
    } else {
      for (let k = 0; k < count; k++) {
        if (isTxtHeading(lineText(k))) heads.push({ line: first + k, depth: 1, text: "" });
      }
    }
  }
  const lastLine = first + count - 1;

  if (wantsDated) {
    // The text of each source line as a reader sees it. A block, a table cell, a character that
    // the flattening added stand apart, so that a range does not run from one into the next.
    // The addresses of links are not text a reader sees.
    const seen = new Map<number, string[]>();
    if (flat !== undefined) {
      const m = flat.mapped;
      const apart = flat.apart;
      let ap = 0;
      let k = 0; // index into src lines
      for (let i = 0; i < m.text.length; i++) {
        while (ap < apart.length && (apart[ap] as { end: number }).end <= i) ap++;
        if (ap < apart.length && (apart[ap] as { start: number }).start <= i) continue;
        const a = (m.at[i] as number) - region.start;
        const e = (m.end[i] as number) - region.start;
        const ch = m.text[i] as string;
        if (ch === "\n" && text.slice(a, e).includes("\n")) continue; // a line break of the source
        while (k + 1 < src.length && (src[k + 1] as { start: number }).start <= a) k++;
        const arr = seen.get(k);
        if (arr === undefined) seen.set(k, [ch]);
        else arr.push(ch);
      }
    }
    for (let k = 0; k < count; k++) {
      const raw = lineText(k);
      if (isBullet(raw)) continue;
      if (format === "md") {
        const parts = seen.get(k);
        if (parts !== undefined && hasDateRange(parts.join(""))) out.add(first + k);
      } else if (hasDateRange(raw)) out.add(first + k);
    }
  }

  const addRange = (a: number, b: number): void => {
    for (let l = Math.max(a, first); l <= Math.min(b, lastLine); l++) out.add(l);
  };

  if (wantsTop && count > 0) {
    let firstNonBlank = -1;
    for (let k = 0; k < count; k++) {
      if (lineText(k).trim() !== "") {
        firstNonBlank = first + k;
        break;
      }
    }
    if (firstNonBlank !== -1) {
      const startsHeading = heads.some((h) => h.line === firstNonBlank);
      if (startsHeading) {
        const next = heads.find((h) => h.line > firstNonBlank);
        if (next !== undefined) addRange(firstNonBlank, next.line - 1);
        else if (!skipping) addRange(firstNonBlank, lastLine);
      } else {
        const h0 = heads[0];
        if (h0 !== undefined) addRange(first, h0.line - 1);
        else if (!skipping) addRange(first, lastLine);
      }
    }
  }

  if (sections.length > 0 && heads.length > 0) {
    // Heading text, flattened and normalised.
    if (flat !== undefined) {
      const m = flat.mapped;
      for (let k = 0; k < heads.length; k++) {
        const h = flat.headings[k] as { start: number; end: number };
        (heads[k] as Head).text = foldText(m.text.slice(h.start, h.end));
      }
    } else {
      for (const h of heads) h.text = foldText(lineText(h.line - first).trim());
    }
    // End of each section: the line before the next heading of the same or higher level.
    const endLine = new Array<number>(heads.length);
    const stack: number[] = [];
    for (let k = heads.length - 1; k >= 0; k--) {
      const h = heads[k] as Head;
      while (stack.length > 0 && (heads[stack[stack.length - 1] as number] as Head).depth > h.depth) stack.pop();
      const nxt = stack.length > 0 ? (heads[stack[stack.length - 1] as number] as Head) : undefined;
      endLine[k] = nxt === undefined ? lastLine : nxt.line - 1;
      stack.push(k);
    }
    const wanted = new Set(sections);
    for (let k = 0; k < heads.length; k++) {
      const h = heads[k] as Head;
      if (wanted.has(h.text)) addRange(h.line, endLine[k] as number);
    }
  }
  return out;
}

/** Does a line pass a rule's `lines:` filter? `selected` is what
 *  `selectLines` gave for the filter's selectors. No filter passes every line. */
export function passes(filter: LinesFilter | undefined, line: number, selected: ReadonlySet<number>): boolean {
  if (filter === undefined) return true;
  return "only" in filter ? selected.has(line) : !selected.has(line);
}
