import { describe, expect, it } from "vitest";
import { isBullet, isTxtHeading, paragraphs } from "../../../src/text/segment.js";
import { mapped } from "../../../src/text/normalize.js";
import type { Paragraph, Span } from "../../../src/text/types.js";
import type { Format } from "../../../src/rules/schema.js";

/** The span of the nth occurrence of `sub` in `text`. */
function sp(text: string, sub: string, nth = 0): Span {
  let at = -1;
  for (let i = 0; i <= nth; i++) {
    at = text.indexOf(sub, at + 1);
    if (at === -1) throw new Error(`no occurrence ${nth} of ${JSON.stringify(sub)}`);
  }
  return { start: at, end: at + sub.length };
}

function run(
  text: string,
  o: { format?: Format; newlineIsBoundary?: boolean; abbreviations?: string[] } = {},
): Paragraph[] {
  return paragraphs(mapped(text), {
    format: o.format ?? "txt",
    newlineIsBoundary: o.newlineIsBoundary ?? false,
    abbreviations: o.abbreviations ?? [],
  });
}

function para(text: string, whole: string, segs: string[]): Paragraph {
  const w = sp(text, whole);
  return { ...w, segments: segs.map((s) => sp(text, s)) };
}

describe("T-SEG-01: sentence split", () => {
  it("ends a segment at . ! ? followed by whitespace or the end", () => {
    const t = "We shipped it. Then we left! Why? Because.";
    expect(run(t)).toEqual([para(t, t, ["We shipped it.", "Then we left!", "Why?", "Because."])]);
  });

  it("leaves out surrounding whitespace and returns nothing for an empty text", () => {
    const t = "  \n\n  Hello there.   Bye.  \n\n\n   ";
    expect(run(t)).toEqual([para(t, "Hello there.   Bye.", ["Hello there.", "Bye."])]);
    expect(run("")).toEqual([]);
    expect(run(" \n \n")).toEqual([]);
  });

  it("splits paragraphs at blank lines, including lines of only whitespace", () => {
    const t = "One.\n\nTwo.\n \t \nThree. Four.";
    expect(run(t)).toEqual([
      para(t, "One.", ["One."]),
      para(t, "Two.", ["Two."]),
      para(t, "Three. Four.", ["Three.", "Four."]),
    ]);
  });

  it("ends a segment at a . ! ? that is followed by a closing quote or bracket, then white space (4.6 rule 1)", () => {
    const t = 'He said "go." Then left (really!) today. End.';
    expect(run(t)).toEqual([para(t, t, ['He said "go."', "Then left (really!) today.", "End."])]);
  });
});

describe("T-SEG-02: abbreviations and initials", () => {
  it("does not split after a listed abbreviation, an initial or one after a bracket", () => {
    const t = "Dr. Smith met J. Doe at Example Inc. today (E.g. in Spain). Done.";
    expect(run(t)).toEqual([
      para(t, t, ["Dr. Smith met J. Doe at Example Inc. today (E.g. in Spain).", "Done."]),
    ]);
  });

  it("compares the list without regard to case", () => {
    const t = "Ask MR. Jones, ETC. and VS. Then stop.";
    expect(run(t)).toEqual([para(t, t, ["Ask MR. Jones, ETC. and VS. Then stop."])]);
  });

  it("knows the whole built-in list", () => {
    const list = [
      "e.g.", "i.e.", "etc.", "vs.", "Inc.", "Ltd.", "Co.", "Corp.", "Mr.", "Ms.", "Mrs.",
      "Dr.", "Sr.", "Jr.", "St.", "No.", "U.S.", "a.m.", "p.m.", "Bros.", "approx.",
      "Jan.", "Feb.", "Mar.", "Apr.", "May.", "Jun.", "Jul.", "Aug.", "Sep.", "Sept.", "Oct.", "Nov.", "Dec.",
    ];
    for (const a of list) {
      const t = `see ${a} next. Last.`;
      expect(run(t)).toEqual([para(t, t, [`see ${a} next.`, "Last."])]);
    }
  });

  it("splits at a lower-case or longer word that only looks like an initial", () => {
    const t = "It was J. Then AB. Then c. End.";
    expect(run(t)).toEqual([para(t, t, ["It was J. Then AB.", "Then c.", "End."])]);
  });

  it("does not apply the list to ! or ?", () => {
    const t = "Really etc.? Yes! Fine.";
    expect(run(t)).toEqual([para(t, t, ["Really etc.?", "Yes!", "Fine."])]);
  });
});

describe("T-SEG-03: dots inside a token are not boundaries", () => {
  it("keeps Node.js, 18.0 and .NET in one segment", () => {
    const t = "We run Node.js 18.0 and .NET 8 daily. Next.";
    expect(run(t)).toEqual([para(t, t, ["We run Node.js 18.0 and .NET 8 daily.", "Next."])]);
  });

  it("does not split at ; : , or parentheses", () => {
    const t = "Done; next: (a, b) then c";
    expect(run(t)).toEqual([para(t, t, [t])]);
  });
});

describe("T-SEG-04: list items, headings and table rows start a segment", () => {
  it("cuts before each such line, whatever the line-break setting", () => {
    const t =
      "intro line\n- Python\n- SQL\n* Go\n+ Rust\n1. one\n2) two\n\u2022 dot\n| a | b |\n# Title\nplain tail";
    const segs = [
      "intro line", "- Python", "- SQL", "* Go", "+ Rust", "1. one", "2) two", "\u2022 dot",
      "| a | b |", "# Title\nplain tail",
    ];
    expect(run(t, { format: "md" })).toEqual([para(t, t, segs)]);
    expect(run(t, { format: "md", newlineIsBoundary: true })).toEqual([
      para(t, t, [...segs.slice(0, 9), "# Title", "plain tail"]),
    ]);
  });

  it("does not end a segment at the dot of a numbered list marker", () => {
    const t = "1. First item\n  2. Second item.\n10. Tenth";
    expect(run(t, { format: "md" })).toEqual([para(t, t, ["1. First item", "2. Second item.", "10. Tenth"])]);
  });

  it("does not take a hyphen or a number inside a line, or without a space, for a list item", () => {
    const t = "pay\n-5 degrees\n3.5 million\n*bold*\n#hashtag\nlast";
    expect(run(t, { format: "md" })).toEqual([para(t, t, [t])]);
  });
});

describe("T-SEG-05: a line break is a space unless asked", () => {
  it("joins a hard-wrapped claim into one segment by default", () => {
    const t = "Across all my years there I mentored nine\nengineers at the company Acme.\nThe next sentence is here with more words";
    expect(run(t)).toEqual([
      para(t, t, [
        "Across all my years there I mentored nine\nengineers at the company Acme.",
        "The next sentence is here with more words",
      ]),
    ]);
  });

  it("splits at every line break when newline_is_boundary is true", () => {
    const t = "Across all my years there I mentored nine\nengineers at the company Acme.\nThe next sentence is here with more words";
    expect(run(t, { newlineIsBoundary: true })).toEqual([
      para(t, t, [
        "Across all my years there I mentored nine",
        "engineers at the company Acme.",
        "The next sentence is here with more words",
      ]),
    ]);
  });
});

describe("T-SEG-07: a listed abbreviation widens a window, an unlisted one narrows it", () => {
  it("does not split a real sentence that ends with a listed abbreviation", () => {
    const t = "I worked at Example Inc. Then I left.";
    expect(run(t)).toEqual([para(t, t, [t])]);
  });

  it("splits a sentence at an unlisted abbreviation, until the rules file lists it", () => {
    const t = "Example Assoc. hired me.";
    expect(run(t)).toEqual([para(t, t, ["Example Assoc.", "hired me."])]);
    expect(run(t, { abbreviations: ["Assoc."] })).toEqual([para(t, t, [t])]);
    // an entry counts with or without its final dot, and without regard to case
    expect(run(t, { abbreviations: ["assoc"] })).toEqual([para(t, t, [t])]);
    expect(run("An (Assoc. of x) met. End.", { abbreviations: ["ASSOC"] })).toEqual([
      para("An (Assoc. of x) met. End.", "An (Assoc. of x) met. End.", ["An (Assoc. of x) met.", "End."]),
    ]);
  });
});

describe("T-SEG-09: a .txt file converted from .docx has no blank lines", () => {
  const t = [
    "Jane Doe",
    "Experience",
    "Larkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023",
    "- Built pipelines.",
    "- Mentored 4 engineers.",
    "Placed through Quillon Talent.",
    "Education",
    "State University, BS Statistics, 2012",
  ].join("\n");

  it("starts a paragraph at a heading and at a non-bullet line after a bullet", () => {
    const body = "Experience\nLarkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023\n- Built pipelines.\n- Mentored 4 engineers.";
    const edu = "Education\nState University, BS Statistics, 2012";
    expect(run(t)).toEqual([
      para(t, "Jane Doe", ["Jane Doe"]),
      {
        ...sp(t, body),
        segments: [
          sp(t, "Experience\nLarkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023"),
          sp(t, "- Built pipelines."),
          sp(t, "- Mentored 4 engineers."),
        ],
      },
      para(t, "Placed through Quillon Talent.", ["Placed through Quillon Talent."]),
      { ...sp(t, edu), segments: [sp(t, edu)] },
    ]);
  });

  it("applies the two extra rules to txt only", () => {
    expect(run(t, { format: "md" })).toEqual([
      {
        ...sp(t, t),
        segments: [
          sp(t, "Jane Doe\nExperience\nLarkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023"),
          sp(t, "- Built pipelines."),
          sp(t, "- Mentored 4 engineers."),
          sp(t, "Placed through Quillon Talent."),
          sp(t, "Education\nState University, BS Statistics, 2012"),
        ],
      },
    ]);
  });
});

describe("isBullet and isTxtHeading (DESIGN.md 2.5, 4.6)", () => {
  it("knows every list marker, after spaces or a tab", () => {
    for (const l of ["- a", "* a", "+ a", "\u2022 a", "1. a", "12) a", "  - a", "\t\u2022\ta", "-", "3."]) {
      expect(isBullet(l)).toBe(true);
    }
    for (const l of ["-a", "*a*", "1.5 a", "a - b", "", "1 a", "#x", "\u2013 a"]) {
      expect(isBullet(l)).toBe(false);
    }
  });

  it("takes a short line without closing punctuation for a heading", () => {
    expect(isTxtHeading("Experience")).toBe(true);
    expect(isTxtHeading("  Work Experience  ")).toBe(true);
    expect(isTxtHeading("A".repeat(30))).toBe(true);
    expect(isTxtHeading("A".repeat(31))).toBe(false);
    expect(isTxtHeading("\u{1F600}".repeat(30))).toBe(true);
    for (const end of [".", "!", "?", ":", ";", ","]) expect(isTxtHeading("Skills" + end)).toBe(false);
    expect(isTxtHeading("- Python")).toBe(false);
    expect(isTxtHeading("   ")).toBe(false);
    expect(isTxtHeading("")).toBe(false);
    expect(isTxtHeading("Skills (see below)")).toBe(true);
  });
});
