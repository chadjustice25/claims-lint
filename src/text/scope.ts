import type { Format } from "../rules/schema.js";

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
  | { ok: false; code: "NSZ-11"; line: number; detail: string };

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

const MARKER_BODY = /^[ \t]*claims-lint[ \t]*:[ \t]*(begin|end)[ \t]*$/;
const MARKER_LIKE = /^[ \t]*claims-lint/i;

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

function isBlank(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== " " && c !== "\t") return false;
  }
  return true;
}

/** Offset in `t` just past any quote marks, list markers and indentation. */
function afterContainers(t: string): number {
  let i = 0;
  for (;;) {
    while (i < t.length && (t[i] === " " || t[i] === "\t" || t[i] === ">")) i++;
    const c = t[i];
    if ((c === "-" || c === "*" || c === "+") && (t[i + 1] === " " || t[i + 1] === "\t")) {
      i += 1;
      continue;
    }
    let k = i;
    while (k < t.length && k - i < 9 && t.charCodeAt(k) >= 48 && t.charCodeAt(k) <= 57) k++;
    if (k > i && (t[k] === "." || t[k] === ")") && (t[k + 1] === " " || t[k + 1] === "\t")) {
      i = k + 1;
      continue;
    }
    return i;
  }
}

interface Fence {
  ch: string;
  len: number;
}

/** Update the fenced-code state for one line of a Markdown file. The line that
 *  opens or closes a fence is not itself inside it. */
function nextFence(fence: Fence | null, t: string): Fence | null {
  const rest = t.slice(afterContainers(t));
  const c = rest[0];
  if (c !== "`" && c !== "~") return fence;
  let n = 0;
  while (rest[n] === c) n++;
  if (n < 3) return fence;
  const after = rest.slice(n);
  if (fence === null) {
    if (c === "`" && after.includes("`")) return null; // inline code, not a fence
    return { ch: c, len: n };
  }
  if (c === fence.ch && n >= fence.len && isBlank(after)) return null;
  return fence;
}

/** Decide which regions of a file are checked (DESIGN.md 2.1, 2.2, 2.4).
 *  Marker errors are reported in every mode. Of several errors in one file the
 *  one on the earliest line is reported. */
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
  let fence: Fence | null = null;
  for (let k = 0; k < lines.length; k++) {
    const line = k + 1;
    const t = text(k);
    const inFence = fence !== null;
    if (isMd) fence = nextFence(fence, t);
    if (!t.includes("<!--")) continue;
    const comments = markerComments(t);
    if (comments.length === 0) continue;
    const first = comments[0] as Comment;
    if (inFence) {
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
  if (errors.length > 0) {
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
