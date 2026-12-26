// Bytes to text (DESIGN.md 4.1). Pure: no file access, no output.

export type DecodeResult = { ok: true; text: string } | { ok: false; byte: number };

/** Offset of the first byte that starts an invalid UTF-8 sequence, or -1.
 *  Follows the WHATWG table: no overlong forms, no surrogates, nothing above U+10FFFF. */
function firstInvalidByte(b: Uint8Array): number {
  const n = b.length;
  let i = 0;
  while (i < n) {
    const c = b[i] as number;
    if (c < 0x80) {
      i++;
      continue;
    }
    let need: number;
    let lo = 0x80;
    let hi = 0xbf;
    if (c >= 0xc2 && c <= 0xdf) need = 1;
    else if (c >= 0xe0 && c <= 0xef) {
      need = 2;
      if (c === 0xe0) lo = 0xa0;
      else if (c === 0xed) hi = 0x9f;
    } else if (c >= 0xf0 && c <= 0xf4) {
      need = 3;
      if (c === 0xf0) lo = 0x90;
      else if (c === 0xf4) hi = 0x8f;
    } else return i;
    for (let k = 1; k <= need; k++) {
      const d = b[i + k];
      if (d === undefined) return i;
      if (k === 1 ? d < lo || d > hi : d < 0x80 || d > 0xbf) return i;
    }
    i += need + 1;
  }
  return -1;
}

/** Decode a file's bytes. Invalid UTF-8 and NUL bytes are not ok; `byte` is the
 *  0-based offset of the first bad byte (where a bad sequence starts). A leading
 *  BOM is dropped; CRLF and a lone CR become LF. */
export function decodeText(bytes: Uint8Array): DecodeResult {
  let text: string | null;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    text = null;
  }
  const nul = bytes.indexOf(0);
  if (text === null) {
    const bad = firstInvalidByte(bytes);
    const first = nul !== -1 && (bad === -1 || nul < bad) ? nul : bad;
    return { ok: false, byte: first === -1 ? 0 : first };
  }
  if (nul !== -1) return { ok: false, byte: nul };
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return { ok: true, text: text.replace(/\r\n?/g, "\n") };
}

// positionAt is called once per finding; the line index of the last source is kept.
let cachedSource: string | null = null;
let cachedStarts: number[] = [];

function lineStarts(source: string): number[] {
  if (cachedSource === source) return cachedStarts;
  const starts = [0];
  const re = /\r\n?|\n/g;
  for (let m = re.exec(source); m !== null; m = re.exec(source)) {
    starts.push(m.index + m[0].length);
  }
  cachedSource = source;
  cachedStarts = starts;
  return starts;
}

/** 1-based line and column of a UTF-16 offset in the source. A column counts
 *  Unicode code points, so a character outside the BMP is one column. CRLF, LF
 *  and a lone CR each end a line. */
export function positionAt(source: string, offset: number): { line: number; col: number } {
  const starts = lineStarts(source);
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((starts[mid] as number) <= offset) lo = mid;
    else hi = mid - 1;
  }
  const from = starts[lo] as number;
  let col = 1;
  for (let i = from; i < offset && i < source.length; i++) {
    const c = source.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < offset) {
      const d = source.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) i++;
    }
    col++;
  }
  return { line: lo + 1, col };
}
