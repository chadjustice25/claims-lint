import { describe, expect, it } from "vitest";
import { checkFile } from "../../../src/commands/check-file.js";
import type { FileReport } from "../../../src/report/types.js";
import type { Format, LinesFilter, Rule } from "../../../src/rules/schema.js";
import { selectLines } from "../../../src/text/lines.js";
import { fencedBlocks } from "../../../src/text/markdown.js";
import { isNoteMark, mapped, normalize } from "../../../src/text/normalize.js";
import { findScope } from "../../../src/text/scope.js";
import type { ScopeMode } from "../../../src/text/scope.js";
import { paragraphs } from "../../../src/text/segment.js";
import { words } from "../../../src/text/words.js";
import { loadExample } from "../engine/pipeline.js";
import { aparts, flatD, problems, seen, whole } from "./mdhelp.js";

// The findings of the outside review that lie in reading text (docs/reviews/m1-014-021_gpt-6.3-astra_A.md),
// each with its review example, a variant that must still be reported and an ordinary text that must
// still pass. Columns and lines are those of the original text.

const jane = loadExample("examples/jane-doe/rules.yaml");

interface Over {
  rules?: Rule[];
  scope?: ScopeMode;
}

function run(source: string, format: Format = "md", o: Over = {}): FileReport {
  const rules = (o.rules ?? jane.rules).filter((r) => r.status === "approved");
  return checkFile(
    { path: `t.${format}`, format, source },
    { rules, defaults: jane.defaults, scope: o.scope ?? "auto", requireMarkers: false, splitLines: false },
  );
}

/** Rule, line and column of each finding. */
function at(r: FileReport, id?: string): string[] {
  return r.findings.filter((f) => id === undefined || f.rule === id).map((f) => `${f.rule} ${f.line}:${f.col}`);
}

/** The example rules with a line filter put on one of them. */
function filtered(id: string, lines: LinesFilter): Rule[] {
  return jane.rules.map((r) => (r.id === id ? ({ ...r, lines } as Rule) : r));
}

const SKIP_DATED = filtered("JD-001", { skip: ["dated"] });
const IN_JANE_DOE = filtered("JD-001", { only: [{ section: "Jane Doe" }] });

describe("T-MD-02 (A-F1): a link is the text beside it, and its address stands apart", () => {
  it("reads [world](x)-class as world-class, at column 2", () => {
    const r = run("[world](x)-class");
    expect(at(r)).toEqual(["JD-001 1:2"]);
    const s = seen("[world](x)-class");
    expect(s.mapped.text).toBe("world-class\n\nx");
    expect(s.apart).toEqual([{ start: 13, end: 14, link: 0 }]);
  });

  it("still reports a term in an address, at the address", () => {
    expect(at(run("[our team](https://example.com/world-class)"))).toEqual(["JD-001 1:32"]);
    const f = flatD("a [b](https://example.com/world-class) c");
    expect(f.mapped.at[f.apart[0]?.start as number]).toBe(6);
  });

  it("passes an ordinary link", () => {
    expect(at(run("Meet [our team](https://example.com/team) today."))).toEqual([]);
  });

  it("gives the text of a heading as the reader sees it, so a section selector finds it", () => {
    const r = run("# [Jane Doe](x)\n\nworld-class.", "md", { rules: IN_JANE_DOE });
    expect(at(r, "JD-001")).toEqual(["JD-001 3:1"]);
    expect(r.filters.find((f) => f.rule === "JD-001")?.lines).toBe(3);
    // The same heading with no link is the same.
    expect(at(run("# Jane Doe\n\nworld-class.", "md", { rules: IN_JANE_DOE }), "JD-001")).toEqual(["JD-001 3:1"]);
  });

  it("keeps the offsets in order within the sentences and within each block", () => {
    const src = "A [b](http://x/1 \"T1\") c ![d](i.png \"T2\") e [f](http://x/3).";
    const s = seen(src);
    expect(aparts(s)).toEqual(["http://x/1 T1", "T2", "http://x/3"]);
    expect(s.apart.map((a) => a.link)).toEqual([2, 6, 10]);
    expect(problems(s.mapped, whole(src), s.apart)).toEqual([]);
  });

  it("does not read the address of an image, and checks its title apart", () => {
    expect(at(run("![A logo](world-class.png)"))).toEqual([]);
    expect(at(run('![A logo](x.png "world-class")'))).toEqual(["JD-001 1:18"]);
  });

});

describe("T-MD-04 (A-F6): an image description is flattened as inline text", () => {
  it("reads markup inside the description", () => {
    expect(at(run("![world-<b>class</b>](x)"))).toEqual(["JD-001 1:3"]);
    expect(at(run("![world  \nclass](x)"))).toEqual(["JD-001 1:3"]);
    expect(at(run("![world\\\nclass](x)"))).toEqual(["JD-001 1:3"]);
  });
  it("does not report what a comment inside it hides", () => {
    expect(at(run("![a <!-- world-class -->](x) b"))).toEqual([]);
  });
  it("passes an ordinary description", () => {
    expect(at(run("![A *plain* logo](logo.png)"))).toEqual([]);
  });
});

describe("T-MD-04 (A-F7): a removed tag makes no blank line", () => {
  it("keeps world, a line of only <i>, and class</i> in one paragraph", () => {
    expect(at(run("<p>world\n<i>\nclass</i></p>"))).toEqual(["JD-001 1:4"]);
    expect(at(run("world\n<i>\nclass</i>"))).toEqual(["JD-001 1:1"]);
    expect(at(run("<p>world\n<!-- c -->\nclass</p>"))).toEqual(["JD-001 1:4"]);
  });
  it("still starts a block at a block tag", () => {
    expect(at(run("<p>world</p>\n<p>class</p>"))).toEqual([]);
    expect(at(run("world\n\nclass"))).toEqual([]);
  });
});

describe("T-MD-04 (A-F8): a comment runs to its --> over blank lines, outside code", () => {
  it("removes a comment that spans a blank line, joining what stands beside it", () => {
    expect(at(run("<div>world-<!--\n\n-->class</div>"))).toEqual(["JD-001 1:6"]);
    expect(at(run("<div>world-<!-->class<!-- --></div>"))).toEqual(["JD-001 1:6"]);
    expect(at(run("<div>world-<!--->class</div>"))).toEqual(["JD-001 1:6"]);
  });
  it("hides what a comment that spans blank lines holds", () => {
    expect(at(run("<div>\n<!--\n\nworld-class\n\n-->\n</div>\n\nA visible line."))).toEqual([]);
    expect(at(run("<div>\n<!--\n\n# Hidden heading\n\nworld-class\n\n--> b\n</div>\n\nA visible line."))).toEqual([]);
  });
  it("does not end a comment at a --> in code, and reads one never closed as text", () => {
    expect(at(run("<div>\n<!--\n\n```\n-->\n```\n\nworld-class\n\n-->\nfine"))).toEqual([]);
    expect(at(run("<div>\n<!--\n\nuse `-->` here\n\nworld-class\n\n-->\nfine"))).toEqual([]);
    expect(seen("<div>\n<!--\n\n```\n-->\n```\n\nworld-class\n\n-->\nfine").mapped.text).toBe("\nfine");
    expect(at(run("<!-- never closed\nworld-class"))).toEqual(["JD-001 2:1"]);
  });
  it("takes no heading from inside a comment", () => {
    const src = "# A\n\n<!--\n\n# Hidden\n\n-->\n\nworld-class.";
    const heads = selectLines(src, whole(src), "md", [{ section: "hidden" }]);
    expect([...heads]).toEqual([]);
  });
});

describe("T-MD-03 (A-F9): entities in HTML as a browser reads them", () => {
  it("decodes leading zeros and the forms with no semicolon", () => {
    expect(at(run("<p>world-&#00000099;lass</p>"))).toEqual(["JD-001 1:4"]);
    expect(at(run("<p>world-&#99lass</p>"))).toEqual(["JD-001 1:4"]);
    expect(at(run("<p>world-&#x0063lass</p>"))).toEqual(["JD-001 1:4"]);
    expect(flatD("<p>R&ampD &copy 1 &notit; AT&T</p>").mapped.text).toBe("R&D \u00a9 1 \u00acit; AT&T");
  });
  it("keeps the rules of Markdown for Markdown text", () => {
    expect(at(run("world-&#00000099;lass"))).toEqual([]);
    expect(flatD("&amp b").mapped.text).toBe("&amp b");
  });
  it("reads a numeric reference to U+0080 to U+009F as a browser does", () => {
    expect(flatD("<p>a&#150;b</p>").mapped.text).toBe("a\u2013b");
  });
});

describe("T-MD-02 (A-F16): a link to its own address is checked once, formatted or not", () => {
  it("reports [**world-class**](world-class) once", () => {
    expect(at(run("[**world-class**](world-class)"))).toEqual(["JD-001 1:4"]);
    expect(at(run("[world-class](world-class)"))).toEqual(["JD-001 1:2"]);
    expect(at(run("<https://example.com/world-class>"))).toEqual(["JD-001 1:22"]);
  });
  it("still reports a different address, and passes an ordinary link", () => {
    expect(at(run("[**fine**](world-class)"))).toEqual(["JD-001 1:12"]);
    expect(at(run("[**fine**](fine)"))).toEqual([]);
  });
});

describe("T-MD-07 (A-F17): a tab in code leaves the column at the text", () => {
  it("reports world-class after a tab at column 2", () => {
    expect(at(run("  ~~~\n\tworld-class\n  ~~~"))).toEqual(["JD-001 2:2"]);
    expect(at(run("- item\n\n  ```\n\tworld-class\n  ```"))).toEqual(["JD-001 4:2"]);
    expect(at(run("> ```\n>\tworld-class\n> ```"))).toEqual(["JD-001 2:3"]);
  });
  it("keeps the other columns, and passes ordinary code", () => {
    expect(at(run("  ~~~\n  world-class\n  ~~~"))).toEqual(["JD-001 2:3"]);
    expect(at(run("    world-class"))).toEqual(["JD-001 1:5"]);
    expect(at(run("\tworld-class"))).toEqual(["JD-001 1:2"]);
    expect(at(run("  ~~~\n\tfine\n  ~~~"))).toEqual([]);
  });
});

describe("T-NORM-05 (A-F18): an image description that holds a link keeps its columns", () => {
  it("puts the text of the description at its own column, and leaves out the address, which nobody sees", () => {
    expect(at(run("![[.](world-class)world-class](x)"))).toEqual(["JD-001 1:19"]);
    // An image in a description, and a link after the image: only the link's address is checked.
    expect(aparts(seen("![a ![b](c \"d\") e](f \"g\") [h](i)"))).toEqual(["g", "i"]);
    const s = seen("![[.](world-class)world-class](x)");
    expect(s.mapped.text.startsWith(".world-class")).toBe(true);
    expect(s.mapped.at[1]).toBe(18);
  });
  it("passes an ordinary description with a link in it", () => {
    expect(at(run("![[a](b) c](x)"))).toEqual([]);
  });
});

describe("T-NORM-06 (A-F19): a hidden character does not take the column of the letter after it", () => {
  it("puts the match at the letter, whose own cluster NFKC changes", () => {
    expect(at(run("\u0600\uFF57orld-class"))).toEqual(["JD-001 1:2"]);
    expect(at(run("\u0600\uFF57orld-class", "txt"))).toEqual(["JD-001 1:2"]);
    const n = normalize(mapped("\u0600\uFF57x"));
    expect(n.text).toBe("wx");
    expect(n.at).toEqual([1, 2]);
    expect(n.end).toEqual([2, 3]);
  });
  it("still maps a changed cluster whole, and an unchanged one as it was", () => {
    expect(normalize(mapped("\uFB01x"))).toEqual({ text: "fix", at: [0, 0, 1], end: [1, 1, 2] });
    expect(at(run("\uFF57orld-class"))).toEqual(["JD-001 1:1"]);
    expect(at(run("a\u0600\uFF57orld-class b"))).toEqual([]);
  });
});

describe("T-NORM-09 (N-1): note marks", () => {
  const mark = (s: string): string => normalize(mapped(s)).text;
  it("leaves a note mark that stands directly after a character that is not white space or an opening bracket", () => {
    for (const m of ["\u00b2", "\u2122", "\u2120", "\u2460", "\u24eb", "\u00b9"]) {
      expect(mark(`world-class${m}`)).toBe(`world-class${m}`);
      expect(mark(`world-class\u200b${m}`)).toBe(`world-class${m}`);
      expect(isNoteMark(m)).toBe(true);
    }
    expect(mark("world-class\u2122.")).toBe("world-class\u2122.");
  });
  it("reads the same mark anywhere else as NFKC does", () => {
    expect(mark("\u2465 engineers")).toBe("6 engineers");
    expect(mark("(\u00b2 engineers")).toBe("(2 engineers");
    expect(mark("a \u00b2")).toBe("a 2");
    expect(mark("\u2122")).toBe("TM");
    expect(mark("\u201c\u00b2")).toBe('"2');
    expect(mark("x\n\u00b2")).toBe("x\n2");
  });
  it("is neither a letter, a digit nor a part of a word", () => {
    expect(words("world-class\u00b2 \u2460 x\u2122")).toEqual([
      { start: 0, end: 11 },
      { start: 15, end: 16 },
    ]);
    expect(words("6 engineers")).toHaveLength(2);
  });
  it("reads <sup>2</sup>, <sup>TM</sup> and [^1] as the character, then a note mark", () => {
    for (const [src, mk] of [
      ["world-class<sup>2</sup>", "\u00b2"],
      ["world-class<sup>TM</sup>", "\u2122"],
      ["world-class<sup>SM</sup> x", "\u2120"],
      ["world-class[^1]", "\u00b9"],
      ["world-class[^1]\n\n[^1]: A note.", "\u00b9"],
      ["<p>world-class<sup>12</sup></p>", "\u00b9\u00b2"],
    ] as const) {
      const t = seen(src).mapped.text;
      expect(t.startsWith(`world-class${mk}`)).toBe(true);
      expect(words(t)[0]).toEqual({ start: 0, end: 11 });
    }
  });
  it("finds the term before a note mark that is no digit, and a number after an opening bracket", () => {
    expect(at(run("world-class\u2122"))).toEqual(["JD-001 1:1"]);
    expect(at(run("world-class<sup>TM</sup>"))).toEqual(["JD-001 1:1"]);
    expect(at(run("Mentored (\u2465 engineers"), "JD-003")).toEqual(["JD-003 1:11"]);
    expect(at(run("Mentored \u2465 engineers"), "JD-003")).toEqual(["JD-003 1:10"]);
    expect(at(run("Mentored 3 engineers\u2465"), "JD-003")).toEqual([]);
  });
  it.todo("023: the matcher finds world-class before ², ①, <sup>2</sup> and [^1] (src/match: a digit is Nd)");
});

describe("T-NORM-03 (A-F11): U+0085 is a line break", () => {
  it("reads it as a line break, so a term with a space matches across it", () => {
    expect(normalize(mapped("a\u0085b")).text).toBe("a\nb");
    expect(at(run("world\u0085class"))).toEqual(["JD-001 1:1"]);
    expect(at(run("world\u0085class", "txt"))).toEqual(["JD-001 1:1"]);
  });
  it("is a line break and not a paragraph break", () => {
    expect(at(run("world\u0085\u0085class"))).toEqual([]);
  });
});

describe("T-SEG-08 (A-F12): only Category Nd is a digit, and (A-F13) a mark starts no word", () => {
  it("counts decimal digits of any script and no other number", () => {
    expect(words("\u0663 engineers")).toHaveLength(2);
    expect(words("\u00bd \u2167 \u2460 \u00b2 x")).toEqual([{ start: 8, end: 9 }]);
  });
  it("adds no word for an emoji, a variation selector or a lone mark", () => {
    expect(words("a \u2600\ufe0f b")).toHaveLength(2);
    expect(words("a \u0301 b")).toHaveLength(2);
    expect(words("e\u0301cole")).toEqual([{ start: 0, end: 6 }]);
    expect(words("\u{1F600} x")).toHaveLength(1);
  });
  it("(A-F13) reports a ceiling across an emoji as across any symbol", () => {
    const sun = at(run("Mentored 6 \u2600 new data engineers."), "JD-003");
    expect(sun).toEqual(["JD-003 1:10"]);
    expect(at(run("Mentored 6 \u2600\ufe0f new data engineers."), "JD-003")).toEqual(["JD-003 1:10"]);
    expect(at(run("Mentored 6 new data engineers."), "JD-003")).toEqual(["JD-003 1:10"]);
    expect(at(run("Mentored 6 a b c engineers."), "JD-003")).toEqual([]);
  });
});

describe("T-SEG-02 (A-F14): any opening bracket or quote before an abbreviation", () => {
  const segs = (t: string): number => paragraphs(mapped(t), { format: "txt", newlineIsBoundary: false, abbreviations: [] })[0]?.segments.length ?? 0;
  it("does not split after e.g. inside brackets or quotes of any script", () => {
    for (const o of ["(", "[", "{", "\u3010", "\u300c", "\u201c", "\u00ab", "\u2018", "\u300a", "(\u3010"]) {
      expect(segs(`Mentored ${o}e.g. 6 engineers`)).toBe(1);
    }
    expect(at(run("Mentored \u3010e.g. 6 engineers\u3011"), "JD-003")).toEqual(["JD-003 1:16"]);
    expect(at(run("Mentored (e.g. 6 engineers)"), "JD-003")).toEqual(["JD-003 1:16"]);
  });
  it("still splits after an abbreviation that is not on the list, and after a full stop", () => {
    expect(segs("Mentored \u3010assoc. 6 engineers")).toBe(2);
    expect(at(run("Mentored. 6 engineers"), "JD-003")).toEqual([]);
  });
});

describe("T-SEG-02 (A-F20): closing quotes, brackets and note marks after the full stop", () => {
  const segs = (t: string): string[] => {
    const p = paragraphs(mapped(t), { format: "txt", newlineIsBoundary: false, abbreviations: [] })[0];
    return (p?.segments ?? []).map((s) => t.slice(s.start, s.end));
  };
  it("ends the sentence after the closer when white space follows", () => {
    expect(segs("\u201cWe mentored.\u201d 6 engineers joined.".replace(/[\u201c\u201d]/g, '"'))).toEqual(['"We mentored."', "6 engineers joined."]);
    expect(segs("Done (really.) Then more.")).toEqual(["Done (really.)", "Then more."]);
    expect(segs("Done.\u00b2 Then more.")).toEqual(["Done.\u00b2", "Then more."]);
    expect(segs('Done."\nThen more.')).toEqual(['Done."', "Then more."]);
    expect(at(run("\u201cWe mentored.\u201d 6 engineers joined."), "JD-003")).toEqual([]);
    expect(at(run("\u201cWe mentored.\u201d\n6 engineers joined."), "JD-003")).toEqual([]);
  });
  it("goes on when a lower-case letter follows a closer", () => {
    expect(segs('the "Wow!" battery lasts.')).toEqual(['the "Wow!" battery lasts.']);
    expect(segs("He said (so.) and left. Next.")).toEqual(["He said (so.) and left.", "Next."]);
    expect(segs("A claim.\u00b2 and more. B.")).toEqual(["A claim.\u00b2 and more.", "B."]);
  });
  it("keeps the rule for a full stop with nothing after it", () => {
    expect(segs("Wow! battery")).toEqual(["Wow!", "battery"]);
    expect(at(run("Mentored 6 engineers.\u201d"), "JD-003")).toEqual(["JD-003 1:10"]);
  });
});

describe("T-LINES-02 (A-F2): table cells stay apart", () => {
  it("does not run a date range from one cell into the next", () => {
    const src = "Larkspur|2019&ndash;2023\n---|---\ntext|2020-2021";
    expect(at(run(src), "JD-002")).toEqual(["JD-002 1:1"]);
    expect(at(run("<p>Larkspur</p><p>2019&ndash;2023</p>"), "JD-002")).toEqual(["JD-002 1:4"]);
    expect(at(run("Larkspur|2019-2023"), "JD-002")).toEqual(["JD-002 1:1"]);
  });
  it("still passes a header that names the vendor, and a line that holds no range", () => {
    expect(at(run("Larkspur (Quillon Talent)|2019&ndash;2023"), "JD-002")).toEqual([]);
    expect(at(run("Larkspur|2019\n---|---\ntext|2020"), "JD-002")).toEqual([]);
  });
});

describe("T-LINES-02 (A-F3): only dates a reader sees make a line dated", () => {
  it("does not skip a line for a date in a comment, a tag or an address", () => {
    expect(at(run("world-class <!-- 2019-2023 -->", "md", { rules: SKIP_DATED }), "JD-001")).toEqual(["JD-001 1:1"]);
    expect(at(run("world-class <span title=\"2019-2023\">x</span>", "md", { rules: SKIP_DATED }), "JD-001")).toEqual(["JD-001 1:1"]);
    expect(at(run("world-class [x](http://e/2019-2023)", "md", { rules: SKIP_DATED }), "JD-001")).toEqual(["JD-001 1:1"]);
    expect(at(run("Larkspur Analytics <!-- 2019 - 2023 -->"), "JD-002")).toEqual([]);
  });
  it("still skips a line with a date a reader sees, and selects it", () => {
    expect(at(run("world-class 2019 - 2023", "md", { rules: SKIP_DATED }), "JD-001")).toEqual([]);
    expect(at(run("world-class **2019** &ndash; 2023", "md", { rules: SKIP_DATED }), "JD-001")).toEqual([]);
    expect(at(run("Larkspur Analytics <b>2019</b> - 2023"), "JD-002")).toEqual(["JD-002 1:1"]);
  });
});

describe("T-LINES-04 (A-F4): headings, bullets and blank lines are decided on normalised text", () => {
  it("does not end a section at a line of hidden characters", () => {
    const r = run("Jane Doe\n\u200b\nworld-class.", "txt", { rules: IN_JANE_DOE });
    expect(at(r, "JD-001")).toEqual(["JD-001 3:1"]);
    expect(at(run("Jane Doe\n\u00a0\u200b\nworld-class.", "txt", { rules: IN_JANE_DOE }), "JD-001")).toEqual(["JD-001 3:1"]);
    expect(at(run("Jane Doe\nNext.\u200b\nworld-class.", "txt", { rules: IN_JANE_DOE }), "JD-001")).toEqual(["JD-001 3:1"]);
  });
  it("still ends it at a real heading, and reads a bullet written with hidden characters", () => {
    expect(at(run("Jane Doe\nNext\nworld-class.", "txt", { rules: IN_JANE_DOE }), "JD-001")).toEqual([]);
    const src = "\u200b- 2019 - 2020\nworld-class\n";
    expect([...selectLines(src, whole(src), "txt", ["dated"])]).toEqual([]);
    const src2 = "\u00a0\u00a0Acme 2019 - 2020\n";
    expect([...selectLines(src2, whole(src2), "txt", ["dated"])]).toEqual([1]);
  });
});

describe("T-LINES-02 (A-F15): months are Sep, Sept and September", () => {
  const dated = (s: string): number[] => [...selectLines(s, whole(s), "txt", ["dated"])];
  it("does not take Sepember for a month", () => {
    expect(dated("world-class 2019 - Sepember 2020")).toEqual([]);
    expect(at(run("world-class 2019 - Sepember 2020", "txt", { rules: SKIP_DATED }), "JD-001")).toEqual(["JD-001 1:1"]);
    expect(dated("2019 - Septmber 2020")).toEqual([]);
  });
  it("takes the forms of September, and every other month, as before", () => {
    for (const m of ["Sep", "Sep.", "Sept", "Sept.", "September", "sept", "Dec", "May", "June", "July"]) {
      expect(dated(`2019 - ${m} 2020`)).toEqual([1]);
    }
    expect(at(run("world-class 2019 - Sept 2020", "txt", { rules: SKIP_DATED }), "JD-001")).toEqual([]);
  });
});

describe("T-SCOPE-07 (A-F5): a marker inside a fenced code block, as the whole file or the region alone shows it", () => {
  const scope = (s: string) => findScope(s, { format: "md", mode: "auto", requireMarkers: false });
  const m = (k: "begin" | "end"): string => `<!-- claims-lint: ${k} -->`;
  it("is NSZ-11 when HTML above the region hides the fence from the whole file", () => {
    const src = `<div>\n${m("begin")}\n~~~\ntext\n${m("end")}\nworld-class\n~~~`;
    expect(scope(src)).toEqual({ ok: false, code: "NSZ-11", line: 5, detail: "marker inside a code block" });
    expect(run(src).errors).toEqual(['"t.md":5: marker inside a code block']);
  });
  it("is NSZ-11 without the HTML, as before", () => {
    const src = `${m("begin")}\n~~~\ntext\n${m("end")}\nworld-class\n~~~`;
    expect(scope(src)).toMatchObject({ ok: false, code: "NSZ-11" });
    expect(scope(`${m("begin")}\n\`\`\`\ntext\n${m("end")}\nx\n\`\`\``)).toMatchObject({ ok: false, code: "NSZ-11" });
  });
  it("passes a fence that the region opens and closes, with or without HTML above", () => {
    for (const above of ["", "<div>\n"]) {
      const src = `${above}${m("begin")}\n~~~\ntext\n~~~\n${m("end")}\nworld-class`;
      const r = scope(src);
      expect(r.ok).toBe(true);
      expect(fencedBlocks("~~~\ntext\n~~~")).toHaveLength(1);
    }
    expect(at(run(`${m("begin")}\n~~~\nworld-class\n~~~\n${m("end")}\nfine`))).toEqual(["JD-001 3:1"]);
  });
  it("still reads a marker in a fence that the file shows, and says nothing of --scope whole", () => {
    expect(findScope(`<div>\n${m("begin")}\n~~~\ntext\n${m("end")}\nx`, { format: "md", mode: "whole", requireMarkers: false }).ok).toBe(true);
  });
});

describe("T-SCOPE-05 (A-F22): any white space and hidden characters stand beside a marker", () => {
  const scope = (s: string) => findScope(s, { format: "md", mode: "auto", requireMarkers: false });
  const b = "<!-- claims-lint: begin -->";
  const e = "<!-- claims-lint: end -->";
  it("accepts non-breaking space, other spaces, a BOM and zero-width characters beside a marker", () => {
    for (const w of ["\u00a0", "\u3000", "\u2003\u200b", "\ufeff", "\u0085", " \t \u2060", "\u00a0\u00a0"]) {
      const r = scope(`${w}${b}${w}\nx\n${w}${e}${w}`);
      expect(r).toMatchObject({ ok: true, used: "markers" });
    }
    expect(at(run(`\u00a0${b}\nworld-class\n${e}`))).toEqual(["JD-001 2:1"]);
  });
  it("still refuses marker text that shares its line with anything else", () => {
    expect(scope(`word ${b}\nx\n${e}`)).toMatchObject({ ok: false, code: "NSZ-11", line: 1, detail: "marker must be alone on its line" });
    expect(scope(`\u00a0x\u00a0${b}\nx\n${e}`)).toMatchObject({ ok: false, code: "NSZ-11", line: 1 });
    expect(scope(`${b}\u00a0text\nx\n${e}`)).toMatchObject({ ok: false, code: "NSZ-11", line: 1 });
  });
  it("keeps spaces and tabs only inside a marker comment", () => {
    expect(scope("<!--\u00a0claims-lint: begin -->\nx\n" + e)).toMatchObject({ ok: false, code: "NSZ-11" });
  });
});

describe("T-MD-04 (A-F24): a footnote definition is text", () => {
  it("flattens a footnote definition like any other text", () => {
    expect(at(run("text[^1]\n\n[^1]: **world**-class"))).toEqual(["JD-001 3:9"]);
    expect(at(run("text[^1]\n\n[^1]: Some **world**-class remark here"))).toEqual(["JD-001 3:14"]);
    expect(seen("text[^1]\n\n[^1]: **world**-class").mapped.text).toBe("text\u00b9\n\nworld-class");
  });
  it("is not a link definition: its text is no address", () => {
    expect(seen("a[^1]\n\n[^1]: https://x.example \"T\"").apart).toEqual([]);
  });
  it("still reads an ordinary definition as before, and passes a plain footnote", () => {
    expect(at(run("[a][r]\n\n[r]: https://x.example/world-class"))).toEqual(["JD-001 3:24"]);
    expect(at(run("text[^1]\n\n[^1]: A plain note."))).toEqual([]);
  });
});

describe("T-NSZ-05 (A-F21): a region without a word is ERROR", () => {
  it("is ERROR for punctuation only, and does not list the region as judged", () => {
    for (const [src, fmt] of [["...", "md"], ["...", "txt"], ["-- --", "txt"], ["\u2600\ufe0f", "md"]] as const) {
      const r = run(src, fmt);
      expect(r.errors).toEqual([`"t.${fmt}": checked region has no words (lines 1-1)`]);
      expect(r.judged).toBe(false);
      expect(r.scope).toBeNull();
    }
    const marked = "<!-- claims-lint: begin -->\n...\n<!-- claims-lint: end -->";
    expect(run(marked).errors).toEqual(['"t.md": checked region has no words (lines 2-2)']);
  });
  it("keeps the other text of the same message, and passes a region with one word", () => {
    expect(run("<!-- a -->").errors).toEqual(['"t.md": checked region is empty (lines 1-1)']);
    expect(run("a").errors).toEqual([]);
    expect(run("a").judged).toBe(true);
    expect(run("[](x)").errors).toEqual([]);
  });
});

describe("T-NSZ-19 (A-F25): a quotation or list nested more than 100 deep is ERROR before anything is parsed", () => {
  it("counts list markers too, in any mixture, but not a line of dashes or asterisks", () => {
    for (const m of ["- ", "+ ", "* ", "1. ", "12) ", "-\t"]) {
      expect(scope(m.repeat(101) + "x")).toMatchObject({ code: "NSZ-19", line: 1 });
      expect(scope(m.repeat(100) + "x")).toMatchObject({ ok: true });
    }
    expect(scope("> - ".repeat(50) + "1. x")).toMatchObject({ code: "NSZ-19" });
    expect(scope("- * ".repeat(60))).toMatchObject({ code: "NSZ-19" });
    for (const rule of ["- ".repeat(300), "* ".repeat(300), "-".repeat(300), "*".repeat(300) + "x", "-".repeat(300) + "x"]) {
      expect(scope("a\n\n" + rule)).toMatchObject({ ok: true });
    }
  });
  const scope = (s: string, format: Format = "md", mode: ScopeMode = "auto") => findScope(s, { format, mode, requireMarkers: false });
  it("is ERROR for more than 100 > at the start of a line, with or without spaces and tabs", () => {
    const detail = "quotations or lists nested more than 100 deep";
    expect(scope(">".repeat(101) + " x")).toEqual({ ok: false, code: "NSZ-19", line: 1, detail });
    expect(scope("a\n" + "> ".repeat(101) + "x")).toEqual({ ok: false, code: "NSZ-19", line: 2, detail });
    expect(scope("a\n\n" + ">\t".repeat(101))).toMatchObject({ code: "NSZ-19", line: 3 });
    expect(scope("  " + ">".repeat(101))).toMatchObject({ code: "NSZ-19" });
    expect(scope(">".repeat(101) + "\n" + ">".repeat(150), "md", "whole")).toMatchObject({ code: "NSZ-19", line: 1 });
    expect(run(">".repeat(101) + " x").errors).toEqual(['"t.md":1: quotations or lists nested more than 100 deep']);
  });
  it("holds wherever the line stands: in front matter, in code, outside a marked region", () => {
    const deep = ">".repeat(101);
    expect(scope(`---\n${deep}\n---\nx`)).toMatchObject({ code: "NSZ-19", line: 2 });
    expect(scope("```\n" + deep + "\n```\nx")).toMatchObject({ code: "NSZ-19", line: 2 });
    expect(scope(`${deep}\n<!-- claims-lint: begin -->\nx\n<!-- claims-lint: end -->`)).toMatchObject({ code: "NSZ-19", line: 1 });
  });
  it("passes 100 deep, a > that does not start the line, and any depth in .txt", () => {
    expect(scope(">".repeat(100) + " x")).toMatchObject({ ok: true });
    expect(scope("a " + ">".repeat(500))).toMatchObject({ ok: true });
    expect(scope(">".repeat(500), "txt")).toMatchObject({ ok: true });
    expect(scope("> ".repeat(60) + ">".repeat(41))).toMatchObject({ code: "NSZ-19" });
  });
});

describe("found by breaking the code on purpose, after the review", () => {
  it("T-LINES-04 (A-F8): a heading inside a comment starts no section", () => {
    const src = "<div><!--\n\n# Jane Doe\n\n--></div>\n\nworld-class";
    expect(at(run(src, "md", { rules: IN_JANE_DOE }), "JD-001")).toEqual([]);
    expect(seen(src).headings).toEqual([]);
    expect(at(run(src.replace("<!--", "").replace("-->", ""), "md", { rules: IN_JANE_DOE }), "JD-001")).toEqual(["JD-001 7:1"]);
  });
  it("T-MD-02 (A-F1): blocks stand in source order, an image in a link after the link", () => {
    expect(aparts(seen('[![a](i "T")](u) [b](v)'))).toEqual(["u", "T", "v"]);
  });
  it("T-MD-02 (A-F1): a block that normalises to nothing is no block", () => {
    expect(seen('[https://e.com](https://e.com "\u200b") b').apart).toEqual([]);
  });
  it("T-MD-02 (A-F16): the title of a link to its own text keeps its own column", () => {
    const r = seen('[https://e.com](https://e.com "e")');
    expect(aparts(r)).toEqual(["e"]);
    expect(r.mapped.at[(r.apart[0] as { start: number }).start]).toBe(31);
  });
  it("T-MD-04 (A-F24): a number label is dropped at the start of a line only", () => {
    expect(seen("[^1]: one two\n[^2]: three four").mapped.text).toBe(": one two\n: three four");
    expect(seen("a **b**[^1]: c").mapped.text).toBe("a b\u00b9: c");
  });
  it("T-NORM-09 (N-1): a hidden character in the cluster of a note mark makes no difference", () => {
    expect(normalize(mapped("world-class\u0600\u00b2")).text).toBe("world-class\u00b2");
  });
  it("T-NORM-05 (A-F19): a hidden character after a changed letter keeps its own place", () => {
    const m = normalize(mapped("\uff57\u200dx"));
    expect(m.text).toBe("wx");
    expect(m.end).toEqual([1, 3]);
  });
  it("T-LINES-02 (A-F3): a date in a link's address does not make its line dated", () => {
    const src = "world-class [x](https://e.com?d=2019-2023)";
    expect(at(run(src, "md", { rules: SKIP_DATED }), "JD-001")).toEqual(["JD-001 1:1"]);
    expect(at(run("world-class [2019-2023](x)", "md", { rules: SKIP_DATED }), "JD-001")).toEqual([]);
  });
  it("T-LINES-05 (A-F4): a hidden character on the first line is not the start of the top block", () => {
    const src = "\u200b\n# Jane\nworld-class\n# Next\nworld-class";
    expect(at(run(src, "md", { rules: filtered("JD-001", { only: ["top_block"] }) }), "JD-001")).toEqual(["JD-001 3:1"]);
  });
});
