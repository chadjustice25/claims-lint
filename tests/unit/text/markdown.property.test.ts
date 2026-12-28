import { describe, expect, it } from "vitest";
import { flatten, flattenDetailed } from "../../../src/text/markdown.js";
import { isNoteMark, mapped, normalize } from "../../../src/text/normalize.js";
import { regionText } from "../../../src/text/region.js";
import { problems } from "./mdhelp.js";
import { limitMs } from "../../speed.js";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PIECES = [
  "alpha", "Beta2", "gamma delta", "word", " ", " ", " ", "\n", "\n\n", "  \n", "\\\n",
  "*em*", "**strong**", "_u_", "__s__", "un*bel*ievable",
  "[link text](http://x.example/p?q=1 \"Ti\")", "[a](<u v> 'T')", "<https://auto.example/a>", "[https://s.example](https://s.example)",
  "![img alt *x*](pic.png \"Pt\")", "[ref text][r1]", "[r1]", "\n\n[r1]: http://r.example/x 'RT'\n\n",
  "&mdash;", "&amp;", "&shy;", "&#8203;", "&#x41;", "&copy;", "&NotEqualTilde;", "&bogus;", "&",
  "\\*", "\\_", "\\[", "\\\\", "\\|",
  "\n\n| h1 | h two |\n|---|---|\n| c \\| d | e &amp; f |\n\n", "| ", " |",
  "> ", "> > ", ">\n", "- ", "1. ", "   ", "\t", "    ", "\n- item\n  cont\n",
  "`code`", "``a`b``", "\n```js\ncode line\n  more\n```\n", "\n~~~\ntilde\n~~~\n", "\n\n    indented code\n\n",
  "[w](x \"T\")-class", "![a [l](u) b](i \"IT\")", "[**f**](f)", "[^1]", "\n\n[^1]: **fn** text\n\n", "<sup>2</sup>", "<sup>TM</sup>", "²", "™", "<!--\n\n", "-->", "&#00099", "&amp",
  "<b>", "</b>", "<i class=\"q\">", "<!-- c -->", "<!--\nmulti\n-->", "<div>\n", "</div>\n", "\n<p>block &amp; text</p>\n", "<", "<3", "<!-- open",
  "# ", "\n# Head\n", "\nSetext\n===\n", "\n---\n", "#", "=", "-", "!", "[", "]", "(", ")", "é", "日本", "\u00a0",
];

function doc(rnd: () => number): string {
  const n = 1 + Math.floor(rnd() * 30);
  let s = "";
  for (let i = 0; i < n; i++) s += PIECES[Math.floor(rnd() * PIECES.length)] as string;
  return s;
}

describe("flatten: property test with a fixed seed", () => {
  it("keeps at non-decreasing, inside the region, and every letter or digit at its source character", () => {
    const rnd = mulberry32(20261226);
    const t0 = performance.now();
    const bad: string[] = [];
    for (let k = 0; k < 2000; k++) {
      const d = doc(rnd);
      // The document stands inside a larger file, so offsets are not the document's own.
      const src = "pre\n" + d + "\npost";
      const region = { start: 4, end: 4 + d.length, firstLine: 2, lastLine: 2 + d.split("\n").length - 1 };
      const f = flattenDetailed(src, region);
      const m = f.mapped;
      const p = problems(m, region, f.apart);
      for (let i = 0; i < m.text.length && p.length === 0; i++) {
        const ch = m.text[i] as string;
        if (!/[\p{L}\p{N}]/u.test(ch)) continue;
        const a = m.at[i] as number;
        const piece = src.slice(a, m.end[i] as number);
        if (piece.length > 1 && piece[0] === "&") continue; // from an entity
        if (isNoteMark(ch)) continue; // from <sup>2</sup> or [^1]
        if (src[a] !== ch) p.push(`letter ${JSON.stringify(ch)} at ${i} came from ${JSON.stringify(src[a])}`);
      }
      // The result is the input of normalisation: that must accept empty ranges.
      const n = normalize(m);
      if (n.at.length !== n.text.length) p.push("normalised map length");
      // The same promises hold for what the rules see: the sentences and each block of `apart`.
      const rt = regionText(src, region, "md");
      for (const q of problems(rt.mapped, region, rt.apart)) p.push(`normalised: ${q}`);
      if (p.length > 0) bad.push(`${JSON.stringify(d)}: ${p[0]}`);
      if (bad.length >= 5) break;
    }
    expect(bad).toEqual([]);
    expect(performance.now() - t0).toBeLessThan(limitMs(5000));
  });

  it("flattening the same document twice gives the same value", () => {
    const rnd = mulberry32(7);
    for (let k = 0; k < 50; k++) {
      const d = doc(rnd);
      const r = { start: 0, end: d.length, firstLine: 1, lastLine: 1 };
      expect(flatten(d, r)).toEqual(flatten(d, r));
    }
  });

  it("an identity map normalises as before", () => {
    expect(normalize(mapped("ab")).text).toBe("ab");
  });
});
