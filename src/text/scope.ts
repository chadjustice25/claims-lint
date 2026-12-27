import type { Format } from "../rules/schema.js";
import { fencedBlocks } from "./markdown.js";

// Scope (DESIGN.md 2): which region of a file is checked. Pure: no file access,
// no output. Line numbers are 1-based and inclusive; offsets are UTF-16 offsets
// in the source string.

export type ScopeMode = "auto" | "markers" | "whole";

/** Lines are 1-based and inclusive; [start, end) are offsets in the source. */
export interface Region {
  start: number;
  end: number;
  firstLine: number;
  lastLine: number;
}

export type ScopeResult =
  | {
      ok: true;
      used: "markers" | "whole";
      regions: Region[];
      frontMatter?: { firstLine: number; lastLine: number };
    }
  | { ok: false; code: "NSZ-06" }
  | { ok: false; code: "NSZ-11" | "NSZ-19"; line: number; detail: string };

export interface SourceLine {
  /** Offset of the first character. */
  start: number;
  /** Offset just past the last character, not counting the line break. */
  end: number;
}

/** Split a text into lines. LF, CRLF and a lone CR each end a line; a final
 *  line break does not start another line. There is always at least one line. */
export function splitLines(text: string): SourceLine[] {
  const lines: SourceLine[] = [];
  let s = 0;
  const re = /\r\n|\r|\n/g;
  for (let m = re.exec(text); m !== null; m = re.exec(text)) {
    lines.push({ start: s, end: m.index });
    s = m.index + m[0].length;
  }
  if (s < text.length || lines.length === 0) lines.push({ start: s, end: text.length });
  return lines;
}

const D_ALONE = "marker must be alone on its line";
const D_UNKNOWN = 'unknown marker; expected "claims-lint: begin" or "claims-lint: end"';
const D_IN_CODE = "marker inside a code block";
const D_DEEP = "quotations or lists nested more than 100 deep";
const MAX_DEPTH = 100;

const MARKER_BODY = /^[ \t]*claims-lint[ \t]*:[ \t]*(begin|end)[ \t]*$/;
const MARKER_LIKE = /^[ \t]*claims-lint/i;
// A comment opened at the end of a line whose text starts with `claims-lint` further down.
const SPLIT_MARKER = /<!--[ \t]*\n\s*claims-lint/giu;

type Comment = { kind: "begin" | "end" | "unknown"; start: number; end: number };

/** The HTML comments on one line that are markers or start with `claims-lint`.
 *  An unterminated comment runs to the end of the line and is never a valid marker. */
function markerComments(line: string): Comment[] {
  const found: Comment[] = [];
  let idx = 0;
  for (;;) {
    const p = line.indexOf("<!--", idx);
    if (p === -1) break;
    const close = line.indexOf("-->", p + 4);
    const bodyEnd = close === -1 ? line.length : close;
    const end = close === -1 ? line.length : close + 3;
    const body = line.slice(p + 4, bodyEnd);
    const m = MARKER_BODY.exec(body);
    if (m !== null && close !== -1) found.push({ kind: m[1] as "begin" | "end", start: p, end });
    else if (MARKER_LIKE.test(body)) found.push({ kind: "unknown", start: p, end });
    idx = end;
    if (close === -1) break;
  }
  return found;
}

// Whitespace of any kind and the hidden characters of DESIGN.md 4.2 may stand beside a marker.
const BESIDE_MARKER = /^[\s\u0085\p{Zs}\p{Cf}]*$/u;

function isBlank(s: string): boolean {
  return BESIDE_MARKER.test(s);
}

// One marker that opens a quotation or a list item, with the spaces or tabs before it.
const BLOCK_MARKER = /[ \t]*(?:>|(?:[-+*]|[0-9]{1,9}[.)])(?=[ \t]))/y;
const THEMATIC_BREAK = /^[ \t]*(?:-[ \t]*)+$|^[ \t]*(?:\*[ \t]*)+$/;

/** Does the line start with more than 100 markers of quotations or lists, in any mixture (NSZ-19)?
 *  A line of dashes or asterisks alone is a thematic break, which nests nothing. */
function nestsTooDeep(line: string): boolean {
  let n = 0;
  BLOCK_MARKER.lastIndex = 0;
  while (BLOCK_MARKER.test(line)) if (++n > MAX_DEPTH) return !THEMATIC_BREAK.test(line);
  return false;
}

/** Decide which regions of a file are checked (DESIGN.md 2.1, 2.2, 2.4).
 *  `whole` ignores markers, broken ones too: the whole file is checked whatever they
 *  say. In the other modes a marker error is reported, the one on the earliest line. */
export function findScope(
  source: string,
  opts: { format: Format; mode: ScopeMode; requireMarkers: boolean },
): ScopeResult {
  const lines = splitLines(source);
  const isMd = opts.format === "md";
  const text = (k: number): string => {
    const l = lines[k] as SourceLine;
    return source.slice(l.start, l.end);
  };

  // Before anything is parsed: quotations or lists nested so deep that the parser would need minutes.
  if (isMd) {
    for (let k = 0; k < lines.length; k++) {
      if (nestsTooDeep(text(k))) return { ok: false, code: "NSZ-19", line: k + 1, detail: D_DEEP };
    }
  }

  // Front matter: line 1 is `---`; it runs to the next `---` or `...` line.
  let frontMatter: { firstLine: number; lastLine: number } | undefined;
  if (isMd && text(0) === "---") {
    for (let k = 1; k < lines.length; k++) {
      const t = text(k);
      if (t === "---" || t === "...") {
        frontMatter = { firstLine: 1, lastLine: k + 1 };
        break;
      }
    }
  }

  // Markers, on raw lines before any Markdown is parsed.
  const errors: { line: number; detail: string }[] = [];
  const pairs: { begin: number; end: number }[] = [];
  let open = 0; // line of the open `begin`, or 0
  const inCode = new Set<number>();
  if (isMd && /<!--\s*claims-lint/iu.test(source)) {
    // Front matter is not Markdown, so it is not parsed with the rest.
    const skip = frontMatter?.lastLine ?? 0;
    const from = lines[skip]?.start ?? source.length;
    for (const f of fencedBlocks(source.slice(from))) {
      for (let l = f.first; l <= f.last; l++) inCode.add(l + skip);
    }
  }
  for (let k = 0; k < lines.length; k++) {
    const line = k + 1;
    const t = text(k);
    if (!t.includes("<!--")) continue;
    const comments = markerComments(t);
    if (comments.length === 0) continue;
    const first = comments[0] as Comment;
    if (inCode.has(line)) {
      errors.push({ line, detail: first.kind === "unknown" ? D_UNKNOWN : D_IN_CODE });
      continue;
    }
    const alone =
      comments.length === 1 &&
      first.kind !== "unknown" &&
      isBlank(t.slice(0, first.start)) &&
      isBlank(t.slice(first.end));
    if (!alone) {
      errors.push({ line, detail: first.kind === "unknown" ? D_UNKNOWN : D_ALONE });
      continue;
    }
    if (first.kind === "begin") {
      if (open !== 0) errors.push({ line, detail: `begin inside the region opened at line ${open}` });
      else open = line;
    } else if (open === 0) {
      errors.push({ line, detail: "end without begin" });
    } else {
      pairs.push({ begin: open, end: line });
      open = 0;
    }
  }
  if (open !== 0) errors.push({ line: open, detail: "begin without end" });
  // Each region on its own, as DESIGN.md 4.3 reads it, with its end marker after it: a fence that
  // the region opens and does not close holds that marker. Markup above the region cannot
  // hide it from this check.
  if (isMd && pairs.length > 0) {
    for (const p of pairs) {
      if (p.end - p.begin < 2) continue;
      const from = (lines[p.begin] as SourceLine).start;
      const to = (lines[p.end - 2] as SourceLine).end;
      const probe = source.slice(from, to) + "\n" + text(p.end - 1);
      const last = p.end - p.begin; // the end marker's line in the probe
      if (fencedBlocks(probe).some((f) => f.first <= last && last <= f.last)) {
        errors.push({ line: p.end, detail: D_IN_CODE });
      }
    }
  }
  let at = 0;
  for (const m of source.matchAll(SPLIT_MARKER)) {
    while (at + 1 < lines.length && (lines[at + 1] as SourceLine).start <= m.index) at++;
    errors.push({ line: at + 1, detail: D_UNKNOWN });
  }
  if (errors.length > 0 && opts.mode !== "whole") {
    let best = errors[0] as { line: number; detail: string };
    for (const e of errors) if (e.line < best.line) best = e;
    return { ok: false, code: "NSZ-11", line: best.line, detail: best.detail };
  }

  const wantMarkers = opts.mode === "markers" || (opts.mode === "auto" && opts.requireMarkers);
  if (wantMarkers && pairs.length === 0) return { ok: false, code: "NSZ-06" };

  const withFm = <T extends object>(r: T): T & { frontMatter?: { firstLine: number; lastLine: number } } =>
    frontMatter === undefined ? r : { ...r, frontMatter };

  if (pairs.length > 0 && opts.mode !== "whole") {
    const regions: Region[] = pairs.map((p) => {
      // Lines begin+1 to end-1. The region may hold no lines at all.
      const startLine = lines[p.begin] as SourceLine; // line begin+1, or the end marker line
      const start = startLine.start;
      const end = p.end - p.begin >= 2 ? (lines[p.end - 2] as SourceLine).end : start;
      return { start, end, firstLine: p.begin + 1, lastLine: p.end - 1 };
    });
    return withFm({ ok: true as const, used: "markers" as const, regions });
  }

  const firstIdx = frontMatter === undefined ? 0 : frontMatter.lastLine;
  const last = lines[lines.length - 1] as SourceLine;
  const start = firstIdx < lines.length ? (lines[firstIdx] as SourceLine).start : last.end;
  const region: Region = { start, end: last.end, firstLine: firstIdx + 1, lastLine: lines.length };
  return withFm({ ok: true as const, used: "whole" as const, regions: [region] });
}
