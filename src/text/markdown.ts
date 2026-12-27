import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmTableFromMarkdown } from "mdast-util-gfm-table";
import { gfmTable } from "micromark-extension-gfm-table";
import type { Region } from "./scope.js";
import type { MappedText } from "./types.js";

// Markdown flattening (DESIGN.md 4.3). Pure: no file access, no output. The
// region is parsed on its own; every character of the result maps back to the
// characters of `source` it came from.

interface MNode {
  type: string;
  value?: string;
  url?: string;
  title?: string | null;
  alt?: string | null;
  depth?: number;
  children?: MNode[];
  position?: {
    start: { offset?: number; line: number };
    end: { offset?: number; line: number };
  };
}

export interface HeadingInfo {
  /** 1-based line in the file where the heading starts. */
  line: number;
  depth: number;
  /** Where the heading's text stands in the flattened text: [start, end). */
  start: number;
  end: number;
}

export interface Flattened {
  mapped: MappedText;
  headings: HeadingInfo[];
}

function parse(text: string): MNode {
  return fromMarkdown(text, {
    extensions: [gfmTable()],
    mdastExtensions: [gfmTableFromMarkdown()],
  }) as unknown as MNode;
}

/** The 1-based first and last line of every fenced code block, fences included. */
export function fencedBlocks(text: string): { first: number; last: number }[] {
  const out: { first: number; last: number }[] = [];
  const stack: MNode[] = [parse(text)];
  for (let n = stack.pop(); n !== undefined; n = stack.pop()) {
    for (const k of n.children ?? []) stack.push(k);
    const c = text[n.position?.start.offset ?? 0];
    if (n.type === "code" && (c === "`" || c === "~")) {
      out.push({ first: n.position?.start.line ?? 1, last: n.position?.end.line ?? 1 });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Entities. The parser decodes them; to know what a source entity decoded to,
// ask the parser once per distinct entity.

const ENTITY = /&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});/y;
const entityCache = new Map<string, string | null>();

function matchEntity(s: string, i: number, to: number): string | null {
  ENTITY.lastIndex = i;
  const m = ENTITY.exec(s);
  return m !== null && i + m[0].length <= to ? m[0] : null;
}

function decodeEntity(e: string): string | null {
  const hit = entityCache.get(e);
  if (hit !== undefined) return hit;
  let out: string | null = null;
  const root = parse("x" + e + "x");
  const p = root.children?.[0]?.children?.[0];
  if (p?.type === "text" && typeof p.value === "string") {
    const inner = p.value.slice(1, -1);
    if (p.value.startsWith("x") && p.value.endsWith("x") && inner !== e) out = inner;
  }
  entityCache.set(e, out);
  return out;
}

function isAsciiPunct(c: string | undefined): boolean {
  if (c === undefined) return false;
  const n = c.charCodeAt(0);
  return (n >= 33 && n <= 47) || (n >= 58 && n <= 64) || (n >= 91 && n <= 96) || (n >= 123 && n <= 126);
}

// ---------------------------------------------------------------------------
// The output under construction. Offsets given to it are indexes into the
// region's text; it stores offsets in the source.

class Builder {
  private parts: string[] = [];
  readonly at: number[] = [];
  readonly end: number[] = [];
  private lastAt: number;
  private last: number;
  private pending = false;
  private marks: HeadingInfo[] = [];
  length = 0;
  mute = false;

  constructor(private readonly base: number) {
    this.last = base;
    this.lastAt = base;
  }

  /** The next character starts a new block: a blank line goes before it. */
  block(): void {
    this.pending = true;
  }

  /** A heading starts with the next character written. */
  markHeading(h: HeadingInfo): void {
    this.marks.push(h);
  }

  private settleMarks(): void {
    for (const h of this.marks) h.start = this.length;
    this.marks = [];
  }

  private flushBlock(): void {
    if (!this.pending) return;
    this.pending = false;
    if (this.length > 0) this.push("\n\n", this.last, this.last);
  }

  private push(s: string, a: number, e: number): void {
    for (let k = 0; k < s.length; k++) {
      this.parts.push(s[k] as string);
      const aa = Math.max(a, this.lastAt);
      this.at.push(aa);
      const ee = Math.max(e, aa);
      this.end.push(ee);
      this.lastAt = aa;
      this.last = ee;
      this.length++;
    }
  }

  /** One character of the result, from region offsets [a, e). */
  add(ch: string, a: number, e: number): void {
    if (this.mute) return;
    this.flushBlock();
    this.settleMarks();
    this.push(ch, a + this.base, e + this.base);
  }

  /** Characters the flattening adds: they map to an empty range after what stands before. */
  added(s: string): void {
    if (this.mute) return;
    this.flushBlock();
    this.settleMarks();
    this.push(s, this.last, this.last);
  }

  /** The offset of the end of the last character, relative to the region. */
  get lastRel(): number {
    return this.last - this.base;
  }

  text(): string {
    return this.parts.join("");
  }
}

interface AlignOpts {
  esc: boolean;
  ent: boolean;
  nl: boolean;
}

/** Write `v` (a value the parser decoded from T[from, to)) and map each of its
 *  characters to the source characters it came from. What the parser dropped
 *  (a `>`, indentation, trailing spaces, delimiters) is skipped; entities and
 *  backslash escapes map to the whole of what was written. Returns the offset
 *  in T just past the last character used. */
function align(b: Builder, T: string, v: string, from: number, to: number, o: AlignOpts): number {
  let i = from;
  let j = 0;
  const n = v.length;
  while (j < n) {
    if (i >= to) {
      b.add(v[j] as string, to, to);
      j++;
      continue;
    }
    const c = T[i] as string;
    if (o.ent && c === "&") {
      const m = matchEntity(T, i, to);
      if (m !== null) {
        const dec = decodeEntity(m);
        if (dec !== null && v.startsWith(dec, j)) {
          for (let k = 0; k < dec.length; k++) b.add(dec[k] as string, i, i + m.length);
          i += m.length;
          j += dec.length;
          continue;
        }
      }
    }
    const vc = v[j] as string;
    if (o.esc && c === "\\" && i + 1 < to && vc === T[i + 1] && isAsciiPunct(vc)) {
      b.add(vc, i, i + 2);
      i += 2;
      j++;
      continue;
    }
    if (c === vc || (o.nl && c === "\n" && vc === " ")) {
      b.add(vc, i, i + 1);
      i++;
      j++;
      continue;
    }
    i++; // a source character the parser dropped
  }
  return i;
}

/** For each character of `v` (raw text of an HTML node), the index in T of the character it came from. */
function rawIndexes(T: string, v: string, from: number, to: number): number[] {
  const out = new Array<number>(v.length);
  let i = from;
  for (let j = 0; j < v.length; j++) {
    while (i < to && T[i] !== v[j]) i++;
    if (i >= to) {
      out[j] = to;
    } else {
      out[j] = i;
      i++;
    }
  }
  return out;
}

const TAG =
  /<\/?[A-Za-z][A-Za-z0-9-]*(?:[ \t\r\n]+[A-Za-z_:][A-Za-z0-9_.:-]*(?:[ \t\r\n]*=[ \t\r\n]*(?:[^ \t\r\n"'=<>`]+|'[^']*'|"[^"]*"))?)*[ \t\r\n]*\/?>/y;

// Tags that end the text before them. Any other tag joins what stands on either side,
// so <b>single</b>-handedly is one word.
const BLOCK_TAGS = new Set([
  "address", "article", "aside", "blockquote", "body", "caption", "center", "dd", "details", "dialog",
  "div", "dl", "dt", "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5",
  "h6", "header", "hr", "legend", "li", "main", "menu", "nav", "ol", "option", "p", "pre", "section",
  "summary", "table", "tbody", "td", "tfoot", "th", "thead", "title", "tr", "ul",
]);

/** Text of an HTML node: tags, comments and declarations removed, the text
 *  between them kept, entities decoded. An opener with no closer is text. A
 *  block tag starts a new block, and <br> is a space. */
function emitHtml(b: Builder, T: string, node: MNode, from: number, to: number): void {
  const v = node.value ?? "";
  const idx = rawIndexes(T, v, from, to);
  const n = v.length;
  const closeMissing = new Set<string>();
  const closeOf = (open: string, close: string, j: number): number => {
    if (closeMissing.has(open)) return -1;
    const p = v.indexOf(close, j + open.length);
    if (p === -1) {
      closeMissing.add(open);
      return -1;
    }
    return p + close.length;
  };
  let j = 0;
  while (j < n) {
    const c = v[j] as string;
    if (c === "<") {
      let next = -1;
      if (v.startsWith("<!--", j)) next = closeOf("<!--", "-->", j);
      else if (v.startsWith("<![CDATA[", j)) next = closeOf("<![CDATA[", "]]>", j);
      else if (v.startsWith("<?", j)) next = closeOf("<?", "?>", j);
      else if (v[j + 1] === "!" && /[A-Za-z]/.test(v[j + 2] ?? "")) next = closeOf("<!", ">", j);
      else {
        TAG.lastIndex = j;
        const m = TAG.exec(v);
        if (m !== null) {
          next = j + m[0].length;
          const name = (/[A-Za-z][A-Za-z0-9-]*/.exec(m[0]) as RegExpExecArray)[0].toLowerCase();
          if (name === "br") b.add(" ", idx[j] as number, (idx[next - 1] as number) + 1);
          else if (BLOCK_TAGS.has(name)) b.block();
        }
      }
      if (next !== -1) {
        j = next;
        continue;
      }
    } else if (c === "&") {
      const m = matchEntity(v, j, n);
      if (m !== null) {
        const dec = decodeEntity(m);
        if (dec !== null) {
          const a = idx[j] as number;
          const e = (idx[j + m.length - 1] as number) + 1;
          for (let k = 0; k < dec.length; k++) b.add(dec[k] as string, a, e);
          j += m.length;
          continue;
        }
      }
    }
    const a = idx[j] as number;
    b.add(c, a, a + 1);
    j++;
  }
}

interface Line {
  start: number;
  end: number;
}

function linesOf(T: string, from: number, to: number): Line[] {
  const out: Line[] = [];
  let s = from;
  for (;;) {
    const nl = T.indexOf("\n", s);
    if (nl === -1 || nl >= to) {
      out.push({ start: s, end: to });
      return out;
    }
    out.push({ start: s, end: nl });
    s = nl + 1;
  }
}

/** Fenced and indented code: the value's lines are the source lines less what
 *  stands in front (a quote mark, indentation); fences and info string are not text. */
function emitCode(b: Builder, T: string, node: MNode, from: number, to: number): void {
  const v = node.value ?? "";
  if (v === "") return;
  const src = linesOf(T, from, to);
  const vl = v.split("\n");
  const first = src[0] as Line;
  const fenced = src.length - vl.length >= 1 && /^[ \t]*(?:`{3,}|~{3,})/.test(T.slice(first.start, first.end));
  const off = fenced ? 1 : 0;
  for (let k = 0; k < vl.length; k++) {
    const L = vl[k] as string;
    const S = src[off + k];
    if (k > 0) {
      const p = S === undefined ? to : (src[off + k - 1] as Line).end;
      b.add("\n", p, S === undefined ? to : p + 1);
    }
    if (S === undefined) {
      for (const ch of L) b.add(ch, to, to);
      continue;
    }
    const sl = S.end - S.start;
    if (L.length <= sl && T.endsWith(L, S.end)) {
      const base = S.end - L.length;
      for (let q = 0; q < L.length; q++) b.add(L[q] as string, base + q, base + q + 1);
    } else {
      align(b, T, L, S.start, S.end, { esc: false, ent: false, nl: false });
    }
  }
}

function emitInlineCode(b: Builder, T: string, node: MNode, from: number, to: number): void {
  const v = node.value ?? "";
  let s = from;
  while (s < to && T[s] === "`") s++;
  let e = to;
  while (e > s && T[e - 1] === "`") e--;
  align(b, T, v, s, e, { esc: false, ent: false, nl: true });
}

const TEXT_OPTS: AlignOpts = { esc: true, ent: true, nl: false };

function posOf(n: MNode): [number, number] {
  const p = n.position;
  return [p?.start.offset ?? 0, p?.end.offset ?? 0];
}

function emitLinkTail(b: Builder, T: string, node: MNode, textEmpty: boolean, ownUrl: boolean): void {
  const [ns, ne] = posOf(node);
  const url = node.url ?? "";
  const title = node.title ?? "";
  if (ownUrl && title === "") return;
  if (url === "" && title === "") return;
  const kids = node.children ?? [];
  const lastKid = kids[kids.length - 1];
  const textEnd = lastKid === undefined ? ns + 1 : posOf(lastKid)[1];
  const close = T.indexOf("](", textEnd);
  let i = close !== -1 && close < ne ? close + 2 : textEnd;
  b.added(textEmpty ? "(" : " (");
  if (!ownUrl && url !== "") {
    i = align(b, T, url, i, ne, TEXT_OPTS);
    if (title !== "") b.added(" ");
  } else if (url !== "") {
    b.mute = true;
    i = align(b, T, url, i, ne, TEXT_OPTS);
    b.mute = false;
  }
  if (title !== "") align(b, T, title, i, ne, TEXT_OPTS);
  b.added(")");
}

function emitImage(b: Builder, T: string, node: MNode, reference: boolean): void {
  const [ns, ne] = posOf(node);
  const alt = node.alt ?? "";
  let i = align(b, T, alt, Math.min(ns + 2, ne), ne, TEXT_OPTS);
  if (reference) return;
  const url = node.url ?? "";
  const title = node.title ?? "";
  if (url !== "") {
    b.mute = true;
    i = align(b, T, url, i, ne, TEXT_OPTS);
    b.mute = false;
  }
  if (title !== "") {
    b.added(alt === "" ? "(" : " (");
    align(b, T, title, i, ne, TEXT_OPTS);
    b.added(")");
  }
}

function emitDefinition(b: Builder, T: string, node: MNode): void {
  const [ns, ne] = posOf(node);
  const url = node.url ?? "";
  const title = node.title ?? "";
  // Skip the label: up to the first unescaped `]`, then the colon.
  let i = ns + 1;
  while (i < ne && T[i] !== "]") i += T[i] === "\\" ? 2 : 1;
  i = Math.min(i + 2, ne);
  if (url !== "") i = align(b, T, url, i, ne, TEXT_OPTS);
  if (title !== "") {
    if (url !== "") b.added(" ");
    align(b, T, title, i, ne, TEXT_OPTS);
  }
}

const BLOCK_PARENTS = new Set(["root", "blockquote", "listItem"]);

/** Flatten the region and note where each heading stands in the result. */
export function flattenDetailed(source: string, region: Region): Flattened {
  const T = source.slice(region.start, region.end);
  const b = new Builder(region.start);
  const headings: HeadingInfo[] = [];
  const root = parse(T);
  const blockHtml = new Set<MNode>();
  type Task = MNode | (() => void);
  const stack: Task[] = [root];
  const pushKids = (n: MNode): void => {
    const kids = n.children;
    if (kids === undefined) return;
    if (BLOCK_PARENTS.has(n.type)) for (const k of kids) if (k.type === "html") blockHtml.add(k);
    for (let k = kids.length - 1; k >= 0; k--) stack.push(kids[k] as MNode);
  };
  while (stack.length > 0) {
    const t = stack.pop() as Task;
    if (typeof t === "function") {
      t();
      continue;
    }
    const node = t;
    const [ns, ne] = posOf(node);
    switch (node.type) {
      case "paragraph":
      case "tableCell":
        b.block();
        pushKids(node);
        break;
      case "heading": {
        b.block();
        const h: HeadingInfo = {
          line: region.firstLine + (node.position?.start.line ?? 1) - 1,
          depth: node.depth ?? 1,
          start: -1,
          end: -1,
        };
        headings.push(h);
        b.markHeading(h);
        stack.push(() => {
          if (h.start === -1) h.start = b.length;
          h.end = b.length;
        });
        pushKids(node);
        break;
      }
      case "text":
        align(b, T, node.value ?? "", ns, ne, TEXT_OPTS);
        break;
      case "inlineCode":
        emitInlineCode(b, T, node, ns, ne);
        break;
      case "code":
        b.block();
        emitCode(b, T, node, ns, ne);
        break;
      case "break":
        b.add("\n", ns, ne);
        break;
      case "html":
        if (blockHtml.has(node)) b.block();
        emitHtml(b, T, node, ns, ne);
        break;
      case "definition":
        b.block();
        emitDefinition(b, T, node);
        break;
      case "link": {
        const kids = node.children ?? [];
        const only = kids.length === 1 ? (kids[0] as MNode) : undefined;
        const url = node.url ?? "";
        const ownUrl =
          only !== undefined &&
          only.type === "text" &&
          url !== "" &&
          (only.value === url || "mailto:" + (only.value ?? "") === url);
        stack.push(() => emitLinkTail(b, T, node, kids.length === 0, ownUrl));
        pushKids(node);
        break;
      }
      case "image":
        emitImage(b, T, node, false);
        break;
      case "imageReference":
        emitImage(b, T, node, true);
        break;
      case "thematicBreak":
        break;
      default:
        // root, blockquote, list, listItem, table, tableRow, emphasis, strong,
        // delete, linkReference and anything unknown: descend.
        if (node.children !== undefined) pushKids(node);
        else if (typeof node.value === "string") align(b, T, node.value, ns, ne, TEXT_OPTS);
    }
  }
  const text = b.text();
  return { mapped: { text, at: b.at, end: b.end }, headings };
}

/** Markdown to the text a reader sees (DESIGN.md 4.3), with every character
 *  mapped back to the source. Only the region is parsed. */
export function flatten(source: string, region: Region): MappedText {
  return flattenDetailed(source, region).mapped;
}
