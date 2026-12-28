import { describe, expect, it } from "vitest";
import { selectLines } from "../../../src/text/lines.js";
import { flatten, flattenDetailed } from "../../../src/text/markdown.js";
import { regionText } from "../../../src/text/region.js";
import { findScope } from "../../../src/text/scope.js";
import { problems, whole } from "./mdhelp.js";
import { limitMs } from "../../speed.js";

const LIMIT_MS = limitMs(2000);

function timed<T>(f: () => T): { value: T; ms: number } {
  const t = performance.now();
  const value = f();
  return { value, ms: performance.now() - t };
}

const SELECTORS = ["dated", "top_block", { section: "h" }] as const;

describe("worst cases: none throws, each takes under 2 seconds", () => {
  const unit = ["[", "*a ", "> ", "&amp;", "<!-- ", "| ", "\\*", "<b>", " ", "[a](b \"c\") ", "![a [b](c) d](e \"f\") ", "<!--\n\n", "<div><!--\n\n", "<sup>2</sup>", "[^1]"];
  for (const u of unit) {
    it(`20,000 characters of ${JSON.stringify(u)}`, () => {
      const src = u.repeat(Math.ceil(20000 / u.length)).slice(0, 20000);
      const region = whole(src);
      const a = timed(() => flattenDetailed(src, region));
      expect(problems(a.value.mapped, region, a.value.apart)).toEqual([]);
      expect(a.ms).toBeLessThan(LIMIT_MS);
      const n = timed(() => regionText(src, region, "md"));
      expect(problems(n.value.mapped, region, n.value.apart)).toEqual([]);
      expect(n.ms).toBeLessThan(LIMIT_MS);
      const b = timed(() => selectLines(src, region, "md", [...SELECTORS]));
      expect(b.ms).toBeLessThan(LIMIT_MS);
      const c = timed(() => findScope(src, { format: "md", mode: "auto", requireMarkers: false }));
      expect(c.ms).toBeLessThan(LIMIT_MS);
      // The same text on separate lines, as a file would hold it.
      const lines = (u + "\n").repeat(Math.ceil(20000 / (u.length + 1)));
      const d = timed(() => flatten(lines, whole(lines)));
      expect(d.ms).toBeLessThan(LIMIT_MS);
      const e = timed(() => selectLines(lines, whole(lines), "txt", [...SELECTORS]));
      expect(e.ms).toBeLessThan(LIMIT_MS);
    });
  }

  it("5,000 nested quotes", () => {
    const src = "> ".repeat(5000) + "deep words";
    const region = whole(src);
    const a = timed(() => flatten(src, region));
    expect(a.value.text).toBe("deep words");
    expect(problems(a.value, region)).toEqual([]);
    expect(a.ms).toBeLessThan(LIMIT_MS);
    const nested = ">".repeat(5000) + " x\n" + "> ".repeat(5000) + "y";
    expect(timed(() => flatten(nested, whole(nested))).ms).toBeLessThan(LIMIT_MS);
  });

  it("T-MD-02: 20,000 links, each with an address and a title, in one paragraph and one to a line", () => {
    const one = "[a](http://x.example/p \"t\") ".repeat(20000);
    const a = timed(() => regionText(one, whole(one), "md"));
    expect(a.value.apart).toHaveLength(20000);
    expect(problems(a.value.mapped, whole(one), a.value.apart)).toEqual([]);
    expect(a.ms).toBeLessThan(LIMIT_MS);
    const many = "[a](http://x.example/p) b\n".repeat(20000);
    const b = timed(() => regionText(many, whole(many), "md"));
    expect(b.value.apart).toHaveLength(20000);
    expect(b.ms).toBeLessThan(LIMIT_MS);
    const c = timed(() => selectLines(many, whole(many), "md", ["dated", "top_block", { section: "h" }]));
    expect(c.ms).toBeLessThan(LIMIT_MS);
  });

  it("T-MD-03: 14,000 superscripts in one paragraph", () => {
    const sup = "a<sup>2</sup> ".repeat(14000);
    const t = timed(() => flatten(sup, whole(sup)));
    expect(t.value.text.startsWith("a\u00b2 a\u00b2")).toBe(true);
    expect(t.ms).toBeLessThan(LIMIT_MS);
  });

  it("T-MD-04: 40,000 comment openings, with one --> at the end and with none", () => {
    const open = "<div>\n<!--\n\n".repeat(40000);
    const closed = timed(() => flatten(open + "-->\nvisible", whole(open + "-->\nvisible")));
    expect(closed.value.text.endsWith("visible")).toBe(true);
    expect(closed.ms).toBeLessThan(LIMIT_MS);
    const never = timed(() => flatten(open, whole(open)));
    expect(never.ms).toBeLessThan(LIMIT_MS);
    // Every opening closed on its own, and then closers that open nothing.
    const pairs = "<!-- a -->x\n\n".repeat(30000) + "-->".repeat(30000);
    expect(timed(() => flatten(pairs, whole(pairs))).ms).toBeLessThan(LIMIT_MS);
  });

  it("2,000 regions in one file", () => {
    const parts: string[] = [];
    for (let i = 0; i < 2000; i++) {
      parts.push(`quoted ${i}`, "<!-- claims-lint: begin -->", `# Head ${i}`, `Mine ${i} 2019 - 2020.`, "<!-- claims-lint: end -->");
    }
    const src = parts.join("\n") + "\n";
    const t = timed(() => {
      const r = findScope(src, { format: "md", mode: "auto", requireMarkers: false });
      if (!r.ok) throw new Error("scope");
      let chars = 0;
      let lines = 0;
      for (const region of r.regions) {
        chars += flatten(src, region).text.length;
        lines += selectLines(src, region, "md", [...SELECTORS]).size;
      }
      return { n: r.regions.length, chars, lines };
    });
    expect(t.value.n).toBe(2000);
    expect(t.value.lines).toBe(2000 * 2);
    expect(t.ms).toBeLessThan(LIMIT_MS);
  });

  it("20,000 headings with a section selector", () => {
    let src = "";
    for (let i = 0; i < 20000; i++) src += `${i % 3 === 0 ? "##" : "#"} h${i}\n`;
    const region = whole(src.slice(0, -1));
    const t = timed(() => selectLines(src, region, "md", [{ section: "h19999" }, { section: "H0" }]));
    expect(t.value).toEqual(new Set([1, 20000]));
    expect(t.ms).toBeLessThan(LIMIT_MS);
    const txt = timed(() => selectLines(src, region, "txt", [{ section: "# h19999" }]));
    expect(txt.value).toEqual(new Set([20000]));
    expect(txt.ms).toBeLessThan(LIMIT_MS);
  });
});

describe("text that only looks like the thing", () => {
  it("claims-lint in ordinary prose, a hash that is not a heading, a date that is not a range, a `<` that opens no tag", () => {
    const src = "Run claims-lint: begin soon.\n#hashtag and #5\nFounded 2019. See 5/2019.\nIf a<b and 3 < 4 then <3 and <b stay text.\n";
    expect(findScope(src, { format: "md", mode: "auto", requireMarkers: false })).toEqual({
      ok: true,
      used: "whole",
      regions: [{ start: 0, end: src.length - 1, firstLine: 1, lastLine: 4 }],
    });
    const region = whole(src.slice(0, -1));
    expect(flatten(src, region).text).toBe(src.slice(0, -1).replace("\n#hashtag", "\n#hashtag"));
    expect(selectLines(src, region, "md", ["dated", { section: "hashtag" }, { section: "5" }])).toEqual(new Set());
  });
});
