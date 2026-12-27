import { flatten, flattenDetailed } from "../../../src/text/markdown.js";
import type { Flattened } from "../../../src/text/markdown.js";
import { regionText } from "../../../src/text/region.js";
import type { RegionText } from "../../../src/text/region.js";
import type { Region } from "../../../src/text/scope.js";
import type { MappedText, Span } from "../../../src/text/types.js";

/** The region that is the whole text, as a file without front matter or markers has it. */
export function whole(src: string): Region {
  return { start: 0, end: src.length, firstLine: 1, lastLine: src.split("\n").length };
}

export function flat(src: string): MappedText {
  return flatten(src, whole(src));
}

/** The flattened text with the blocks that stand apart. */
export function flatD(src: string): Flattened {
  return flattenDetailed(src, whole(src));
}

/** What the rules see of a whole `.md` text: flattened, normalised, with its apart blocks. */
export function seen(src: string): RegionText {
  return regionText(src, whole(src), "md");
}

/** The text of each apart block of a region's text. */
export function aparts(r: RegionText): string[] {
  return r.apart.map((a) => r.mapped.text.slice(a.start, a.end));
}

/** Every character of the result whose source piece is not the character itself,
 *  with the piece (empty for a character the flattening added). */
export function diffs(src: string, m: MappedText): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i < m.text.length; i++) {
    const piece = src.slice(m.at[i] as number, m.end[i] as number);
    if (piece !== m.text[i]) out.push([m.text[i] as string, piece]);
  }
  return out;
}

/** Problems with a map: empty when `at` never decreases, nothing leaves the region
 *  and the arrays match the text. The offsets are in order within the sentences and within
 *  each block of `apart`, not across them. */
export function problems(m: MappedText, region: Region, apart: Span[] = []): string[] {
  const out: string[] = [];
  if (m.at.length !== m.text.length || m.end.length !== m.text.length) out.push("array length");
  let prev = region.start;
  let k = 0;
  let before = -1;
  for (const a of apart) {
    if (a.start < before || a.end < a.start || a.end > m.text.length) out.push(`apart block out of order at ${a.start}`);
    before = a.end;
  }
  for (let i = 0; i < m.text.length; i++) {
    if (k < apart.length && (apart[k] as Span).start === i) prev = region.start;
    while (k < apart.length && (apart[k] as Span).end <= i) k++;
    const a = m.at[i] as number;
    const e = m.end[i] as number;
    if (a < prev) out.push(`at decreases at ${i}`);
    if (e < a) out.push(`end before at at ${i}`);
    if (a < region.start || e > region.end) out.push(`outside the region at ${i}`);
    prev = a;
  }
  return out;
}
