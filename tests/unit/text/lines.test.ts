import { describe, expect, it } from "vitest";
import type { Format, LineSelector, LinesFilter } from "../../../src/rules/schema.js";
import { passes, selectLines, selectorsOf } from "../../../src/text/lines.js";
import { regionText } from "../../../src/text/region.js";
import { whole } from "./mdhelp.js";

function sel(src: string, selectors: LineSelector[], format: Format = "txt"): Set<number> {
  return selectLines(src, whole(src), format, selectors);
}

const set = (...n: number[]): Set<number> => new Set(n);

describe("selectLines with a flattening the caller already has", () => {
  const src = "# Jane\n\n## Work\n\n**May 2019** &ndash; *March 2023*\n\n- 2019 - 2020\n\n## Notes\n\nx\n";
  const all: LineSelector[] = ["dated", "top_block", { section: "work" }];
  it("gives the same lines as without it", () => {
    const flat = regionText(src, whole(src), "md");
    for (const s of all) {
      expect(selectLines(src, whole(src), "md", [s], flat)).toEqual(sel(src, [s], "md"));
      expect(sel(src, [s], "md").size).toBeGreaterThan(0);
    }
  });
  it("uses it, and does not flatten again", () => {
    const none = { mapped: { text: "", at: [], end: [] }, apart: [], headings: [] };
    expect(selectLines(src, whole(src), "md", [{ section: "work" }], none)).toEqual(set());
  });
});

describe("T-LINES-01: dated selects a dated non-bullet line", () => {
  it("selects the job header line and no other", () => {
    const src = "Jane Doe\nSenior Engineer, Example Corp, 2019 - 2023\nBuilt systems in 2020.\nFounded in 2019.\n";
    expect(sel(src, ["dated"])).toEqual(set(2));
    expect(sel(src, ["dated"], "md")).toEqual(set(2));
  });

  it("gives every selector's lines together, as a union", () => {
    const src = "Name\nEngineer, Example Corp, 2019 - 2023\nSome text here.\n";
    expect(sel(src, ["top_block"])).toEqual(set(1, 2, 3));
    expect(sel(src, ["dated"])).toEqual(set(2));
    expect(sel("Name\nEngineer, Example Corp, 2019 - 2023\n\nPlain text.\nMore: x.\n", ["dated", { section: "name" }])).toEqual(set(1, 2, 3, 4, 5));
    expect(sel("a.\nb. 2019 - 2020\nc.\nHead\nd.\n", ["dated", { section: "head" }])).toEqual(set(2, 4, 5));
  });
});

describe("T-LINES-02: date forms", () => {
  it("accepts YYYY, M/YYYY and MM/YYYY, with each separator, `to` and Present or Current", () => {
    const lines = [
      "2019 - 2023",
      "2019-2023",
      "05/2019 \u2013 03/2023",
      "5/2019 to Present",
      "2019\u20142021",
      "2018 TO current",
      "1/2019 - 12/2020",
      "Engineer 2015 - Present, remote",
      "x 2019 \u2013 2020 y",
    ];
    const src = lines.join("\n");
    expect(sel(src, ["dated"])).toEqual(set(1, 2, 3, 4, 5, 6, 7, 8, 9));
  });

  it("accepts English month names, full or short, on either side or both", () => {
    const lines = [
      "Acme, May 2019 - March 2023",
      "Jan 2019 \u2013 Present",
      "Sept. 2019 to Dec. 2020",
      "SEPTEMBER 2019-october 2020",
      "2018 - Feb 2019",
      "Intern, June - August 2019",
      "Jun. \u2013 Aug. 2019",
    ];
    expect(sel(lines.join("\n"), ["dated"])).toEqual(set(1, 2, 3, 4, 5, 6, 7));
    expect(sel("**May 2019** &ndash; *March 2023*", ["dated"], "md")).toEqual(set(1));
  });

  it("needs a whole month name and a year at the end", () => {
    const src = [
      "May - August",
      "June to August we shipped 2019 units",
      "Mayor 2019 - Marching on",
      "Summay - August 2019",
      "May - Augustus 2019",
      "May 2019, March 2023",
      "You may to 2019",
      "It may 2019",
    ].join("\n");
    expect(sel(src, ["dated"])).toEqual(set());
  });

  it("reads full-width digits and markup or entities inside a Markdown line", () => {
    const src = "\uff12\uff10\uff11\uff19 - \uff12\uff10\uff12\uff13\n*2019* - *2023*\n2019 &ndash; 2023\n2019 &#8211; Present\n";
    expect(sel(src, ["dated"], "md")).toEqual(set(1, 2, 3, 4));
  });

  it("does not select a date that is not a range", () => {
    const src = [
      "Founded 2019.",
      "Published 05/2019",
      "2019 to",
      "2019 - ",
      "The year 2019 ends here - 2",
      "ISO 2019-12-05",
      "Call 555-1234",
      "1/2019/2020",
      "2019 until 2023",
      "20190 - 2023",
      "2019 - 20230",
      "a2019 - 2023",
      "2019 - Presently",
      "13/2019 - 2020x",
      "to 2019 2023",
    ].join("\n");
    expect(sel(src, ["dated"])).toEqual(set());
    expect(sel(src, ["dated"], "md")).toEqual(set());
  });

  it("accepts a prose sentence that holds a range, as DESIGN.md 2.5 documents", () => {
    expect(sel("I worked there from 2014 to 2015 happily.\n", ["dated"])).toEqual(set(1));
  });
});

describe("T-LINES-03: a dated bullet is not a dated line", () => {
  it("leaves out lines that start with a list marker, a bullet or a tab and a bullet", () => {
    const src = [
      "- Engineer 2019 - 2023",
      "* 2019-2023",
      "+ 2019 to 2020",
      "1. 2019 - 2023",
      "2) 2019 - 2023",
      "\u2022 2019 - 2023",
      "\t\u2022\t2019 - 2023",
      "  - 2019 - 2023",
      "-",
      "Engineer 2019 - 2023",
    ].join("\n");
    expect(sel(src, ["dated"])).toEqual(set(10));
    expect(sel(src, ["dated"], "md")).toEqual(set(10));
  });

  it("does not take a hyphen or a number with no space after it for a bullet", () => {
    const src = "-2019 - 2023\n2019. 2019 - 2023 here\n1.5 2019 - 2023\n";
    expect(sel(src, ["dated"])).toEqual(set(1, 3));
  });
});

describe("T-LINES-04: section", () => {
  const md = [
    "# Intro", // 1
    "text", // 2
    "## References", // 3
    "r1", // 4
    "### Sub", // 5
    "r2", // 6
    "## Next", // 7
    "n", // 8
    "# Last", // 9
    "end", // 10
  ].join("\n");

  it("runs from the heading to the line before the next heading of the same or a higher level", () => {
    expect(sel(md, [{ section: "References" }], "md")).toEqual(set(3, 4, 5, 6));
    expect(sel(md, [{ section: "Sub" }], "md")).toEqual(set(5, 6));
    expect(sel(md, [{ section: "Intro" }], "md")).toEqual(set(1, 2, 3, 4, 5, 6, 7, 8));
  });

  it("runs to the end of the region for the last heading", () => {
    expect(sel(md, [{ section: "Last" }], "md")).toEqual(set(9, 10));
    expect(sel("# A\nx\n## B\ny\nz", [{ section: "b" }], "md")).toEqual(set(3, 4, 5));
  });

  it("ignores case, normalises both sides, and flattens the heading's markup", () => {
    const src = "## **Refer**ences &amp; \uff2e\uff4f\uff54\uff45\u00a0\u2019s\nbody\n## Other\n";
    expect(sel(src, [{ section: "references & note 's" }], "md")).toEqual(set(1, 2));
    expect(sel(src, [{ section: "REFERENCES" }], "md")).toEqual(set());
  });

  it("selects every heading with the text, and a setext heading by its first line", () => {
    const src = "Refs\n====\na\n\n## Other\nb\n\n## refs\nc\n";
    expect(sel(src, [{ section: "Refs\n===" }], "md")).toEqual(set());
    expect(sel(src, [{ section: "refs" }], "md")).toEqual(set(1, 2, 3, 4, 5, 6, 7, 8, 9));
    const two = "# A\nx\n## Refs\ny\n## Q\nz\n## refs\nw\n";
    expect(sel(two, [{ section: "REFS" }], "md")).toEqual(set(3, 4, 7, 8));
  });

  it("never takes a line of a code block for a heading", () => {
    const src = "# Top\n```\n# References\ncode\n```\n    # References\nafter\n";
    expect(sel(src, [{ section: "References" }], "md")).toEqual(set());
    expect(sel(src, [{ section: "Top" }], "md")).toEqual(set(1, 2, 3, 4, 5, 6, 7));
  });

  it("takes an ATX heading with closing hashes, headings in quotes, and not a `#` that is not one", () => {
    const src = "# Top\n#hashtag\n#\n> ## Quoted ##\nq\n####### seven\n";
    expect(sel(src, [{ section: "Quoted" }], "md")).toEqual(set(4, 5, 6));
    expect(sel(src, [{ section: "hashtag" }], "md")).toEqual(set());
    expect(sel(src, [{ section: "seven" }], "md")).toEqual(set());
    // `#` alone is an empty heading, so Top ends before it.
    expect(sel(src, [{ section: "Top" }], "md")).toEqual(set(1, 2));
    expect(sel(src, [{ section: "" }], "md")).toEqual(set(3, 4, 5, 6));
  });

  it("takes a short line of a .txt file for a heading, all of one level", () => {
    const src = ["References", "First line of text.", "Sub heading", "A long line, with a comma.", "Next", "n."].join("\n");
    expect(sel(src, [{ section: "references" }])).toEqual(set(1, 2));
    expect(sel(src, [{ section: "Sub heading" }])).toEqual(set(3, 4));
    expect(sel(src, [{ section: "Next" }])).toEqual(set(5, 6));
    expect(sel("a.\nReferences  \nx.\n", [{ section: "References" }])).toEqual(set(2, 3));
  });

  it("selects nothing for a heading that is not there, and for an empty selector list", () => {
    expect(sel(md, [{ section: "Missing" }], "md")).toEqual(set());
    expect(sel(md, [], "md")).toEqual(set());
  });

  it("uses the line numbers of the file when the region starts late", () => {
    const src = "ignored\n# Quoted\nq\nHeading\n## References\nr\n## End\n";
    const region = { start: src.indexOf("Heading"), end: src.length - 1, firstLine: 4, lastLine: 7 };
    expect(selectLines(src, region, "md", [{ section: "References" }])).toEqual(set(5, 6));
    expect(selectLines(src, region, "md", ["top_block"])).toEqual(set(4));
  });
});

describe("T-LINES-05: top_block", () => {
  it("runs from a first-line heading to the line before the next heading", () => {
    const md = "# Acme Widget\nContact: sales@acme.example\n\n## About\nbody\n";
    expect(sel(md, ["top_block"], "md")).toEqual(set(1, 2, 3));
  });

  it("is every line before the first heading when the first non-blank line is not one", () => {
    const md = "\nAcme launches a widget\n\nDateline, May 1.\n\n# Body\ntext\n";
    expect(sel(md, ["top_block"], "md")).toEqual(set(1, 2, 3, 4, 5));
  });

  it("is the whole region when there is no other heading, or no heading at all", () => {
    expect(sel("# Only\nx\ny\n", ["top_block"], "md")).toEqual(set(1, 2, 3));
    expect(sel("plain\ntext\n", ["top_block"], "md")).toEqual(set(1, 2));
  });

  it("selects nothing for a rule that skips it when no heading ends it, so that no text is skipped whole", () => {
    const skip = (src: string, format: Format): Set<number> => selectLines(src, whole(src), format, ["top_block"], undefined, true);
    for (const format of ["md", "txt"] as const) {
      expect(skip("Dear team,\n\nI build tools, and I test them.\n", format)).toEqual(set());
    }
    expect(skip("# Letter\n\nI build tools.\n", "md")).toEqual(set());
    expect(skip("JANE DOE\nI build tools, and I test them.\n", "txt")).toEqual(set());
    // A heading ends it: both ways of asking select the same lines.
    expect(skip("# Jane Doe\nContact\n\n## Work\nx\n", "md")).toEqual(set(1, 2, 3));
    expect(skip("Jane Doe, engineer.\n\n# Work\nx\n", "md")).toEqual(set(1, 2));
  });

  it("is the name and contact lines of a .txt resume", () => {
    const src = [
      "JANE DOE", // 1 heading (a name in capitals)
      "Phone: 555-0100, email: jane.doe@example.org.", // 2 not a heading
      "", // 3
      "Experience", // 4 heading
      "Engineer, Example Corp, 2019 - 2023", // 5
    ].join("\n");
    expect(sel(src, ["top_block"])).toEqual(set(1, 2, 3));
    expect(sel(src, ["top_block", "dated"])).toEqual(set(1, 2, 3, 5));
  });

  it("selects nothing in a region that holds no line, or only blank lines", () => {
    expect(sel("", ["top_block"])).toEqual(set());
    expect(sel("\n\n", ["top_block"])).toEqual(set());
    const src = "a\n\n";
    expect(selectLines(src, { start: 2, end: 2, firstLine: 3, lastLine: 2 }, "md", ["top_block", "dated"])).toEqual(set());
  });

  it("does not take a `#` that is not a heading, or a setext line, wrongly", () => {
    expect(sel("#not heading\nline two\n\n# Real\nx\n", ["top_block"], "md")).toEqual(set(1, 2, 3));
    expect(sel("Title\n=====\nbody\n\n## Next\n", ["top_block"], "md")).toEqual(set(1, 2, 3, 4));
  });
});

describe("T-LINES-06: the header prints the number of lines each filter selected, zero included", () => {
  it("gives a size of zero for a document converted with its dates on separate lines", () => {
    const src = "Engineer, Example Corp\n2019 - 2023\nBuilt things.\n";
    expect(sel(src, ["dated"]).size).toBe(1);
    const split = "Engineer, Example Corp\n2019\n-\n2023\nBuilt things.\n";
    expect(sel(split, ["dated"])).toEqual(set());
    expect(sel(split, ["dated"]).size).toBe(0);
  });

  it("applies `only` and `skip` to a line, and every line passes with no filter", () => {
    const only: LinesFilter = { only: ["dated"] };
    const skip: LinesFilter = { skip: ["dated", "top_block", { section: "References" }] };
    const chosen = set(2, 3);
    expect(passes(undefined, 1, chosen)).toBe(true);
    expect(passes(only, 2, chosen)).toBe(true);
    expect(passes(only, 1, chosen)).toBe(false);
    expect(passes(skip, 2, chosen)).toBe(false);
    expect(passes(skip, 1, chosen)).toBe(true);
    expect(selectorsOf(only)).toEqual(["dated"]);
    expect(selectorsOf(skip)).toEqual(["dated", "top_block", { section: "References" }]);
  });
});
