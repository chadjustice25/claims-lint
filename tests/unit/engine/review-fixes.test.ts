import { describe, expect, it } from "vitest";
import type { Checked } from "../../../src/engine/types.js";
import { judge, pieces } from "./pipeline.js";
import { allowEntry, at, brief, ceiling, fileOf, forbid, requireWith, run, runChecked } from "./rules.js";

// The findings of the outside review (docs/reviews/m1-014-021_gpt-6.3-astra_A.md and _B.md) that lie
// in the rule types and the matcher. Each test names its finding. DESIGN.md 3.2, 3.3, 4.4, 4.7 to 4.10.

const starts = (r: { findings: { start: number }[] }): number[] => r.findings.map((f) => f.start);
const reasons = (r: { findings: { reason: string }[] }): string[] => r.findings.map((f) => f.reason);

describe("T-TERM-07 (B-F1): every occurrence is found, overlapping ones too", () => {
  const near = forbid({ terms: ["go go"], near: { terms: ["now"], words: 1 } });
  it("an occurrence that overlaps the first can be the one that breaks the rule", () => {
    const t = "go go go for now";
    expect(brief(run(near, t))).toEqual([['XX-001 "go go" near "now" (distance 1, limit 1)', 3, 8]]);
  });
  it("one more word between them and it passes", () => {
    expect(run(near, "go go go for the now").findings).toEqual([]);
  });
  it("an exception that overlaps the first covers a word the first does not", () => {
    const r = forbid({ terms: ["go"], allow: [allowEntry("XX-001-A1", ["go go"])] });
    const out = run(r, "go go go");
    expect(out.findings).toEqual([]);
    expect(out.allowed.map((a) => a.start)).toEqual([0, 3, 6]);
    // The word that no exception covers is still reported.
    expect(starts(run(r, "go go. go"))).toEqual([7]);
  });
  it("a `with` term that overlaps the first can be the companion", () => {
    const r = requireWith({ when: ["now"], with: [["go go"]], window: "line" });
    expect(run(r, "go\ngo go now").findings).toEqual([]);
    expect(starts(run(r, "go\ngo now"))).toEqual([6]);
  });
  it("a ceiling noun that overlaps the first is found", () => {
    const r = ceiling({ nouns: ["junior engineers", "junior"], max: 5, gap: 0 });
    expect(starts(run(r, "7 junior engineers"))).toEqual([0]);
  });
});

describe("T-NEAR-01 (B-F2): only an occurrence in the anchor's segment is a candidate", () => {
  const r = forbid({ terms: ["now go now"], near: { terms: ["go now"], words: 1 } });
  it("a neighbour that starts in the previous segment does not hide one in this segment", () => {
    expect(brief(run(r, "go\nnow go now"))).toEqual([['XX-001 "now go now" near "go now" (distance 0, limit 1)', 3, 13]]);
    expect(starts(run(r, "now go now"))).toEqual([0]);
  });
  it("the same across a sentence end", () => {
    const dot = forbid({ terms: ["now go. now"], near: { terms: ["go. now"], words: 1 } });
    expect(starts(run(dot, "go. now go. now"))).toEqual([4]);
  });
  it("a neighbour only in the previous segment is no neighbour", () => {
    const one = forbid({ terms: ["now"], near: { terms: ["go"], words: 5 } });
    expect(run(one, "go.\nnow").findings).toEqual([]);
    expect(starts(run(one, "go. go now"))).toEqual([7]);
  });
  it("of two at the same distance the earlier is reported", () => {
    const one = forbid({ terms: ["now"], near: { terms: ["go"], words: 1 } });
    expect(reasons(run(one, "Go-go now"))).toEqual(['XX-001 "now" near "Go" (distance 0, limit 1)']);
  });
  it("a long run of neighbours in one word: the earliest is found at once", () => {
    const one = forbid({ terms: ["now"], near: { terms: ["go"], words: 1 } });
    expect(reasons(run(one, "go-go-go-go now"))).toEqual(['XX-001 "now" near "go" (distance 0, limit 1)']);
  });
});

describe("T-ALLOW-07 (B-F8): two terms are the same when the matcher cannot tell them apart", () => {
  // U+0130 and `i` with U+0307 are two terms for the matcher, though toLowerCase makes both the same.
  const entry = (against: string) =>
    forbid({
      terms: ["go"],
      near: { terms: ["\u0130", "i\u0307"], words: 1 },
      allow: [allowEntry("XX-001-A1", ["go"], [against])],
    });
  it("an exception against one of them leaves the other near term to fire", () => {
    expect(reasons(run(entry("\u0130"), "go i\u0307"))).toEqual(['XX-001 "go" near "i\u0307" (distance 0, limit 1)']);
    expect(run(entry("\u0130"), "go \u0130").findings).toEqual([]);
  });
  it("and the other way", () => {
    expect(run(entry("i\u0307"), "go i\u0307").findings).toEqual([]);
    expect(starts(run(entry("i\u0307"), "go \u0130"))).toEqual([0]);
  });
  it("terms that differ only in case are the same on a case-insensitive rule, and two on a sensitive one", () => {
    const mk = (mode: "insensitive" | "sensitive") =>
      forbid({
        terms: ["go"],
        near: { terms: ["Now"], words: 1 },
        allow: [allowEntry("XX-001-A1", ["go"], ["now"])],
        case: mode,
      });
    expect(run(mk("insensitive"), "go now").findings).toEqual([]);
    expect(starts(run(mk("sensitive"), "go Now"))).toEqual([0]);
  });
  it("the Kelvin sign and k are the same term when case is ignored", () => {
    const r = forbid({
      terms: ["go"],
      near: { terms: ["k"], words: 1 },
      allow: [allowEntry("XX-001-A1", ["go"], ["\u212a"])],
    });
    expect(run(r, "go k").findings).toEqual([]);
  });
});

describe("T-ALLOW-08 (B-F16): masked occurrences that overlap are counted each", () => {
  it("`ready` inside `ready now` is a second one", () => {
    const r = forbid({ terms: ["ready", "ready now"], allow: [allowEntry("XX-001-A1", ["ready now"])] });
    const out = run(r, "ready now");
    expect(out.findings).toEqual([]);
    expect(out.allowed).toEqual([
      { start: 0, end: 9, rule: "XX-001", allow: "XX-001-A1" },
      { start: 0, end: 5, rule: "XX-001", allow: "XX-001-A1" },
    ]);
  });
  it("one that gives a finding, or whose line is left out, is not counted", () => {
    const r = forbid({ terms: ["ready", "ready now"], allow: [allowEntry("XX-001-A1", ["ready now"])] });
    expect(run(r, "ready now", "txt", { counts: () => false }).allowed).toEqual([]);
    expect(run(r, "ready now. ready").allowed).toHaveLength(2);
  });
  it("two terms that match the same span give one occurrence", () => {
    const r = forbid({ terms: ["ready", "Ready"], allow: [allowEntry("XX-001-A1", ["ready"])] });
    expect(run(r, "ready").allowed).toHaveLength(1);
  });
});

describe("T-ALLOW-06 (N-4): an exception masks only the pairs its `against` names, near terms too", () => {
  const near = { terms: ["now", "soon"], words: 1 };
  it("an exception that names only `soon` does not remove `now`", () => {
    const r = forbid({ terms: ["go"], near, allow: [allowEntry("XX-001-A1", ["now"], ["soon"])] });
    const out = run(r, "go now");
    expect(reasons(out)).toEqual(['XX-001 "go" near "now" (distance 0, limit 1)']);
    expect(out.allowed).toEqual([]);
  });
  it("one that names `now` removes it, and counts it", () => {
    const r = forbid({ terms: ["go"], near, allow: [allowEntry("XX-001-A1", ["now"], ["now"])] });
    const out = run(r, "go now");
    expect(out.findings).toEqual([]);
    expect(out.allowed).toEqual([{ ...at("go now", "now"), rule: "XX-001", allow: "XX-001-A1" }]);
  });
  it("one without `against` removes it from every pair", () => {
    const r = forbid({ terms: ["go"], near, allow: [allowEntry("XX-001-A1", ["now"])] });
    expect(run(r, "go now").findings).toEqual([]);
    expect(starts(run(r, "go now soon"))).toEqual([0]);
  });
  it("a ceiling rule judges its near terms the same way", () => {
    const r = ceiling({
      nouns: ["hours"],
      max: 5,
      near: { terms: ["battery", "charge"], words: 3 },
      allow: [allowEntry("XX-003-A1", ["battery"], ["charge"])],
    });
    expect(starts(run(r, "battery 12 hours"))).toEqual([8]);
    expect(run(r, "charge battery 12 hours").findings).toHaveLength(1);
  });
});

describe("T-CEIL-07 (B-F6): each noun is judged on its own with every neighbour", () => {
  const rule = (extra = "") =>
    ceiling({
      id: "JD-001",
      nouns: ["homes", "sites"],
      max: 100,
      near: { terms: ["built", "sold"], words: 5 },
      allow: [allowEntry("JD-001-A1", ["homes"], ["sold"])],
      ...(extra === "" ? {} : {}),
    });
  it("a second noun does not turn the finding into a pass", () => {
    const t = "built and sold in 2000 homes and sites";
    expect(reasons(run(rule(), t))).toEqual(['JD-001 2000 exceeds ceiling 100 in "2000 homes"']);
    expect(reasons(run(rule(), "built and sold in 2000 homes"))).toEqual(['JD-001 2000 exceeds ceiling 100 in "2000 homes"']);
  });
  it("without the year, the right noun is named and the mask is not counted", () => {
    const out = run(rule(), "built and sold 2001 homes and sites");
    expect(reasons(out)).toEqual(['JD-001 2001 exceeds ceiling 100 in "2001 homes"']);
    expect(out.allowed).toEqual([]);
  });
  it("with `sold` alone the exception holds, and the first noun left is `sites`", () => {
    const out = run(rule(), "sold 2001 homes and sites");
    expect(reasons(out)).toEqual(['JD-001 2001 exceeds ceiling 100 in "2001 homes and sites"']);
    expect(out.allowed).toHaveLength(1);
  });
  it("with `sold` alone and no other noun it passes, and the mask is counted", () => {
    const out = run(rule(), "sold 2001 homes");
    expect(out.findings).toEqual([]);
    expect(out.allowed).toHaveLength(1);
  });
});

describe("T-CEIL-08 (B-F12): a hyphenated word wholly inside the gap is one word", () => {
  const jd3 = ceiling({ id: "JD-003", nouns: ["engineers"], max: 5, gap: 2 });
  it("`6 part-time software engineers` is found with two gap words", () => {
    expect(reasons(run(jd3, "Mentored 6 part-time software engineers."))).toEqual([
      'JD-003 6 exceeds ceiling 5 in "6 part-time software engineers"',
    ]);
    expect(starts(run(jd3, "Mentored 6 full-time data engineers."))).toEqual([9]);
    expect(starts(run(jd3, "Mentored 6 first-year software engineers."))).toEqual([9]);
  });
  it("one more word and it is too far; `gap_words: 0` allows none", () => {
    expect(run(jd3, "Mentored 6 part-time senior software engineers.").findings).toEqual([]);
    const none = ceiling({ nouns: ["engineers"], max: 5, gap: 0 });
    expect(run(none, "Mentored 6 part-time engineers.").findings).toEqual([]);
  });
  it("the parts of the number's word and of the noun's word are still gap words", () => {
    expect(starts(run(jd3, "Mentored 6-person data-engineers."))).toEqual([9]);
    expect(run(jd3, "Mentored 6-person senior data-engineers.").findings).toEqual([]);
  });
});

describe("T-CEIL-09 (B-F14): a number later in a hyphenated word is no count", () => {
  const jd3 = ceiling({ id: "JD-003", nouns: ["engineers", "engineer", "team"], max: 5 });
  it("`level-6 engineers` and `grade-7 engineers` count nothing", () => {
    expect(run(jd3, "Mentored 3 level-6 engineers.").findings).toEqual([]);
    expect(run(jd3, "Mentored 4 grade-7 engineers.").findings).toEqual([]);
    expect(run(jd3, "Mentored 3-5 level-6 engineers.").findings).toEqual([]);
    expect(run(jd3, "Mentored tier-six engineers.").findings).toEqual([]);
  });
  it("a number that starts its word still counts, and so do the parts of a range", () => {
    expect(starts(run(jd3, "a 6-engineer team"))).toEqual([2]);
    expect(starts(run(jd3, "Mentored 6-10-engineer teams."))).toEqual([9]);
    expect(starts(run(jd3, "Mentored twenty-five engineers."))).toEqual([9]);
  });
  it("level 6 with a space is a count, as it was", () => {
    expect(starts(run(jd3, "Mentored level 6 engineers."))).toEqual([15]);
  });
});

describe("T-NUM-09 (B-F13): the number of a list marker is no count", () => {
  const jd3 = ceiling({ id: "JD-003", nouns: ["engineers"], max: 5, gap: 2 });
  it("`6. Mentored 3 engineers.` holds one count, 3", () => {
    expect(run(jd3, "6. Mentored 3 engineers.").findings).toEqual([]);
    expect(run(jd3, "7) Mentored four engineers.").findings).toEqual([]);
    expect(run(jd3, "8. Mentored 3-5 engineers.").findings).toEqual([]);
    expect(run(jd3, "13. 12 hours of battery life.").findings).toEqual([]);
  });
  it("a number at the start of a line with no marker, or a marker mid-line, is a count", () => {
    expect(starts(run(jd3, "7 engineers"))).toEqual([0]);
    expect(starts(run(jd3, "Done. 7) engineers"))).toEqual([6]);
    expect(starts(run(jd3, "6. Mentored 7 engineers."))).toEqual([12]);
  });
  it("the marker of a nested or indented item, and of a line after a line break", () => {
    expect(run(jd3, "Team:\n  6. Mentored 3 engineers.").findings).toEqual([]);
    expect(run(jd3, "- a\n- b\n12. 3 engineers").findings).toEqual([]);
  });
  it("the same in Markdown, where the marker is part of the text", () => {
    const file = fileOf(jd3);
    expect(judge(file, jd3, "1. First\n6. Mentored 3 engineers.\n", "md").findings).toEqual([]);
    expect(judge(file, jd3, "1. First\n6. Mentored 7 engineers.\n", "md").findings).toHaveLength(1);
  });
});

describe("T-NUM-10 (B-F15): a decimal that touches a letter holds no number", () => {
  const w2 = ceiling({ id: "WL-002", nouns: ["hours"], max: 12, gap: 2 });
  it("`13.5V` is no 13", () => {
    expect(run(w2, "Battery: 13.5V, 12 hours.").findings).toEqual([]);
  });
  it("`13.5k hours` and `13.5M hours` are none either, and `13.5 hours` is a count", () => {
    expect(run(w2, "Battery: 13.5k hours.").findings).toEqual([]);
    expect(run(w2, "Battery: 13.5M hours.").findings).toEqual([]);
    expect(reasons(run(w2, "Battery: 13.5 hours."))).toEqual(['WL-002 13.5 exceeds ceiling 12 in "13.5 hours"']);
  });
});

describe("T-NUM-11 (N-3): `or more` straight after the noun or unit", () => {
  const w2 = ceiling({ id: "WL-002", nouns: ["hours"], max: 12, gap: 2 });
  const w5 = ceiling({ id: "WL-005", nouns: ["%"], max: 30, gap: 0 });
  it("`12 hours or more` reads as `12+ hours`, and the reason quotes the whole phrase", () => {
    const t = "Battery lasts 12 hours or more.";
    expect(brief(run(w2, t))).toEqual([['WL-002 12+ exceeds ceiling 12 in "12 hours or more"', 14, 30]]);
  });
  it("`or longer`, `or greater` and `or higher` read the same", () => {
    for (const w of ["longer", "greater", "higher"]) {
      expect(reasons(run(w2, `12 hours or ${w}`))).toEqual([`WL-002 12+ exceeds ceiling 12 in "12 hours or ${w}"`]);
    }
  });
  it("`30% or more` reads as `30+%`", () => {
    expect(reasons(run(w5, "Power 30% or more."))).toEqual(['WL-005 30+ exceeds ceiling 30 in "30% or more"']);
    expect(run(w5, "Power 29% or more.").findings).toEqual([]);
  });
  it("a count below the ceiling passes, and so does one the words do not follow straight", () => {
    expect(run(w2, "11 hours or more").findings).toEqual([]);
    expect(run(w2, "12 hours a day or more").findings).toEqual([]);
    expect(run(w2, "12 hours or less").findings).toEqual([]);
    expect(run(w2, "12 hours, or more").findings).toEqual([]);
  });
  it("`or more` that starts the next segment belongs to that one", () => {
    // A heading line is a segment of its own, and so is the paragraph under it.
    expect(judge(fileOf(w2), w2, "# Lasts 12 hours\nor more of the usual text.\n", "md").findings).toEqual([]);
    // With `newline_is_boundary`, so is each line.
    const split = pieces("Lasts 12 hours\nor more.", "txt", { newlineIsBoundary: true })[0]?.checked as Checked;
    expect(runChecked(w2, split).findings).toEqual([]);
    expect(reasons(run(w2, "Lasts 12 hours\nor more."))).toHaveLength(1);
  });
  it("a number that is open-ended already keeps its own phrase", () => {
    expect(reasons(run(w2, "Lasts 12+ hours or more."))).toEqual(['WL-002 12+ exceeds ceiling 12 in "12+ hours"']);
  });
  it("`or more` on the next line is still straight after, and a sentence end is not", () => {
    expect(reasons(run(w2, "Battery lasts 12 hours\nor more."))).toHaveLength(1);
    expect(run(w2, "Battery lasts 12 hours. Or more.").findings).toEqual([]);
  });
  it("a number above the ceiling is reported as before, with the phrase to the end of the words", () => {
    expect(reasons(run(w2, "13 hours or more"))).toEqual(['WL-002 13+ exceeds ceiling 12 in "13 hours or more"']);
  });
});

describe("T-CEIL-10 (B-F3): a range with a number in words, and (B-F4) a count joined to its noun", () => {
  const w2 = ceiling({ id: "WL-002", nouns: ["hours", "hour"], max: 12, gap: 2 });
  it("`from 2000 to ten operating hours` is the same range as `from 2000 to 10 operating hours`", () => {
    expect(reasons(run(w2, "Battery life fell from 2000 to ten operating hours."))).toEqual([
      'WL-002 2000 exceeds ceiling 12 in "from 2000 to ten operating hours"',
    ]);
    expect(reasons(run(w2, "Battery life fell from 2000 to 10 operating hours."))).toEqual([
      'WL-002 2000 exceeds ceiling 12 in "from 2000 to 10 operating hours"',
    ]);
  });
  it("two years with a word before the noun are years", () => {
    expect(run(w2, "Battery life fell from 2000 to 2010 operating hours.").findings).toEqual([]);
  });
  it("T-CEIL-10b (B-F4): `In 2000-hour battery tests` counts 2000 hours, as `In 2000 hour battery tests` does", () => {
    expect(reasons(run(w2, "In 2000-hour battery tests."))).toEqual(['WL-002 2000 exceeds ceiling 12 in "2000-hour"']);
    expect(reasons(run(w2, "In 2000 hour battery tests."))).toEqual(['WL-002 2000 exceeds ceiling 12 in "2000 hour"']);
  });
  it("a year before a comma, or a hyphen that joins no noun, is still a year", () => {
    expect(run(w2, "In 2000, hours of tests.").findings).toEqual([]);
    expect(run(w2, "In 2000 - hours of tests.").findings).toEqual([]);
    expect(run(w2, "In 2000-battery hours.").findings).toEqual([]);
  });
});

describe("T-CEIL-11 (B-F5): `between one hundred and two hundred` is one range", () => {
  const r = ceiling({ id: "JD-001", nouns: ["hours"], max: 150, gap: 0 });
  it("is 200, and the phrase starts at `between`", () => {
    const t = "between one hundred and two hundred hours";
    expect(brief(run(r, t))).toEqual([["JD-001 200 exceeds ceiling 150 in \"between one hundred and two hundred hours\"", 0, t.length]]);
  });
  it("`between one hundred and fifty and two hundred` is 200 too", () => {
    expect(reasons(run(r, "between one hundred and fifty and two hundred hours"))).toEqual([
      'JD-001 200 exceeds ceiling 150 in "between one hundred and fifty and two hundred hours"',
    ]);
  });
  it("a range that stays under the ceiling passes", () => {
    expect(run(r, "between one hundred and one hundred forty hours").findings).toEqual([]);
    expect(run(r, "between one hundred and fifty hours").findings).toEqual([]);
  });
  it("without `between`, `one hundred and two hundred` is two numbers", () => {
    const low = ceiling({ nouns: ["hours"], max: 1, gap: 0 });
    expect(reasons(run(low, "one hundred and two hundred hours"))).toEqual([
      'XX-003 200 exceeds ceiling 1 in "two hundred hours"',
    ]);
  });
});

describe("T-REQ-05 (B-F17): one finding for each failing window, overlapping or not", () => {
  it("a trigger that runs on from the previous line does not hide the next line's", () => {
    const r = requireWith({ when: ["go now", "now"], with: [["ready"]], window: "line" });
    expect(brief(run(r, "go\nnow"))).toEqual([
      ['XX-002 "go now" without "ready" in the same line', 0, 6],
      ['XX-002 "now" without "ready" in the same line', 3, 6],
    ]);
  });
  it("the same with a segment window and a paragraph window", () => {
    const seg = requireWith({ when: ["go. now", "now"], with: [["ready"]], window: "segment" });
    expect(starts(run(seg, "go. now"))).toEqual([0, 4]);
    const para = requireWith({ when: ["go now", "now"], with: [["ready"]], window: "paragraph" });
    expect(starts(run(para, "- go\nnow"))).toEqual([2, 5]);
  });
  it("a window that passes gives no finding, and a window with two triggers gives one", () => {
    const r = requireWith({ when: ["go now", "now"], with: [["ready"]], window: "line" });
    expect(starts(run(r, "go\nnow ready"))).toEqual([0]);
    expect(starts(run(r, "now now\nnow ready"))).toEqual([0]);
  });
});

describe("T-REQ-06: a link's address belongs to the window of the link (DESIGN.md 4.9)", () => {
  const vendor = (window: "line" | "segment" | "paragraph", when = "Larkspur", withTerm = "contract") =>
    requireWith({ when: [when], with: [[withTerm]], window });
  const ids = (src: string, r: ReturnType<typeof vendor>) => {
    const out = judge(fileOf(r), r, src, "md");
    return { starts: out.findings.map((f) => out.texts[0]?.slice(f.start, f.end)), n: out.findings.length, out };
  };
  it("a `with` term in the address counts in the window of its link, in a segment", () => {
    const src = "Larkspur worked [here](https://example.com/contract). Larkspur also.\n";
    const out = judge(fileOf(vendor("segment")), vendor("segment"), src, "md");
    expect(out.findings).toHaveLength(1);
    expect(out.texts[0]?.slice(out.findings[0]?.start, out.findings[0]?.end)).toBe("Larkspur");
    expect(out.findings[0]?.start).toBeGreaterThan(20);
  });
  it("in a line, and in a paragraph", () => {
    const line = "Larkspur [site](https://example.com/contract)\nLarkspur again\n";
    const l = judge(fileOf(vendor("line")), vendor("line"), line, "md");
    expect(l.findings.map((f) => f.start)).toEqual([(l.texts[0] as string).indexOf("Larkspur again")]);
    const para = "Larkspur [site](https://example.com/contract)\n\nLarkspur again\n";
    const p = judge(fileOf(vendor("paragraph")), vendor("paragraph"), para, "md");
    expect(p.findings.map((f) => f.start)).toEqual([(p.texts[0] as string).indexOf("Larkspur again")]);
  });
  it("the title of a link counts the same", () => {
    const src = 'Larkspur [site](https://example.com/x "the contract").\n\nLarkspur again.\n';
    const p = judge(fileOf(vendor("paragraph")), vendor("paragraph"), src, "md");
    expect(p.findings).toHaveLength(1);
    expect(p.findings[0]?.start).toBe((p.texts[0] as string).indexOf("Larkspur again"));
  });
  it("a `with` term in an address never counts in a sentence beside it", () => {
    const src = "See [a](https://example.com/contract). Larkspur here.\n";
    const r = vendor("segment");
    expect(judge(fileOf(r), r, src, "md").findings).toHaveLength(1);
    const r2 = vendor("paragraph");
    expect(judge(fileOf(r2), r2, "Larkspur here.\n\n[a](https://example.com/contract)\n", "md").findings).toHaveLength(1);
  });
  it("a `when` term in an address is in the window of its link", () => {
    const r = requireWith({ when: ["example.com"], with: [["Quillon"]], window: "segment" });
    const ok = judge(fileOf(r), r, "Quillon [a](https://example.com/x). Other.\n", "md");
    expect(ok.findings).toEqual([]);
    const bad = judge(fileOf(r), r, "Other. Quillon here. See [a](https://example.com/x).\n", "md");
    expect(bad.findings).toHaveLength(1);
    expect(ids("x", vendor("line")).n).toBe(0);
  });
});

describe("T-TERM-08 (A-F12): the matcher finds the term before a note mark that is no digit", () => {
  const r = forbid({ terms: ["world-class"] });
  it("before ², ①, ⓫, <sup>2</sup> and [^1]", () => {
    const file = fileOf(r);
    for (const [src, format] of [
      ["world-class\u00b2", "txt"],
      ["world-class\u2460", "txt"],
      ["world-class\u24eb", "txt"],
      ["world-class<sup>2</sup>", "md"],
      ["world-class[^1]\n\n[^1]: A note.", "md"],
    ] as const) {
      expect(judge(file, r, src, format).findings.map((f) => f.start), JSON.stringify(src)).toEqual([0]);
    }
  });
  it("and still not before a decimal digit or a letter", () => {
    expect(run(r, "world-class2").findings).toEqual([]);
    expect(run(r, "world-classy").findings).toEqual([]);
    expect(run(r, "world-class\u0663").findings).toEqual([]);
  });
});

describe("T-CEIL-02: the examples of DESIGN.md 4.10, 'Years', through a rule", () => {
  const r = ceiling({ id: "XX-003", nouns: ["engineers", "homes", "hours", "customers"], max: 5, gap: 2 });
  const count = (text: string): string[] => reasons(run(r, text));
  it("In May 12 engineers joined holds the count 12; installed in 2000 homes the count 2000", () => {
    expect(count("In May 12 engineers joined.")).toEqual(['XX-003 12 exceeds ceiling 5 in "12 engineers"']);
    expect(count("We installed in 2000 homes.")).toEqual(['XX-003 2000 exceeds ceiling 5 in "2000 homes"']);
  });
  it("from 2000 to 3000 engineers is a range up to 3000", () => {
    expect(count("We grew from 2000 to 3000 engineers.")).toEqual([
      'XX-003 3000 exceeds ceiling 5 in "from 2000 to 3000 engineers"',
    ]);
  });
  it("the day of a date, and a year after a year, are no counts", () => {
    expect(count("Joined on March 15, engineers followed.")).toEqual([]);
    expect(count("Joined 15 March engineers.")).toEqual([]);
    expect(count("Joined March 15, 2019 engineers.")).toEqual([]);
    expect(count("Joined in 2019, 2020 and 2021 engineers.")).toEqual([]);
    expect(count("In 2019, mentored five engineers.")).toEqual([]);
    expect(count("By 2020, engineers grew.")).toEqual([]);
    expect(count("Q3 2019: engineers grew.")).toEqual([]);
  });
  it("dates written with numbers are no counts", () => {
    for (const d of ["2024-03-15", "15-03-2024", "2024-03", "2020/12/31", "05/2019", "12/05/2019"]) {
      expect(count(`Hired on ${d} engineers.`), d).toEqual([]);
    }
  });
  it("a year with none of these beside it is a count, and a real count behind a word is missed (L5)", () => {
    expect(count("2019 engineers")).toEqual(['XX-003 2019 exceeds ceiling 5 in "2019 engineers"']);
    expect(count("In 2000 private homes.")).toEqual([]);
  });
  it("a pair of years is a count only when the noun is straight after", () => {
    expect(count("In 2019 or 2020 engineers.")).toEqual(['XX-003 2020 exceeds ceiling 5 in "2019 or 2020 engineers"']);
    expect(count("In 2019 or 2020, engineers.")).toEqual([]);
    expect(count("In 1999-00 customers.")).toHaveLength(1);
    expect(count("In 1999-00, customers.")).toEqual([]);
    expect(count("In 2019/20 customers.")).toHaveLength(1);
    expect(count("2019 - 2023 engineers")).toEqual([]);
  });
});

describe("T-CEIL-12 (B-F9, B-F10, B-F11, N-2): years and dates through a rule", () => {
  const jd3 = ceiling({ id: "JD-003", nouns: ["engineers"], max: 5 });
  const count = (text: string): number => run(jd3, text).findings.length;
  it("T-CEIL-12a (B-F9): `In 2019 or 2020, mentored engineers.` holds no count", () => {
    expect(count("In 2019 or 2020, mentored engineers.")).toBe(0);
    expect(count("In 2019 or 2020 engineers joined.")).toBe(1);
  });
  it("T-CEIL-12b (B-F10): `In 1999-00, mentored engineers.` holds no count", () => {
    expect(count("In 1999-00, mentored engineers.")).toBe(0);
    expect(count("In 1999-2000, mentored engineers.")).toBe(0);
    expect(count("In 2019-20, mentored engineers.")).toBe(0);
  });
  it("T-CEIL-12c (B-F11): `In 2020/12/31, mentored engineers.` holds no count, and no day or month", () => {
    expect(count("In 2020/12/31, mentored engineers.")).toBe(0);
    expect(count("In 12/31/2020, mentored engineers.")).toBe(0);
    expect(count("In 2020/12, mentored engineers.")).toBe(0);
  });
  it("T-CEIL-12d (N-2): `2024-03-15`, `15-03-2024` and `2024-03` are dates", () => {
    for (const d of ["2024-03-15", "15-03-2024", "2024-03", "03-2024"]) {
      expect(count(`Hired on ${d}, mentored engineers.`), d).toBe(0);
      expect(count(`On ${d} engineers joined.`), d).toBe(0);
    }
    expect(count("Hired on 2024-03-15, mentored 6 engineers.")).toBe(1);
  });
});
