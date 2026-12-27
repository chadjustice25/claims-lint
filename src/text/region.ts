import type { Format } from "../rules/schema.js";
import { flattenDetailed } from "./markdown.js";
import type { HeadingInfo } from "./markdown.js";
import { normalize, normalizeMarked } from "./normalize.js";
import type { Region } from "./scope.js";
import type { Apart, MappedText } from "./types.js";

// One region of a file as the rules see it (DESIGN.md 4.1 to 4.3): the text a reader sees,
// normalised, with every character mapped back to the source. Pure: no file access, no output.

export interface RegionText {
  /** Normalised. The sentences come first; each apart block follows after a blank line. */
  mapped: MappedText;
  /** The blocks that stand apart, in order of `start`. Empty for a `.txt` file. */
  apart: Apart[];
  /** Where each heading's text stands in `mapped.text`. Empty for a `.txt` file. */
  headings: HeadingInfo[];
}

/** Read a region: for `.md`, flattened as DESIGN.md 4.3 says, then normalised (4.2); for `.txt`,
 *  its characters, normalised. */
export function regionText(source: string, region: Region, format: Format): RegionText {
  if (format !== "md") {
    const n = region.end - region.start;
    const at = new Array<number>(n);
    const end = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      at[i] = region.start + i;
      end[i] = region.start + i + 1;
    }
    const m = normalize({ text: source.slice(region.start, region.end), at, end });
    return { mapped: m, apart: [], headings: [] };
  }
  const f = flattenDetailed(source, region);
  const marks: number[] = [];
  for (const a of f.apart) marks.push(a.start, a.end, a.link);
  for (const h of f.headings) marks.push(h.start, h.end);
  const r = normalizeMarked(f.mapped, marks);
  const apart: Apart[] = [];
  let k = 0;
  for (const _ of f.apart) {
    const start = r.marks[k] as number;
    const end = r.marks[k + 1] as number;
    const link = r.marks[k + 2] as number;
    k += 3;
    if (end > start) apart.push({ start, end, link });
  }
  const headings = f.headings.map((h) => {
    const start = r.marks[k] as number;
    const end = r.marks[k + 1] as number;
    k += 2;
    return { line: h.line, depth: h.depth, start, end };
  });
  return { mapped: r.m, apart, headings };
}
