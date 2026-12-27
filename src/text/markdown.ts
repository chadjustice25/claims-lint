import { fromMarkdown } from "mdast-util-from-markdown";
import type { Extension } from "mdast-util-from-markdown";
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
  label?: string;
  depth?: number;
  children?: MNode[];
  /** An image's description as inline nodes (mdast keeps only a plain string of it). */
  altChildren?: MNode[];
  /** Where the address and the title of a link or an image stand, as offsets in the parsed text. */
  urlAt?: number;
  urlEnd?: number;
  titleAt?: number;
  titleEnd?: number;
  /** The first node of a paragraph. */
  lead?: boolean;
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

/** A block of the flattened text that stands apart (a link's address and title, an image's title):
 *  [start, end) of `mapped.text`, and `link`, the index at which the link stands. */
export interface RawApart {
  start: number;
  end: number;
  link: number;
}

export interface Flattened {
  /** The text of the sentences, then each apart block after a blank line. */
  mapped: MappedText;
  headings: HeadingInfo[];
  apart: RawApart[];
}

// The parser keeps what the flattening needs of an image's description and of the places where
// addresses and titles stand; its own handlers throw them away.
type Handler = (this: { stack: MNode[]; resume(): string; data: { inReference?: boolean } }, token: { start: { offset: number }; end: { offset: number } }) => void;
const keep: { exit: Record<string, Handler> } = {
  exit: {
    label() {
      const fragment = this.stack[this.stack.length - 1] as MNode;
      const value = this.resume();
      const node = this.stack[this.stack.length - 1] as MNode;
      this.data.inReference = true;
      if (node.type === "link") node.children = fragment.children ?? [];
      else {
        node.alt = value;
        node.altChildren = fragment.children ?? [];
      }
    },
    resourceDestinationString(token) {
      const data = this.resume();
      const node = this.stack[this.stack.length - 1] as MNode;
      node.url = data;
      node.urlAt = token.start.offset;
      node.urlEnd = token.end.offset;
    },
    resourceTitleString(token) {
      const data = this.resume();
      const node = this.stack[this.stack.length - 1] as MNode;
      node.title = data;
      node.titleAt = token.start.offset;
      node.titleEnd = token.end.offset;
    },
  },
};

function parse(text: string): MNode {
  return fromMarkdown(text, {
    extensions: [gfmTable()],
    mdastExtensions: [gfmTableFromMarkdown(), keep as unknown as Extension],
  }) as unknown as MNode;
}

/** The 1-based first and last line of every fenced code block, fences included. */
export function fencedBlocks(text: string): { first: number; last: number }[] {
  const out: { first: number; last: number }[] = [];
  const stack: MNode[] = [parse(text)];
  for (let n = stack.pop(); n !== undefined; n = stack.pop()) {
    for (const k of n.children ?? []) stack.push(k);
    for (const k of n.altChildren ?? []) stack.push(k);
    const c = text[n.position?.start.offset ?? 0];
    if (n.type === "code" && (c === "`" || c === "~")) {
      out.push({ first: n.position?.start.line ?? 1, last: n.position?.end.line ?? 1 });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Entities. In Markdown text the parser decodes them (CommonMark rules); to know what a
// source entity decoded to, ask the parser once per distinct entity. In HTML a browser's
// rules hold: any number of leading zeros, and some forms need no `;`.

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

// The names a browser decodes without the `;`.
const LEGACY = new Set(
  (
    "AElig AMP Aacute Acirc Agrave Aring Atilde Auml COPY Ccedil ETH Eacute Ecirc Egrave Euml GT " +
    "Iacute Icirc Igrave Iuml LT Ntilde Oacute Ocirc Ograve Oslash Otilde Ouml QUOT REG THORN " +
    "Uacute Ucirc Ugrave Uuml Yacute aacute acirc acute aelig agrave amp aring atilde auml brvbar " +
    "ccedil cedil cent copy curren deg divide eacute ecirc egrave eth euml frac12 frac14 frac34 gt " +
    "iacute icirc iexcl igrave iquest iuml laquo lt macr micro middot nbsp not ntilde oacute ocirc " +
    "ograve ordf ordm oslash otilde ouml para plusmn pound quot raquo reg sect shy sup1 sup2 sup3 " +
    "szlig thorn times uacute ucirc ugrave uml uuml yacute yen yuml"
  ).split(" "),
);

// What a browser reads a numeric reference to U+0080 to U+009F as: the Windows-1252 character.
const C1 = [
  0x20ac, 0x81, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x8d, 0x017d,
  0x8f, 0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x9d,
  0x017e, 0x0178,
];

const NUMERIC = /&#(?:([xX])([0-9a-fA-F]+)|([0-9]+));?/y;
const NAMED = /&([A-Za-z][A-Za-z0-9]*)(;?)/y;

function numericText(hex: boolean, digits: string): string {
  const d = digits.replace(/^0+/, "");
  const max = hex ? 6 : 7;
  let cp = d.length === 0 ? 0 : d.length > max ? 0x110000 : parseInt(d, hex ? 16 : 10);
  if (cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) cp = 0xfffd;
  else if (cp >= 0x80 && cp <= 0x9f) cp = C1[cp - 0x80] as number;
  return String.fromCodePoint(cp);
}

/** The character reference at v[j] (a `&`) as a browser reads it in HTML text, or null. */
function htmlEntityAt(v: string, j: number): { len: number; text: string } | null {
  if (v[j + 1] === "#") {
    NUMERIC.lastIndex = j;
    const m = NUMERIC.exec(v);
    if (m === null) return null;
    return { len: m[0].length, text: numericText(m[1] !== undefined, (m[2] ?? m[3]) as string) };
  }
  NAMED.lastIndex = j;
  const m = NAMED.exec(v);
  if (m === null) return null;
  const name = m[1] as string;
  if (m[2] === ";") {
    const dec = decodeEntity(`&${name};`);
    if (dec !== null) return { len: name.length + 2, text: dec };
  }
  for (let k = name.length; k >= 2; k--) {
    const p = name.slice(0, k);
    if (!LEGACY.has(p)) continue;
    const dec = decodeEntity(`&${p};`);
    if (dec !== null) return { len: k + 1, text: dec };
  }
  return null;
}

function isAsciiPunct(c: string | undefined): boolean {
  if (c === undefined) return false;
  const n = c.charCodeAt(0);
  return (n >= 33 && n <= 47) || (n >= 58 && n <= 64) || (n >= 91 && n <= 96) || (n >= 123 && n <= 126);
}

// A note mark that a markup writes as a character (DESIGN.md 4.3).
const SUPERSCRIPT = "\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079";
function superscript(body: string): string {
  const u = body.toUpperCase();
  if (u === "TM") return "\u2122";
  if (u === "SM") return "\u2120";
  let out = "";
  for (const d of body) out += SUPERSCRIPT[Number(d)] as string;
  return out;
}

// ---------------------------------------------------------------------------
// The output under construction. Offsets given to it are indexes into the
// region's text; it stores offsets in the source.

interface Range {
  start: number;
  end: number;
}

/** The index of the range that holds `off`, or -1. `ranges` is sorted and disjoint. */
function rangeAt(ranges: Range[], off: number): number {
  let lo = 0;
  let hi = ranges.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((ranges[mid] as Range).end <= off) lo = mid + 1;
    else hi = mid;
  }
  return lo < ranges.length && (ranges[lo] as Range).start <= off ? lo : -1;
}

class Builder {
  private parts: string[] = [];
  readonly at: number[] = [];
  readonly end: number[] = [];
  private lastAt: number;
  private last: number;
  private pending = false;
  private marks: HeadingInfo[] = [];
  /** No character but white space since the last line break. */
  private lineBlank = true;
  /** Markup was removed on this line. */
  private removedOnLine = false;
  length = 0;
  mute = false;

  constructor(
    private readonly base: number,
    /** Comments that a reader does not see, as sorted offsets in the region. */
    private readonly hidden: Range[] = [],
  ) {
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

  /** Markup that shows nothing was removed here. A line that holds nothing else makes no blank line. */
  markRemoved(): void {
    this.removedOnLine = true;
  }

  /** The index in the result at which the next character will stand. */
  position(): number {
    return this.length + (this.pending && this.length > 0 ? 2 : 0);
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
      const c = s[k] as string;
      this.parts.push(c);
      const aa = Math.max(a, this.lastAt);
      this.at.push(aa);
      const ee = Math.max(e, aa);
      this.end.push(ee);
      this.lastAt = aa;
      this.last = ee;
      this.length++;
      if (c === "\n") {
        this.lineBlank = true;
        this.removedOnLine = false;
      } else if (c !== " " && c !== "\t") this.lineBlank = false;
    }
  }

  /** One character of the result, from region offsets [a, e). */
  add(ch: string, a: number, e: number): void {
    if (this.mute) return;
    if (this.hidden.length > 0 && rangeAt(this.hidden, a) !== -1) return;
    if (ch === "\n" && this.removedOnLine && this.lineBlank) return;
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

  /** The text written from index `from` on. */
  sliceText(from: number): string {
    return this.parts.slice(from).join("");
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
const SUP_BODY = /([0-9]+|TM|SM)<\/sup[ \t\r\n]*>/iy;

// Tags that end the text before them. Any other tag joins what stands on either side,
// so <b>single</b>-handedly is one word.
const BLOCK_TAGS = new Set([
  "address", "article", "aside", "blockquote", "body", "caption", "center", "dd", "details", "dialog",
  "div", "dl", "dt", "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5",
  "h6", "header", "hr", "legend", "li", "main", "menu", "nav", "ol", "option", "p", "pre", "section",
  "summary", "table", "tbody", "td", "tfoot", "th", "thead", "title", "tr", "ul",
]);

/** Text of an HTML node: tags, comments and declarations removed, the text
 *  between them kept, entities decoded as a browser does. An opener with no closer is text. A
 *  block tag starts a new block, and <br> is a space. `comments` maps the offset of each comment
 *  that is closed, in this node or after it, to where it ends. */
function emitHtml(
  b: Builder,
  T: string,
  node: MNode,
  from: number,
  to: number,
  comments: Map<number, number>,
): void {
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
      if (v.startsWith("<!--", j)) {
        const e = comments.get(idx[j] as number);
        if (e !== undefined) {
          b.markRemoved();
          next = j + 4;
          while (next < n && (idx[next] as number) < e) next++;
        }
      } else if (v.startsWith("<![CDATA[", j)) {
        next = closeOf("<![CDATA[", "]]>", j);
        if (next !== -1) b.markRemoved();
      } else if (v.startsWith("<?", j)) {
        next = closeOf("<?", "?>", j);
        if (next !== -1) b.markRemoved();
      } else if (v[j + 1] === "!" && /[A-Za-z]/.test(v[j + 2] ?? "")) {
        next = closeOf("<!", ">", j);
        if (next !== -1) b.markRemoved();
      } else {
        TAG.lastIndex = j;
        const m = TAG.exec(v);
        if (m !== null) {
          next = j + m[0].length;
          const name = (/[A-Za-z][A-Za-z0-9-]*/.exec(m[0]) as RegExpExecArray)[0].toLowerCase();
          if (name === "br") b.add(" ", idx[j] as number, (idx[next - 1] as number) + 1);
          else if (BLOCK_TAGS.has(name)) b.block();
          else {
            b.markRemoved();
            if (name === "sup" && m[0][1] !== "/") {
              // <sup>2</sup>, <sup>TM</sup>: a note mark.
              SUP_BODY.lastIndex = next;
              const s = SUP_BODY.exec(v);
              if (s !== null) {
                const e = (idx[next + s[0].length - 1] as number) + 1;
                for (const ch of superscript(s[1] as string)) b.add(ch, idx[j] as number, e);
                next += s[0].length;
              }
            }
          }
        }
      }
      if (next !== -1) {
        j = next;
        continue;
      }
    } else if (c === "&") {
      const e = htmlEntityAt(v, j);
      if (e !== null) {
        const a = idx[j] as number;
        const z = (idx[j + e.len - 1] as number) + 1;
        for (let k = 0; k < e.text.length; k++) b.add(e.text[k] as string, a, z);
        j += e.len;
        continue;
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
 *  stands in front (a quote mark, indentation, a tab the parser took part of); fences and
 *  info string are not text. */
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
    // The line ends with the same characters as the source line; what stands before them
    // came from the indentation (a tab that the parser took part of gives spaces).
    let same = 0;
    while (same < L.length && same < S.end - S.start && L[L.length - 1 - same] === T[S.end - 1 - same]) same++;
    const lead = L.length - same;
    const lump = Math.max(S.start, S.end - same - 1);
    for (let q = 0; q < lead; q++) b.add(L[q] as string, lump, lump + 1);
    for (let q = lead; q < L.length; q++) {
      const at = S.end - L.length + q;
      b.add(L[q] as string, at, at + 1);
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
const FOOTNOTE_REFERENCE = /\[\^([0-9]+)\]/g;

function posOf(n: MNode): [number, number] {
  const p = n.position;
  return [p?.start.offset ?? 0, p?.end.offset ?? 0];
}

/** Text, in which a footnote reference with a number for its label reads as a superscript. A
 *  `[^1]:` that starts a paragraph is the label of a footnote definition, not text. */
function emitText(b: Builder, T: string, node: MNode, ns: number, ne: number): void {
  const v = node.value ?? "";
  let i = ns;
  let last = 0;
  FOOTNOTE_REFERENCE.lastIndex = 0;
  for (let m = FOOTNOTE_REFERENCE.exec(v); m !== null; m = FOOTNOTE_REFERENCE.exec(v)) {
    i = align(b, T, v.slice(last, m.index), i, ne, TEXT_OPTS);
    const from = i;
    b.mute = true;
    i = align(b, T, m[0], i, ne, TEXT_OPTS);
    b.mute = false;
    const label = v[m.index + m[0].length] === ":" && ((m.index === 0 && node.lead === true) || v[m.index - 1] === "\n");
    if (!label) for (const ch of superscript(m[1] as string)) b.add(ch, from, i);
    last = m.index + m[0].length;
  }
  align(b, T, v.slice(last), i, ne, TEXT_OPTS);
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

/** The text of a footnote definition that the parser took for a link definition, as a tree
 *  of its own whose positions are those of `T`. */
function footnoteText(T: string, node: MNode): MNode | undefined {
  if (node.type !== "definition" || !(node.label ?? "").startsWith("^")) return undefined;
  const [ns, ne] = posOf(node);
  let i = ns + 1;
  while (i < ne && T[i] !== "]") i += T[i] === "\\" ? 2 : 1;
  i = Math.min(i + 2, ne);
  const root = parse(T.slice(i, ne));
  let line = 0;
  for (let k = 0; k < i; k++) if (T[k] === "\n") line++;
  const stack: MNode[] = [root];
  for (let n = stack.pop(); n !== undefined; n = stack.pop()) {
    const p = n.position;
    if (p !== undefined) {
      if (p.start.offset !== undefined) p.start.offset += i;
      if (p.end.offset !== undefined) p.end.offset += i;
      p.start.line += line;
      p.end.line += line;
    }
    for (const k of n.children ?? []) stack.push(k);
    for (const k of n.altChildren ?? []) stack.push(k);
    for (const key of ["urlAt", "urlEnd", "titleAt", "titleEnd"] as const) {
      if (n[key] !== undefined) n[key] += i;
    }
  }
  return root;
}

const BLOCK_PARENTS = new Set(["root", "blockquote", "listItem"]);

/** The comments that a reader does not see: each `<!--` in HTML that has a `-->` after it outside
 *  code, however many blank lines or blocks lie between (DESIGN.md 4.3). `<!-->` and `<!--->` are
 *  whole comments. Sorted, disjoint offsets in the text. */
function findComments(T: string, html: MNode[], code: Range[]): Range[] {
  const out: Range[] = [];
  const sorted = [...html].sort((x, y) => posOf(x)[0] - posOf(y)[0]);
  let covered = 0;
  let nothingAfter = Infinity; // no closer outside code from here on
  const codeEnd = (p: number): number => {
    const k = rangeAt(code, p);
    return k === -1 ? -1 : (code[k] as Range).end;
  };
  const closer = (from: number): number => {
    let f = from;
    for (;;) {
      if (f >= nothingAfter) return -1;
      const p = T.indexOf("-->", f);
      if (p === -1) {
        nothingAfter = Math.min(nothingAfter, from);
        return -1;
      }
      const ce = codeEnd(p);
      if (ce === -1) return p;
      f = ce;
    }
  };
  for (const node of sorted) {
    const v = node.value ?? "";
    let j = v.indexOf("<!--");
    if (j === -1) continue;
    const [ns, ne] = posOf(node);
    const idx = rawIndexes(T, v, ns, ne);
    for (; j !== -1; j = v.indexOf("<!--", j + 4)) {
      const o = idx[j] as number;
      if (o < covered || T.startsWith("<!--", o) === false) continue;
      let end: number;
      if (T.startsWith("<!-->", o)) end = o + 5;
      else if (T.startsWith("<!--->", o)) end = o + 6;
      else {
        const p = closer(o + 4);
        if (p === -1) continue;
        end = p + 3;
      }
      out.push({ start: o, end });
      covered = end;
    }
  }
  return out;
}

interface PendingBlock {
  order: number;
  link: number;
  b: Builder;
}

/** Flatten the region and note where each heading and each apart block stands in the result. */
export function flattenDetailed(source: string, region: Region): Flattened {
  const T = source.slice(region.start, region.end);
  const root = parse(T);
  const headings: HeadingInfo[] = [];

  // What the text holds that decides how it is read: code, HTML, footnote definitions.
  const html: MNode[] = [];
  const code: Range[] = [];
  const sub = new Map<MNode, MNode>();
  {
    const stack: MNode[] = [root];
    for (let n = stack.pop(); n !== undefined; n = stack.pop()) {
      const [ns, ne] = posOf(n);
      if (n.type === "html") html.push(n);
      else if (n.type === "code" || n.type === "inlineCode") code.push({ start: ns, end: ne });
      const fn = footnoteText(T, n);
      if (fn !== undefined) {
        sub.set(n, fn);
        stack.push(fn);
      }
      for (const k of n.children ?? []) stack.push(k);
      for (const k of n.altChildren ?? []) stack.push(k);
    }
  }
  code.sort((x, y) => x.start - y.start);
  const comments = findComments(T, html, code);
  const commentEnd = new Map<number, number>();
  for (const c of comments) commentEnd.set(c.start, c.end);
  const b = new Builder(region.start, comments);
  const blocks: PendingBlock[] = [];

  const blockHtml = new Set<MNode>();
  type Task = MNode | (() => void);
  const stack: Task[] = [root];
  const pushKids = (n: MNode): void => {
    const given = n.type === "image" || n.type === "imageReference" ? n.altChildren : n.children;
    if (given === undefined) return;
    // <sup>2</sup> as three nodes: one note mark.
    const kids: MNode[] = [];
    for (let k = 0; k < given.length; k++) {
      const x = given[k] as MNode;
      const y = given[k + 1];
      const z = given[k + 2];
      if (
        y !== undefined &&
        z !== undefined &&
        x.type === "html" &&
        /^<sup(?:[ \t\r\n][^>]*)?>$/i.test(x.value ?? "") &&
        y.type === "text" &&
        /^(?:[0-9]+|TM|SM)$/i.test(y.value ?? "") &&
        z.type === "html" &&
        /^<\/sup[ \t\r\n]*>$/i.test(z.value ?? "")
      ) {
        kids.push({
          type: "note",
          value: superscript(y.value as string),
          position: { start: { line: 1, offset: posOf(x)[0] }, end: { line: 1, offset: posOf(z)[1] } },
        });
        k += 2;
      } else kids.push(x);
    }
    if (BLOCK_PARENTS.has(n.type)) for (const k of kids) if (k.type === "html") blockHtml.add(k);
    if (n.type === "paragraph" && kids[0] !== undefined) kids[0].lead = true;
    for (let k = kids.length - 1; k >= 0; k--) stack.push(kids[k] as MNode);
  };

  // Inside an image's description, only the text of a link reaches a reader.
  let inImage = 0;

  const finishLink = (node: MNode, startIdx: number): void => {
    if (inImage > 0) return;
    const [ns, ne] = posOf(node);
    const url = node.url ?? "";
    const title = node.title ?? "";
    const label = b.sliceText(startIdx);
    // A link whose text is its own address, formatted or not, is checked once.
    const own = url !== "" && (label === url || "mailto:" + label === url);
    const withUrl = url !== "" && !own;
    if (!withUrl && title === "") return;
    const blk = new Builder(region.start, comments);
    let i = node.urlAt ?? -1;
    if (i === -1) {
      const kids = node.children ?? [];
      const lastKid = kids[kids.length - 1];
      const textEnd = lastKid === undefined ? ns + 1 : posOf(lastKid)[1];
      const close = T.indexOf("](", textEnd);
      i = close !== -1 && close < ne ? close + 2 : textEnd;
    }
    if (withUrl) i = align(blk, T, url, i, node.urlEnd ?? ne, TEXT_OPTS);
    if (title !== "") {
      if (withUrl) blk.added(" ");
      align(blk, T, title, node.titleAt ?? i, node.titleEnd ?? ne, TEXT_OPTS);
    }
    blocks.push({ order: ns, link: startIdx, b: blk });
  };

  const finishImage = (node: MNode, startIdx: number): void => {
    inImage--;
    if (inImage > 0) return;
    const title = node.title ?? "";
    if (node.type !== "image" || title === "" || node.titleAt === undefined) return;
    const blk = new Builder(region.start, comments);
    align(blk, T, title, node.titleAt, node.titleEnd ?? posOf(node)[1], TEXT_OPTS);
    blocks.push({ order: posOf(node)[0], link: startIdx, b: blk });
  };

  while (stack.length > 0) {
    const t = stack.pop() as Task;
    if (typeof t === "function") {
      t();
      continue;
    }
    const node = t;
    const [ns, ne] = posOf(node);
    // Inside a comment that began earlier, a node is not seen at all, and one that begins there
    // goes on from what stands before it: removing a comment makes no blank line.
    const ci = node.type === "root" ? -1 : rangeAt(comments, ns);
    const c = ci === -1 ? undefined : (comments[ci] as Range);
    if (c !== undefined && c.start < ns && c.end >= ne) continue;
    const joined = c !== undefined && c.start < ns;
    const block = (): void => {
      if (!joined) b.block();
    };
    switch (node.type) {
      case "paragraph":
      case "tableCell":
        block();
        pushKids(node);
        break;
      case "heading": {
        block();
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
        emitText(b, T, node, ns, ne);
        break;
      case "inlineCode":
        emitInlineCode(b, T, node, ns, ne);
        break;
      case "code":
        block();
        emitCode(b, T, node, ns, ne);
        break;
      case "break":
        b.add("\n", ns, ne);
        break;
      case "html":
        if (blockHtml.has(node)) block();
        emitHtml(b, T, node, ns, ne, commentEnd);
        break;
      case "note":
        for (const ch of node.value ?? "") b.add(ch, ns, ne);
        break;
      case "definition": {
        const fn = sub.get(node);
        if (fn !== undefined) {
          stack.push(fn);
          break;
        }
        block();
        emitDefinition(b, T, node);
        break;
      }
      case "link": {
        const startIdx = b.position();
        stack.push(() => finishLink(node, startIdx));
        pushKids(node);
        break;
      }
      case "linkReference": {
        if (/^\^[0-9]+$/.test(node.label ?? "")) {
          for (const ch of superscript((node.label as string).slice(1))) b.add(ch, ns, ne);
          break;
        }
        pushKids(node);
        break;
      }
      case "image":
      case "imageReference": {
        const startIdx = b.position();
        inImage++;
        stack.push(() => finishImage(node, startIdx));
        if (node.altChildren !== undefined) pushKids(node);
        else align(b, T, node.alt ?? "", Math.min(ns + 2, ne), ne, TEXT_OPTS);
        break;
      }
      case "thematicBreak":
        break;
      default:
        // root, blockquote, list, listItem, table, tableRow, emphasis, strong,
        // delete and anything unknown: descend.
        if (node.children !== undefined) pushKids(node);
        else if (typeof node.value === "string") align(b, T, node.value, ns, ne, TEXT_OPTS);
    }
  }

  // The sentences first, then each apart block in the order its link stands in the source.
  const text: string[] = [b.text()];
  const at = [...b.at];
  const end = [...b.end];
  const apart: RawApart[] = [];
  blocks.sort((x, y) => x.order - y.order);
  for (const blk of blocks) {
    if (blk.b.length === 0) continue;
    if (at.length > 0) {
      const e = end[end.length - 1] as number;
      text.push("\n\n");
      at.push(e, e);
      end.push(e, e);
    }
    const start = at.length;
    text.push(blk.b.text());
    for (let k = 0; k < blk.b.length; k++) {
      at.push(blk.b.at[k] as number);
      end.push(blk.b.end[k] as number);
    }
    apart.push({ start, end: at.length, link: blk.link });
  }
  return { mapped: { text: text.join(""), at, end }, headings, apart };
}

/** Markdown to the text a reader sees (DESIGN.md 4.3), with every character
 *  mapped back to the source, and each apart block after the sentences. Only the region is
 *  parsed. */
export function flatten(source: string, region: Region): MappedText {
  return flattenDetailed(source, region).mapped;
}
