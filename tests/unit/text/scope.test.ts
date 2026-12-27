import { describe, expect, it } from "vitest";
import { positionAt } from "../../../src/text/decode.js";
import { findScope, splitLines } from "../../../src/text/scope.js";
import type { Region, ScopeResult } from "../../../src/text/scope.js";
import type { Format } from "../../../src/rules/schema.js";

const BEGIN = "<!-- claims-lint: begin -->";
const END = "<!-- claims-lint: end -->";

function scope(
  src: string,
  o: { format?: Format; mode?: "auto" | "markers" | "whole"; requireMarkers?: boolean } = {},
): ScopeResult {
  return findScope(src, {
    format: o.format ?? "md",
    mode: o.mode ?? "auto",
    requireMarkers: o.requireMarkers ?? false,
  });
}

/** The region that covers `inner` (an exact piece of src) on lines a to b. */
function reg(src: string, inner: string, firstLine: number, lastLine: number): Region {
  const start = src.indexOf(inner);
  return { start, end: start + inner.length, firstLine, lastLine };
}

function nsz11(line: number, detail: string): ScopeResult {
  return { ok: false, code: "NSZ-11", line, detail };
}

describe("splitLines", () => {
  it("ends a line at LF, CRLF or CR, and a final break starts no line", () => {
    expect(splitLines("a\nb\r\nc\rd\n")).toEqual([
      { start: 0, end: 1 },
      { start: 2, end: 3 },
      { start: 5, end: 6 },
      { start: 7, end: 8 },
    ]);
    expect(splitLines("")).toEqual([{ start: 0, end: 0 }]);
    expect(splitLines("a\n\n")).toEqual([
      { start: 0, end: 1 },
      { start: 2, end: 2 },
    ]);
  });
});

describe("T-SCOPE-01: two regions", () => {
  const src = ["Intro", BEGIN, "One.", END, "Middle", BEGIN, "Two.", "Three.", END, "Tail", ""].join("\n");

  it("returns each marked region, starting after begin and ending before end", () => {
    expect(scope(src)).toEqual({
      ok: true,
      used: "markers",
      regions: [reg(src, "One.", 3, 3), reg(src, "Two.\nThree.", 7, 8)],
    });
  });

  it("returns the same regions in `markers` mode and with --require-markers", () => {
    const want = scope(src);
    expect(scope(src, { mode: "markers" })).toEqual(want);
    expect(scope(src, { requireMarkers: true })).toEqual(want);
  });

  it("accepts spaces and tabs around each part of a marker and around the line", () => {
    const s = "  <!--\tclaims-lint :  begin\t-->  \nx\n\t<!--claims-lint:end-->\t\n";
    expect(scope(s)).toEqual({ ok: true, used: "markers", regions: [reg(s, "x", 2, 2)] });
  });

  it("returns an empty region, with no lines, between adjacent markers", () => {
    const s = `${BEGIN}\n${END}\n`;
    expect(scope(s)).toEqual({
      ok: true,
      used: "markers",
      regions: [{ start: BEGIN.length + 1, end: BEGIN.length + 1, firstLine: 2, lastLine: 1 }],
    });
  });

  it("`whole` mode returns the whole file even when it holds markers", () => {
    expect(scope(src, { mode: "whole" })).toEqual({
      ok: true,
      used: "whole",
      regions: [{ start: 0, end: src.length - 1, firstLine: 1, lastLine: 10 }],
    });
  });
});

describe("T-SCOPE-02: unbalanced markers", () => {
  it("names the line of a begin that is never closed", () => {
    expect(scope(`a\n${BEGIN}\nb\n`)).toEqual(nsz11(2, "begin without end"));
  });

  it("names the line of an end that has no begin", () => {
    expect(scope(`a\n${END}\nb\n`)).toEqual(nsz11(2, "end without begin"));
  });

  it("reports an end after a closed region as an end without begin", () => {
    expect(scope([BEGIN, "x", END, "y", END].join("\n"))).toEqual(nsz11(5, "end without begin"));
  });

  it("reports marker errors in .txt files too", () => {
    expect(scope(`${END}\n`, { format: "txt" })).toEqual(nsz11(1, "end without begin"));
  });
});

describe("T-SCOPE-03: nested markers", () => {
  it("names the line of the inner begin and the line the region opened", () => {
    const s = ["a", BEGIN, "b", "c", BEGIN, "d", END, END].join("\n");
    expect(scope(s)).toEqual(nsz11(5, "begin inside the region opened at line 2"));
  });
});

describe("T-SCOPE-04: markers required", () => {
  it("is NSZ-06 with --require-markers and no marker", () => {
    expect(scope("No markers here.\n", { requireMarkers: true })).toEqual({ ok: false, code: "NSZ-06" });
  });

  it("is NSZ-06 in `markers` mode and no marker", () => {
    expect(scope("No markers here.\n", { mode: "markers" })).toEqual({ ok: false, code: "NSZ-06" });
    expect(scope("x\n", { mode: "markers", format: "txt" })).toEqual({ ok: false, code: "NSZ-06" });
  });

  it("does not require them in `whole` mode, or in `auto` without the flag", () => {
    expect(scope("x", { mode: "whole", requireMarkers: true }).ok).toBe(true);
    expect(scope("x").ok).toBe(true);
  });

  it("reports a marker error before the missing markers", () => {
    expect(scope(`${END}\n`, { mode: "markers" })).toEqual(nsz11(1, "end without begin"));
  });
});

describe("T-SCOPE-05: inline and unknown markers", () => {
  it("marker text that shares its line with anything else is an error", () => {
    const d = "marker must be alone on its line";
    expect(scope(`a\ntext ${BEGIN}\n`)).toEqual(nsz11(2, d));
    expect(scope(`a\n${BEGIN} text\n`)).toEqual(nsz11(2, d));
    expect(scope(`${BEGIN}${BEGIN}\n`)).toEqual(nsz11(1, d));
    expect(scope(`a\n<!-- other --> ${END}\n`)).toEqual(nsz11(2, d));
    expect(scope(`a\n> ${END}\n`)).toEqual(nsz11(2, d));
  });

  it("a comment that starts with claims-lint and is not a marker is an error, in any case", () => {
    const d = 'unknown marker; expected "claims-lint: begin" or "claims-lint: end"';
    for (const c of [
      "<!-- claims-lint: start -->",
      "<!-- claims-lint: Begin -->",
      "<!-- claims-lint: BEGIN -->",
      "<!-- Claims-Lint: begin -->",
      "<!-- claims-lint begin -->",
      "<!-- claims-lint: begin now -->",
      "<!-- claims-lint -->",
      "<!--claims-lint: skip-->",
      "<!-- claims-lint: begin",
    ]) {
      expect(scope(`a\n${c}\n`)).toEqual(nsz11(2, d));
      expect(scope(`a\n${c}\n`, { format: "txt" })).toEqual(nsz11(2, d));
    }
  });

  it("is looked for in `auto` and in `markers` mode", () => {
    for (const mode of ["auto", "markers"] as const) {
      expect(scope(`x <!-- claims-lint: begin -->`, { mode })).toEqual(nsz11(1, "marker must be alone on its line"));
    }
  });

  it("an ordinary comment, and the name in ordinary prose, are not markers", () => {
    const s = "We run claims-lint on this file. <!-- an ordinary comment --> The tool is called claims-lint: begin soon.\n<!-- note: claims-lint --> x\n";
    expect(scope(s)).toEqual({ ok: true, used: "whole", regions: [{ start: 0, end: s.length - 1, firstLine: 1, lastLine: 2 }] });
  });
});

describe("T-SCOPE-06: original line numbers", () => {
  it("gives the line numbers of the file, and offsets that lie on those lines", () => {
    const src = ["---", "title: x", "---", "", "Quoted words.", BEGIN, "Mine, line seven.", "Mine, line eight.", END, "More quoted."].join("\n");
    const r = scope(src);
    expect(r).toEqual({
      ok: true,
      used: "markers",
      regions: [reg(src, "Mine, line seven.\nMine, line eight.", 7, 8)],
      frontMatter: { firstLine: 1, lastLine: 3 },
    });
    if (!r.ok || r.regions[0] === undefined) throw new Error("not ok");
    expect(positionAt(src, r.regions[0].start)).toEqual({ line: 7, col: 1 });
    expect(positionAt(src, r.regions[0].end)).toEqual({ line: 8, col: 18 });
  });
});

describe("T-SCOPE-05: a marker comment split over lines", () => {
  const d = 'unknown marker; expected "claims-lint: begin" or "claims-lint: end"';

  it("is an error at the line that opens it, not an ordinary comment", () => {
    expect(scope("a\n<!--\nclaims-lint: begin\n-->\nx")).toEqual(nsz11(2, d));
    expect(scope([BEGIN, "x", END, "<!-- ", "", "  Claims-Lint: begin", "-->"].join("\n"))).toEqual(nsz11(4, d));
  });

  it("does not touch a comment that starts with something else", () => {
    const s = "<!--\nsee claims-lint: begin\n-->\nx";
    expect(scope(s)).toEqual({ ok: true, used: "whole", regions: [reg(s, s, 1, 4)] });
  });
});

describe("T-SCOPE-07: a marker inside a fenced code block", () => {
  const d = "marker inside a code block";

  it("is an error naming the line, whichever the marker", () => {
    expect(scope(["a", "```", BEGIN, "```"].join("\n"))).toEqual(nsz11(3, d));
    expect(scope(["a", "~~~md", END, "~~~"].join("\n"))).toEqual(nsz11(3, d));
    expect(scope(["a", "````", "```", BEGIN, "````", ""].join("\n"))).toEqual(nsz11(4, d));
  });

  it("is an error inside a fence in a quote or a list, and in an unclosed fence", () => {
    expect(scope(["> ```", `> ${BEGIN}`, "> ```"].join("\n"))).toEqual(nsz11(2, d));
    expect(scope(["- item", "  ```", `  ${BEGIN}`, "  ```"].join("\n"))).toEqual(nsz11(3, d));
    expect(scope(["```", BEGIN].join("\n"))).toEqual(nsz11(2, d));
  });

  it("is an error inside a fence even in the middle of a marked region", () => {
    expect(scope([BEGIN, "```", END, "```", END].join("\n"))).toEqual(nsz11(3, d));
  });

  it("an unknown marker inside a fence is the unknown-marker error", () => {
    expect(scope(["```", "<!-- claims-lint: skip -->", "```"].join("\n"))).toEqual(
      nsz11(2, 'unknown marker; expected "claims-lint: begin" or "claims-lint: end"'),
    );
  });

  it("is ordinary after the fence closes, and in a .txt file", () => {
    const s = ["```", "code", "```", BEGIN, "x", END].join("\n");
    expect(scope(s)).toEqual({ ok: true, used: "markers", regions: [reg(s, "x", 5, 5)] });
    const t = ["```", BEGIN, "x", END, "```"].join("\n");
    expect(scope(t, { format: "txt" })).toEqual({ ok: true, used: "markers", regions: [reg(t, "x", 3, 3)] });
  });

  it("goes by where Markdown ends the fence, not by the next line of backticks", () => {
    // neither an indented fence nor one behind a quote mark closes the block
    expect(scope(["```", "    ```", BEGIN, "```", "x"].join("\n"))).toEqual(nsz11(3, d));
    expect(scope(["```", "> ```", BEGIN, "```", "x"].join("\n"))).toEqual(nsz11(3, d));
    // the end of a list item closes its fence, and four spaces after a blank line open none
    const list = ["- a", "  ```", "  code", "", BEGIN, "x", END].join("\n");
    expect(scope(list)).toEqual({ ok: true, used: "markers", regions: [reg(list, "x", 6, 6)] });
    const indented = ["a", "", "    ```", "", BEGIN, "x", END].join("\n");
    expect(scope(indented)).toEqual({ ok: true, used: "markers", regions: [reg(indented, "x", 6, 6)] });
  });

  it("is a marker when it is only indented: leading whitespace is allowed (2.2)", () => {
    const s = ["a", "", `    ${BEGIN}`, "x", `    ${END}`].join("\n");
    expect(scope(s)).toEqual({ ok: true, used: "markers", regions: [reg(s, "x", 4, 4)] });
  });

  it("counts lines from the top of a file with front matter, which opens no fence", () => {
    const fm = ["---", "a: |", "  ```", "---"];
    expect(scope([...fm, "```", BEGIN, "```"].join("\n"))).toEqual(nsz11(6, d));
    const ok = [...fm, BEGIN, "x", END].join("\n");
    expect(scope(ok)).toEqual({
      ok: true,
      used: "markers",
      regions: [{ start: ok.lastIndexOf("x"), end: ok.lastIndexOf("x") + 1, firstLine: 6, lastLine: 6 }],
      frontMatter: { firstLine: 1, lastLine: 4 },
    });
  });

  it("a backtick line with a backtick after the fence is inline code, not a fence", () => {
    const s = ["```code``` not a fence", BEGIN, "x", END].join("\n");
    expect(scope(s)).toEqual({ ok: true, used: "markers", regions: [reg(s, "x", 3, 3)] });
  });
});

describe("T-SCOPE-08: no markers, auto", () => {
  it("returns the whole file as `whole`, which the header says is a file with no markers", () => {
    const s = "First line.\nSecond line.\n";
    expect(scope(s)).toEqual({
      ok: true,
      used: "whole",
      regions: [{ start: 0, end: s.length - 1, firstLine: 1, lastLine: 2 }],
    });
  });

  it("returns the marked regions only when there is any marker", () => {
    const s = `Quoted.\n${BEGIN}\nMine.\n${END}\n`;
    const r = scope(s);
    expect(r).toEqual({ ok: true, used: "markers", regions: [reg(s, "Mine.", 3, 3)] });
  });
});

describe("T-SCOPE-09: front matter", () => {
  it("is left out of `whole` scope, and reported", () => {
    const s = "---\ntitle: Claim\ntags: [a]\n---\nBody text.\nMore.\n";
    expect(scope(s)).toEqual({
      ok: true,
      used: "whole",
      regions: [{ start: s.indexOf("Body"), end: s.length - 1, firstLine: 5, lastLine: 6 }],
      frontMatter: { firstLine: 1, lastLine: 4 },
    });
  });

  it("may close with `...`", () => {
    const s = "---\na: b\n...\nBody\n";
    expect(scope(s)).toEqual({
      ok: true,
      used: "whole",
      regions: [{ start: s.indexOf("Body"), end: s.length - 1, firstLine: 4, lastLine: 4 }],
      frontMatter: { firstLine: 1, lastLine: 3 },
    });
  });

  it("is not front matter without a closing line, or away from line 1, or in a .txt file", () => {
    const open = "---\ntitle: x\nBody\n";
    expect(scope(open)).toEqual({ ok: true, used: "whole", regions: [{ start: 0, end: open.length - 1, firstLine: 1, lastLine: 3 }] });
    const late = "\n---\na: b\n---\nBody\n";
    expect(scope(late)).toEqual({ ok: true, used: "whole", regions: [{ start: 0, end: late.length - 1, firstLine: 1, lastLine: 5 }] });
    const txt = "---\na: b\n---\nBody\n";
    expect(scope(txt, { format: "txt" })).toEqual({ ok: true, used: "whole", regions: [{ start: 0, end: txt.length - 1, firstLine: 1, lastLine: 4 }] });
    const trailing = "--- \na: b\n---\nBody\n";
    expect(scope(trailing)).toEqual({ ok: true, used: "whole", regions: [{ start: 0, end: trailing.length - 1, firstLine: 1, lastLine: 4 }] });
  });

  it("leaves an empty region when the front matter is the whole file", () => {
    const s = "---\na: b\n---\n";
    expect(scope(s)).toEqual({
      ok: true,
      used: "whole",
      regions: [{ start: s.length - 1, end: s.length - 1, firstLine: 4, lastLine: 3 }],
      frontMatter: { firstLine: 1, lastLine: 3 },
    });
  });

  it("is also reported next to marked regions", () => {
    const s = `---\na: b\n---\n${BEGIN}\nx\n${END}\n`;
    expect(scope(s)).toEqual({
      ok: true,
      used: "markers",
      regions: [reg(s, "x", 5, 5)],
      frontMatter: { firstLine: 1, lastLine: 3 },
    });
  });
});

describe("the first of two errors in one file is the one reported", () => {
  it("is the error on the earlier line, whatever its kind", () => {
    expect(scope(["a", END, "b", `x ${BEGIN}`].join("\n"))).toEqual(nsz11(2, "end without begin"));
    expect(scope(["a", `x ${BEGIN}`, "b", END].join("\n"))).toEqual(nsz11(2, "marker must be alone on its line"));
    expect(scope(["a", BEGIN, "b", `x ${END}`].join("\n"))).toEqual(nsz11(2, "begin without end"));
    expect(scope([BEGIN, "```", "<!-- claims-lint: oops -->", "```", END, END].join("\n"))).toEqual(
      nsz11(3, 'unknown marker; expected "claims-lint: begin" or "claims-lint: end"'),
    );
  });
});

describe("T-SCOPE-10: ranges for the header", () => {
  it("gives first and last line of each region, whole or marked", () => {
    const s = ["a", BEGIN, "b", "c", "d", END, "e", BEGIN, "f", END].join("\n");
    const r = scope(s);
    expect(r.ok && r.regions.map((x) => [x.firstLine, x.lastLine])).toEqual([
      [3, 5],
      [9, 9],
    ]);
    const w = scope(s, { mode: "whole" });
    expect(w.ok && w.regions.map((x) => [x.firstLine, x.lastLine])).toEqual([[1, 10]]);
  });

  it("a .txt marker line in whole scope stays in the region", () => {
    const s = `a\n${BEGIN}\nb\n${END}\n`;
    expect(scope(s, { mode: "whole", format: "txt" })).toEqual({
      ok: true,
      used: "whole",
      regions: [{ start: 0, end: s.length - 1, firstLine: 1, lastLine: 4 }],
    });
  });
});

describe("T-SCOPE-11: `whole` ignores markers, and every mistake in them", () => {
  const broken: [string, string][] = [
    ["begin without end", `a\n${BEGIN}\nb`],
    ["end without begin", `a\n${END}\nb`],
    ["nested", `${BEGIN}\n${BEGIN}\na\n${END}`],
    ["inside a line", `a ${BEGIN} b`],
    ["mistyped", "a\n<!-- claims-lint: Begin -->\nb"],
    ["split over lines", "a\n<!--\nclaims-lint: begin\n-->\nb"],
    ["inside a code block", `a\n\n\`\`\`\n${BEGIN}\n\`\`\`\n\nb`],
  ];
  it.each(broken)("%s: the whole file is checked, and `auto` still reports it", (_, s) => {
    for (const format of ["md", "txt"] as const) {
      if (format === "txt" && s.includes("```")) continue; // no code blocks in .txt: an open region
      const lines = s.split("\n").length;
      expect(scope(s, { mode: "whole", format })).toEqual({
        ok: true,
        used: "whole",
        regions: [{ start: 0, end: s.length, firstLine: 1, lastLine: lines }],
      });
      expect(scope(s, { format })).toMatchObject({ ok: false, code: "NSZ-11" });
    }
  });
});
