import { flatten } from "../../../src/text/markdown.js";
import type { Region } from "../../../src/text/scope.js";
import type { MappedText } from "../../../src/text/types.js";

/** The region that is the whole text, as a file without front matter or markers has it. */
export function whole(src: string): Region {
  return { start: 0, end: src.length, firstLine: 1, lastLine: src.split("\n").length };
}

export function flat(src: string): MappedText {
  return flatten(src, whole(src));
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
 *  and the arrays match the text. */
export function problems(m: MappedText, region: Region): string[] {
  const out: string[] = [];
  if (m.at.length !== m.text.length || m.end.length !== m.text.length) out.push("array length");
  let prev = region.start;
  for (let i = 0; i < m.text.length; i++) {
    const a = m.at[i] as number;
    const e = m.end[i] as number;
    if (a < prev) out.push(`at decreases at ${i}`);
    if (e < a) out.push(`end before at at ${i}`);
    if (a < region.start || e > region.end) out.push(`outside the region at ${i}`);
    prev = a;
  }
  return out;
}
