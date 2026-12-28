import { describe, expect, it } from "vitest";
import { compileTerm, findTerm } from "../../../src/match/terms.js";
import { mapped, normalize } from "../../../src/text/normalize.js";
import type { Span } from "../../../src/text/types.js";
import type { CaseMode } from "../../../src/rules/schema.js";
import { mustFailFixtures } from "./examples.js";
import { limitMs } from "../../speed.js";

function find(term: string, text: string, mode: CaseMode = "insensitive"): Span[] {
  return findTerm(compileTerm(term, mode), text);
}

/** Spans of the given substrings, searched in order. */
function at(text: string, ...subs: string[]): Span[] {
  let from = 0;
  return subs.map((s) => {
    const i = text.indexOf(s, from);
    if (i === -1) throw new Error(`missing ${s}`);
    from = i + s.length;
    return { start: i, end: i + s.length };
  });
}

describe("T-TERM-01: letter and digit edges", () => {
  it("needs a non-letter, non-digit before and after a term that starts and ends with one", () => {
    const t = "cat concat cats cat.";
    expect(find("cat", t)).toEqual([{ start: 0, end: 3 }, { start: 16, end: 19 }]);
    expect(find("w1", "w12 xw1 w1")).toEqual([{ start: 8, end: 10 }]);
    expect(find("cat", "\u00E9cat cat\u00E9 \u4E16cat")).toEqual([]);
  });
});

describe("T-TERM-02: punctuation edges", () => {
  it("checks no edge that is punctuation: C#, .NET, 5+", () => {
    expect(find("C#", "xC# C#sharp C#")).toEqual([{ start: 4, end: 6 }, { start: 12, end: 14 }]);
    // .NET starts with punctuation, so ASP.NET matches; it ends with a letter, so .NETx does not
    expect(find(".NET", "ASP.NET and .NETx and .NET.")).toEqual([
      { start: 3, end: 7 },
      { start: 22, end: 26 },
    ]);
    // a digit before "5+" blocks it; a letter after it does not
    expect(find("5+", "15+ 5+x 5+")).toEqual([{ start: 4, end: 6 }, { start: 8, end: 10 }]);
  });
});

describe("T-TERM-03: whitespace and line-break flex", () => {
  it("lets a run of whitespace in the term match any run holding at most one line break", () => {
    const t = "Larkspur Analytics | Larkspur   Analytics | Larkspur\nAnalytics | Larkspur \n  Analytics";
    const want = at(t, "Larkspur Analytics", "Larkspur   Analytics", "Larkspur\nAnalytics", "Larkspur \n  Analytics");
    expect(find("Larkspur Analytics", t)).toEqual(want);
    expect(find("Larkspur\nAnalytics", t)).toEqual(want);
    expect(find("Larkspur \t Analytics", t)).toEqual(want);
  });

  it("never matches across a blank line, or without whitespace", () => {
    expect(find("Larkspur Analytics", "Larkspur\n\nAnalytics")).toEqual([]);
    expect(find("Larkspur Analytics", "Larkspur\n  \nAnalytics")).toEqual([]);
    expect(find("Larkspur Analytics", "Larkspur\n\n\nAnalytics")).toEqual([]);
    expect(find("Larkspur Analytics", "LarkspurAnalytics")).toEqual([]);
  });

  it("takes a run whole: two parts of a term never share one", () => {
    expect(find("a - b", "a b, a   b, a -b, a - b, a  -\n b")).toEqual([
      { start: 18, end: 23 },
      { start: 25, end: 32 },
    ]);
    expect(find(" - ", "one two   three - four")).toEqual([{ start: 15, end: 18 }]);
  });
});

describe("T-TERM-04: hyphen flex", () => {
  it("matches a hyphen, a hyphen and a line break, or a single run of whitespace", () => {
    const t = "best-in-class, best in class, best-in-\nclass, best  in\tclass, best-\nin-class";
    expect(find("best-in-class", t)).toEqual(
      at(t, "best-in-class", "best in class", "best-in-\nclass", "best  in\tclass", "best-\nin-class"),
    );
  });

  it("does not match a doubled hyphen, a blank line or a joined word", () => {
    expect(find("best-in-class", "best--in-class")).toEqual([]);
    expect(find("best-in-class", "best-in-\n\nclass")).toEqual([]);
    expect(find("best-in-class", "bestinclass")).toEqual([]);
  });

  it("is only a hyphen at the edge of a term, or beside whitespace or another hyphen", () => {
    expect(find("-free", "sugar free, sugar-free, sugar-\nfree")).toEqual([
      { start: 17, end: 22 },
      { start: 29, end: 35 },
    ]);
    expect(find("well-", "well done, well-made")).toEqual([{ start: 11, end: 16 }]);
    expect(find("-", "a b-c")).toEqual([{ start: 3, end: 4 }]);
    expect(find("a--b", "a  b a--b")).toEqual([{ start: 5, end: 9 }]);
    expect(find("a- b", "a b a-\nb a- b")).toEqual([{ start: 4, end: 8 }, { start: 9, end: 13 }]);
  });
});

describe("matching is linear", () => {
  it("in the length of a run of spaces, whatever the term's hyphens and spaces", () => {
    const text = "a" + " ".repeat(200_000) + "c";
    const t0 = performance.now();
    for (const term of ["a b", "a-b", "a - b", "a - - b", " b", "-b", "- b", "a -"]) {
      expect(find(term, text), term).toEqual([]);
    }
    expect(performance.now() - t0).toBeLessThan(limitMs(2000));
  });
});

describe("T-TERM-05: no stemming", () => {
  it("misses launched for launch and contractor for contract; a written-out family matches", () => {
    expect(find("launch", "We launched it")).toEqual([]);
    expect(find("contract", "A contractor")).toEqual([]);
    expect(find("launched", "We launched it")).toEqual([{ start: 3, end: 11 }]);
    expect(find("launch", "launch.")).toEqual([{ start: 0, end: 6 }]);
  });
});

describe("T-TERM-06: case", () => {
  it("ignores case by default, by simple case folding", () => {
    expect(find("Larkspur", "LARKSPUR larkspur LarkSpur")).toEqual([
      { start: 0, end: 8 },
      { start: 9, end: 17 },
      { start: 18, end: 26 },
    ]);
    // U+017F (long s) folds to s, U+212A (Kelvin sign) to k
    expect(find("sk", "\u017F\u212A")).toEqual([{ start: 0, end: 2 }]);
  });

  it("keeps case when the rule is sensitive", () => {
    expect(find("Larkspur", "LARKSPUR larkspur Larkspur", "sensitive")).toEqual([{ start: 18, end: 26 }]);
    expect(find("K", "k K", "sensitive")).toEqual([{ start: 2, end: 3 }]);
  });
});

describe("a term is never a pattern", () => {
  it("matches a.b, (x), 5+, [y] and \\d as written", () => {
    expect(find("a.b", "a.b axb")).toEqual([{ start: 0, end: 3 }]);
    expect(find("(x)", "(x) x")).toEqual([{ start: 0, end: 3 }]);
    expect(find("5+", "5+ 55 5")).toEqual([{ start: 0, end: 2 }]);
    expect(find("[y]", "[y] y")).toEqual([{ start: 0, end: 3 }]);
    expect(find("\\d", "\\d 5")).toEqual([{ start: 0, end: 2 }]);
    expect(find("a|b", "a|b a b")).toEqual([{ start: 0, end: 3 }]);
    expect(find(".*", "x.*y xyz")).toEqual([{ start: 1, end: 3 }]);
    expect(find("a/b", "a/b")).toEqual([{ start: 0, end: 3 }]);
    expect(find("^x$", "^x$ x")).toEqual([{ start: 0, end: 3 }]);
    expect(find("{2}", "a{2}")).toEqual([{ start: 1, end: 4 }]);
  });
});

describe("normalisation of terms and results", () => {
  it("normalises the term as the text is", () => {
    const text = normalize(mapped("He said don\u2019t, best\u2010in\u2010class.")).text;
    expect(find("don\u2019t", text)).toEqual([{ start: 8, end: 13 }]);
    expect(find("best\u00AD-in\u2011class", text)).toEqual([{ start: 15, end: 28 }]);
    expect(find("\uFF23\uFF03", "C#")).toEqual([{ start: 0, end: 2 }]);
  });

  it("matches nothing for a term that is empty after normalisation", () => {
    expect(find("\u200B", "abc")).toEqual([]);
    expect(find("", "abc")).toEqual([]);
  });

  // DESIGN.md 4.4: every occurrence is found, overlapping ones too.
  it("returns matches in order of start, overlapping ones too", () => {
    expect(find("..", ".....")).toEqual([0, 1, 2, 3].map((i) => ({ start: i, end: i + 2 })));
    expect(find("a.a", "a.a.a.a")).toEqual([0, 2, 4].map((i) => ({ start: i, end: i + 3 })));
  });

  it("can be used again and again", () => {
    const m = compileTerm("cat", "insensitive");
    expect(findTerm(m, "cat cat")).toEqual([{ start: 0, end: 3 }, { start: 4, end: 7 }]);
    expect(findTerm(m, "cat cat")).toEqual([{ start: 0, end: 3 }, { start: 4, end: 7 }]);
  });
});

describe("the terms the examples' reasons quote", () => {
  it("are found in the text of every forbid fixture", () => {
    const forbid = mustFailFixtures().filter((f) => f.type === "forbid");
    expect(forbid.length).toBeGreaterThan(5);
    let quoted = 0;
    for (const f of forbid) {
      const text = normalize(mapped(f.text)).text;
      for (const m of f.reason.matchAll(/"([^"]+)"/g)) {
        quoted++;
        const found = findTerm(compileTerm(m[1] as string, f.caseMode), text);
        if (found.length === 0) {
          throw new Error(`${f.ruleId}: ${JSON.stringify(m[1])} not found in ${JSON.stringify(f.text)}`);
        }
      }
    }
    expect(quoted).toBeGreaterThanOrEqual(forbid.length);
  });
});

describe("T-TERM-07 (B-F1): every occurrence, overlapping ones too", () => {
  it("`go go` stands twice in `go go go`, and `a a` 99,999 times in 200 KB, in linear time", () => {
    expect(find("go go", "go go go")).toEqual([{ start: 0, end: 5 }, { start: 3, end: 8 }]);
    const text = "a ".repeat(100_000);
    const t0 = performance.now();
    expect(find("a a", text)).toHaveLength(99_999);
    expect(performance.now() - t0).toBeLessThan(limitMs(1000));
  });
  it("overlapping occurrences of terms with flexible hyphens and whitespace", () => {
    expect(find("a-a", "a-a-a")).toEqual([{ start: 0, end: 3 }, { start: 2, end: 5 }]);
    expect(find("a a", "a  a\na")).toEqual([{ start: 0, end: 4 }, { start: 3, end: 6 }]);
  });
  it("a boundary is still checked where the next occurrence begins", () => {
    expect(find("aa", "aaa")).toEqual([]);
    expect(find("aa", "aa aa")).toEqual([{ start: 0, end: 2 }, { start: 3, end: 5 }]);
  });
  it("does not start inside a surrogate pair", () => {
    expect(find("\u{1F600}", "\u{1F600}\u{1F600}")).toEqual([{ start: 0, end: 2 }, { start: 2, end: 4 }]);
  });
});

describe("T-TERM-04 (A-F10): a line break may stand between two hyphens", () => {
  it("a hyphen before another hyphen never stands for a space", () => {
    expect(find("go--go", "go -go go- go go--go")).toEqual([{ start: 14, end: 20 }]);
  });
  it("`world--class` matches `world-\\n-class` as well as `world--class` and `world--\\nclass`", () => {
    const t = "world--class, world-\n-class, world--\nclass";
    expect(find("world--class", t)).toEqual(at(t, "world--class", "world-\n-class", "world--\nclass"));
  });
  it("and still not a blank line, a space, or a single hyphen", () => {
    expect(find("world--class", "world-\n\n-class")).toEqual([]);
    expect(find("world--class", "world- -class")).toEqual([]);
    expect(find("world--class", "world-class")).toEqual([]);
  });
  it("a hyphen before whitespace stays a hyphen, and a run of whitespace stays a run", () => {
    expect(find("a- b", "a-\nb")).toEqual([{ start: 0, end: 4 }]);
    expect(find("a -b", "a\n-b")).toEqual([{ start: 0, end: 4 }]);
  });
});

describe("T-TERM-03 (A-F11): U+0085 is whitespace", () => {
  it("a term with a space matches across it, as across a line break or a no-break space", () => {
    expect(find("world class", "world\u0085class")).toEqual([{ start: 0, end: 11 }]);
    expect(find("world class", "world \u0085 class")).toEqual([{ start: 0, end: 13 }]);
    expect(find("world\u0085class", "world class")).toEqual([{ start: 0, end: 11 }]);
    expect(find("world-class", "world\u0085class")).toEqual([{ start: 0, end: 11 }]);
  });
  it("it is not a letter, so it ends a word", () => {
    expect(find("cat", "cat\u0085cat")).toEqual([{ start: 0, end: 3 }, { start: 4, end: 7 }]);
  });
});

describe("T-TERM-01 (A-F12): only Category Nd is a digit at an edge", () => {
  it("a term that starts and ends with another kind of number has no edge there", () => {
    expect(find("\u24EB", "a\u24EB \u24EBb")).toHaveLength(2);
  });
  it("a note mark, a circled number or a fraction after a term is no digit", () => {
    for (const mark of ["\u00b2", "\u2460", "\u24eb", "\u00bd", "\u2160"]) {
      expect(find("world-class", `world-class${mark}`), mark).toEqual([{ start: 0, end: 11 }]);
      expect(find("world-class", `${mark}world-class`), mark).toEqual([{ start: 1, end: 12 }]);
    }
  });
  it("a decimal digit of any script, and a letter, still are", () => {
    for (const d of ["2", "\u0663", "\u0967", "\uff12"]) {
      expect(find("world-class", `world-class${d}`), d).toEqual([]);
      expect(find("world-class", `${d}world-class`), d).toEqual([]);
    }
    expect(find("world-class", "world-classy")).toEqual([]);
  });
  it("a term that ends in a digit needs no digit after it", () => {
    expect(find("w1", "w1\u00b2")).toEqual([{ start: 0, end: 2 }]);
    expect(find("w1", "w12")).toEqual([]);
  });
});
