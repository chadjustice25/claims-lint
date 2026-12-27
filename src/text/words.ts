import type { Span } from "./types.js";

// Words and distance (DESIGN.md 4.7). Pure: no file access, no output.

// A letter, a decimal digit (Category Nd) or one of # + . ' _ / -, each with the marks that
// follow it. A mark belongs to the character before it and never starts a word, so an emoji
// with a variation selector adds none. A note mark or `½` is no digit.
const WORD_RUN = /(?:[\p{L}\p{Nd}#+.'_/-]\p{M}*)+/gu;
const TRIM = new Set([".", "'", "-", "/"]);

/** Every word of the text, in order. A word is a maximal run of letters, decimal digits
 *  or `# + . ' _ / -`, with leading and trailing `. ' - /` trimmed. A run that
 *  trims to nothing is not a word. */
export function words(text: string): Span[] {
  const out: Span[] = [];
  WORD_RUN.lastIndex = 0;
  for (let m = WORD_RUN.exec(text); m !== null; m = WORD_RUN.exec(text)) {
    let start = m.index;
    let end = m.index + m[0].length;
    while (start < end && TRIM.has(text[start] as string)) start++;
    while (end > start && TRIM.has(text[end - 1] as string)) end--;
    if (end > start) out.push({ start, end });
  }
  return out;
}

/** The number of words strictly between two spans: those that start at or after
 *  the end of the earlier span and end at or before the start of the later one.
 *  0 when the spans touch or overlap, whichever comes first. `ws` is `words(...)`
 *  of the text the spans are offsets into. */
export function distance(ws: Span[], a: Span, b: Span): number {
  const first = a.start <= b.start ? a : b;
  const second = first === a ? b : a;
  if (second.start <= first.end) return 0;
  // lo: first word starting at or after first.end
  let l = 0;
  let h = ws.length;
  while (l < h) {
    const mid = (l + h) >> 1;
    if ((ws[mid] as Span).start >= first.end) h = mid;
    else l = mid + 1;
  }
  const lo = l;
  // hi: first word ending after second.start
  l = lo;
  h = ws.length;
  while (l < h) {
    const mid = (l + h) >> 1;
    if ((ws[mid] as Span).end > second.start) h = mid;
    else l = mid + 1;
  }
  return Math.max(0, l - lo);
}
