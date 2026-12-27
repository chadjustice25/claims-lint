import { describe, expect, it } from "vitest";
import { checkedOf } from "./pipeline.js";
import { allowEntry, at, ceiling, run, runChecked } from "./rules.js";

// DESIGN.md 4.10.

const jd3 = (over: { max?: number; gap?: number; words?: number; bare?: "ignore" | "advisory" } = {}) =>
  ceiling({
    id: "JD-003",
    nouns: ["engineers", "engineer", "developers"],
    max: over.max ?? 5,
    gap: over.gap ?? 2,
    near: { terms: ["mentored", "mentoring", "mentor"], words: over.words ?? 3 },
    bare: over.bare ?? "advisory",
  });

const fnd = (text: string, from: string, to: string, severity: "error" | "advisory", reason: string, nth = 0) => {
  const a = at(text, from, nth);
  const b = at(text, to, nth);
  return { start: a.start, end: b.end, rule: "JD-003", severity, reason };
};

describe("T-CEIL-01: the four decision rules", () => {
  it("rule 1: open-ended, lower value at or above max", () => {
    const t = "Mentored 5+ engineers.";
    expect(run(jd3(), t)).toEqual({
      findings: [fnd(t, "5+", "engineers", "error", 'JD-003 5+ exceeds ceiling 5 in "5+ engineers"')],
      allowed: [],
    });
    const t2 = "Mentored more than 5 engineers.";
    expect(run(jd3(), t2).findings).toEqual([
      fnd(t2, "more", "engineers", "error", 'JD-003 6+ exceeds ceiling 5 in "more than 5 engineers"'),
    ]);
    const t3 = "Mentored over 4 engineers.";
    expect(run(jd3(), t3).findings.map((f) => f.reason)).toEqual(['JD-003 5+ exceeds ceiling 5 in "over 4 engineers"']);
    expect(run(jd3(), "Mentored 3+ engineers.").findings).toEqual([]);
    expect(run(jd3(), "Mentored at least 5 engineers.").findings.map((f) => f.reason)).toEqual([
      'JD-003 5+ exceeds ceiling 5 in "at least 5 engineers"',
    ]);
    expect(run(jd3(), "Mentored 5 or more engineers.").findings.map((f) => f.reason)).toEqual([
      'JD-003 5+ exceeds ceiling 5 in "5 or more engineers"',
    ]);
  });
  it("rule 1 on a decimal: the shown value is the stepped one", () => {
    const r = ceiling({ id: "XX-003", nouns: ["percent"], max: 99.9, gap: 0 });
    expect(run(r, "over 99.9 percent").findings.map((f) => f.reason)).toEqual([
      'XX-003 100.0+ exceeds ceiling 99.9 in "over 99.9 percent"',
    ]);
    expect(run(r, "over 99.8 percent").findings.map((f) => f.reason)).toEqual([
      'XX-003 99.9+ exceeds ceiling 99.9 in "over 99.8 percent"',
    ]);
    expect(run(r, "over 99.7 percent").findings).toEqual([]);
  });
  it("rule 2: value above max, as a number, a word, a range, a dozen or a hyphenated word", () => {
    const cases: [string, string][] = [
      ["Mentored 6 engineers.", '6 exceeds ceiling 5 in "6 engineers"'],
      ["Mentored six junior engineers.", '6 exceeds ceiling 5 in "six junior engineers"'],
      ["Mentored 3-12 developers.", '12 exceeds ceiling 5 in "3-12 developers"'],
      ["Mentored six to eight engineers.", '8 exceeds ceiling 5 in "six to eight engineers"'],
      ["Mentored a dozen engineers.", '12 exceeds ceiling 5 in "a dozen engineers"'],
      ["Mentoring a 6-engineer team.", '6 exceeds ceiling 5 in "6-engineer"'],
      ["A mentor to 7 engineers.", '7 exceeds ceiling 5 in "7 engineers"'],
      ["Mentored w1 w2 w3 6 engineers.", '6 exceeds ceiling 5 in "6 engineers"'],
      ["Mentored between 3 and 12 engineers.", '12 exceeds ceiling 5 in "between 3 and 12 engineers"'],
      ["Mentored 1,200 engineers.", '1200 exceeds ceiling 5 in "1,200 engineers"'],
      ["Mentored dozens of engineers.", '24+ exceeds ceiling 5 in "dozens of engineers"'],
      ["Mentored up to 9 engineers.", '9 exceeds ceiling 5 in "up to 9 engineers"'],
    ];
    for (const [text, reason] of cases) {
      expect(run(jd3(), text).findings.map((f) => f.reason), text).toEqual([`JD-003 ${reason}`]);
    }
  });
  it("rule 3: the bare upper bound is advisory, whatever the rule's severity", () => {
    const t = "Mentored five engineers.";
    expect(run(jd3(), t)).toEqual({
      findings: [fnd(t, "five", "engineers", "advisory", 'JD-003 upper bound 5 stated without a range in "five engineers"')],
      allowed: [],
    });
    expect(run(jd3(), "Mentored up to five engineers.").findings.map((f) => [f.severity, f.reason])).toEqual([
      ["advisory", 'JD-003 upper bound 5 stated without a range in "up to five engineers"'],
    ]);
    expect(run(ceiling({ ...{ nouns: ["engineers"], max: 5, bare: "advisory", severity: "advisory" } }), "5 engineers").findings).toHaveLength(1);
  });
  it("rule 4: otherwise no finding", () => {
    for (const t of [
      "Mentored three to five engineers.",
      "Mentored 3-5 engineers.",
      "Mentored 4 engineers.",
      "Mentored 5-5 engineers.",
      "Mentored one engineer.",
      "Mentored 3+ engineers.",
      "Mentored 0 engineers.",
    ]) {
      expect(run(jd3(), t).findings, t).toEqual([]);
    }
  });
  it("bare_upper_bound: ignore reports no bare upper bound", () => {
    expect(run(jd3({ bare: "ignore" }), "Mentored five engineers.").findings).toEqual([]);
    expect(run(jd3({ bare: "ignore" }), "Mentored 6 engineers.").findings).toHaveLength(1);
  });
  it("the value of a range is its larger end, in either order", () => {
    expect(run(jd3(), "Mentored 12-3 engineers.").findings.map((f) => f.reason)).toEqual([
      'JD-003 12 exceeds ceiling 5 in "12-3 engineers"',
    ]);
  });
  it("T-ADV-03: a hard wrap through a claim", () => {
    // In Markdown a line break is a space. (In .txt each of these short lines is a heading and
    // starts a paragraph, DESIGN.md 4.6, so the wrap would split the claim there.)
    const t = "Mentored nine\nengineers";
    const r = run(jd3(), t, "md");
    expect(r.findings).toEqual([fnd(t, "nine", "engineers", "error", 'JD-003 9 exceeds ceiling 5 in "nine engineers"')]);
    // A wrapped line longer than 30 characters is no heading, so .txt joins it too.
    const t2 = "Last year I mentored nine of the junior\nengineers on the platform team.";
    expect(run(jd3({ gap: 3 }), t2).findings.map((f) => f.reason)).toEqual([
      'JD-003 9 exceeds ceiling 5 in "nine of the junior engineers"',
    ]);
  });
  it("findings come back in order of start, each number on its own", () => {
    const t = "Mentored 9 engineers and mentored 7 engineers, then mentored 3 engineers.";
    expect(run(jd3(), t).findings.map((f) => [f.start, f.reason])).toEqual([
      [at(t, "9").start, 'JD-003 9 exceeds ceiling 5 in "9 engineers"'],
      [at(t, "7").start, 'JD-003 7 exceeds ceiling 5 in "7 engineers"'],
    ]);
  });
  it("two numbers that share one noun are two findings", () => {
    const t = "Mentored 9 8 engineers.";
    expect(run(jd3(), t).findings.map((f) => f.reason)).toEqual([
      'JD-003 9 exceeds ceiling 5 in "9 8 engineers"',
      'JD-003 8 exceeds ceiling 5 in "8 engineers"',
    ]);
  });
});

describe("T-CEIL-02: a number phrase cut by a segment boundary", () => {
  const r = ceiling({ id: "XX-003", nouns: ["engineers"], max: 5, bare: "advisory" });
  const got = (text: string, newlineIsBoundary: boolean) =>
    runChecked(r, checkedOf(text, "txt", { newlineIsBoundary })).findings.map((f) => f.reason);
  it("the part beside the noun is still judged", () => {
    expect(got("Team: up to\n12 engineers", false)).toEqual(['XX-003 12 exceeds ceiling 5 in "12 engineers"']);
    for (const lead of ["The team grew to more than", "The team grew from 3 to", "The team is twenty or"]) {
      expect(got(`${lead}\n12 engineers in one year.`, true), lead).toEqual([
        'XX-003 12 exceeds ceiling 5 in "12 engineers"',
      ]);
    }
  });
  it("without a boundary the whole phrase counts", () => {
    expect(got("The platform team grew to more than\n12 engineers in one year.", false)).toEqual([
      'XX-003 13+ exceeds ceiling 5 in "more than 12 engineers"',
    ]);
  });
  it("negated bounds: no more than 5 is a bare upper bound, no fewer than 5 is open-ended", () => {
    expect(run(r, "Led no more than five engineers.").findings.map((f) => [f.severity, f.reason])).toEqual([
      ["advisory", 'XX-003 upper bound 5 stated without a range in "no more than five engineers"'],
    ]);
    expect(run(r, "Led no fewer than five engineers.").findings.map((f) => [f.severity, f.reason])).toEqual([
      ["error", 'XX-003 5+ exceeds ceiling 5 in "no fewer than five engineers"'],
    ]);
    expect(run(r, "Led three to five or more engineers.").findings.map((f) => [f.severity, f.reason])).toEqual([
      ["error", 'XX-003 5+ exceeds ceiling 5 in "three to five or more engineers"'],
    ]);
  });
  it("a number on a line the filter leaves out is not judged", () => {
    const t = "We hired 9 engineers.\nWe hired 8 engineers.\nWe hired 7 engineers.";
    const got2 = run(r, t, "txt", { counts: (line) => line === 2 }).findings.map((f) => f.reason);
    expect(got2).toEqual(['XX-003 8 exceeds ceiling 5 in "8 engineers"']);
  });
  it("a near term inside a permitted phrase is absent", () => {
    const m = ceiling({
      id: "XX-003",
      nouns: ["engineers"],
      max: 5,
      near: { terms: ["mentored"], words: 5 },
      allow: [allowEntry("XX-003-A1", ["was mentored by"])],
    });
    expect(run(m, "I was mentored by 9 engineers.").findings).toEqual([]);
    expect(run(m, "I mentored 9 engineers.").findings).toHaveLength(1);
  });
  it("an advisory phrase never swallows an error that overlaps it", () => {
    expect(run(r, "Led 5 and 12 engineers.").findings.map((f) => f.severity)).toEqual(["advisory", "error"]);
  });
});

describe("T-CEIL-02: a year is not a count", () => {
  const r = ceiling({ id: "XX-003", nouns: ["engineers", "homes", "customers"], max: 5, bare: "advisory" });
  const got = (text: string) => run(r, text).findings.map((f) => f.reason);
  it("years and dates beside a noun give no finding", () => {
    for (const t of [
      "In 2019, mentored engineers.",
      "From 2019 I mentored engineers.",
      "Since 2019 engineers have asked.",
      "From 2019 to 2023 mentored engineers.",
      "2019-2023: mentored engineers.",
      "May 2019 - March 2023 engineers",
      "12/2019 mentored engineers",
      "2019 - Present, engineers",
    ]) expect(got(t), t).toEqual([]);
  });
  it("the count beside a year is still judged", () => {
    expect(got("In 2019, mentored nine engineers.")).toEqual(['XX-003 9 exceeds ceiling 5 in "nine engineers"']);
    expect(got("In 2019 9 engineers joined.")).toEqual(['XX-003 9 exceeds ceiling 5 in "9 engineers"']);
  });
  it("a number that could be a year is a count when its noun comes straight after it", () => {
    expect(got("Installed in 2000 homes.")).toEqual(['XX-003 2000 exceeds ceiling 5 in "2000 homes"']);
    expect(got("Heard from 2019\nengineers there, over a long and very busy year.")).toEqual([
      'XX-003 2019 exceeds ceiling 5 in "2019 engineers"',
    ]);
    expect(got("Served 1900 to 2000 customers.")).toEqual(['XX-003 2000 exceeds ceiling 5 in "1900 to 2000 customers"']);
    expect(got("Served 2019 customers.")).toEqual(['XX-003 2019 exceeds ceiling 5 in "2019 customers"']);
  });
  it("known limit L5: with a word between them it is read as a year", () => {
    expect(got("Installed in 2000 private homes.")).toEqual([]);
  });
});

describe("T-CEIL-02: gap_words", () => {
  it("the first noun after the number is the one that counts, the longest when two start together", () => {
    const r = ceiling({ id: "XX-003", nouns: ["engineers", "engineers and managers"], max: 5, gap: 0 });
    const t = "6 engineers and managers";
    expect(run(r, t).findings.map((f) => t.slice(f.start, f.end))).toEqual(["6 engineers and managers"]);
  });
  it("words between a number and its noun, up to gap_words", () => {
    const r = (gap: number) => ceiling({ id: "XX-003", nouns: ["engineers"], max: 5, gap });
    expect(run(r(0), "6 engineers").findings).toHaveLength(1);
    expect(run(r(0), "6 junior engineers").findings).toEqual([]);
    expect(run(r(1), "6 junior engineers").findings).toHaveLength(1);
    expect(run(r(1), "6 junior data engineers").findings).toEqual([]);
    expect(run(r(2), "6 junior data engineers").findings).toHaveLength(1);
  });
  it("a noun before the number does not count", () => {
    expect(run(ceiling({ id: "XX-003", nouns: ["engineers"], max: 5 }), "engineers: 6").findings).toEqual([]);
  });
  it("the noun has to be in the same segment", () => {
    const r = ceiling({ id: "XX-003", nouns: ["engineers"], max: 5, gap: 5 });
    expect(run(r, "I had 6. Engineers came.").findings).toEqual([]);
    expect(run(r, "I had 6; engineers came.").findings).toHaveLength(1);
  });
  it("a term that is not a number's noun, spelled almost the same, does not count", () => {
    const r = ceiling({ id: "XX-003", nouns: ["engineers"], max: 5 });
    expect(run(r, "6 engineer").findings).toEqual([]);
    expect(run(r, "6 engineering").findings).toEqual([]);
    expect(run(r, "6 reengineers").findings).toEqual([]);
  });
});

describe("T-CEIL-03: near context is required", () => {
  it("no context term: the count is not judged", () => {
    expect(run(jd3(), "Larkspur had 400 engineers.")).toEqual({ findings: [], allowed: [] });
  });
  it("a context term on either side of the number", () => {
    const wl = ceiling({ id: "WL-005", nouns: ["%", "percent", "per cent"], max: 30, gap: 0, near: { terms: ["power"], words: 3 } });
    const a = "Uses 35% less power than the AQ-1.";
    expect(run(wl, a).findings).toEqual([
      { start: at(a, "35").start, end: at(a, "%").end, rule: "WL-005", severity: "error", reason: 'WL-005 35 exceeds ceiling 30 in "35%"' },
    ]);
    const b = "Power use down 30.5 percent.";
    expect(run(wl, b).findings.map((f) => f.reason)).toEqual(['WL-005 30.5 exceeds ceiling 30 in "30.5 percent"']);
    expect(run(wl, "31 per cent less power.").findings.map((f) => f.reason)).toEqual(['WL-005 31 exceeds ceiling 30 in "31 per cent"']);
    expect(run(wl, "Sold in 40% more stores.").findings).toEqual([]);
  });
  it("the context term has to be in the same segment", () => {
    expect(run(jd3(), "Mentored well. 6 engineers.").findings).toEqual([]);
    expect(run(jd3(), "Mentored w1 6 engineers.").findings).toHaveLength(1);
  });
  it("the context is measured from the number, not from the noun", () => {
    // `mentored` is 3 words before the number; the noun is 2 more words on.
    const t = "Mentored w1 w2 w3 6 junior data engineers.";
    expect(run(jd3({ gap: 2 }), t).findings.map((f) => f.reason)).toEqual([
      'JD-003 6 exceeds ceiling 5 in "6 junior data engineers"',
    ]);
  });
  it("the first near term that gives a noun decides, nearest first", () => {
    const r = ceiling({ id: "XX-003", nouns: ["hours"], max: 12, near: { terms: ["battery", "uptime"], words: 5 } });
    expect(run(r, "Uptime 13 hours battery").findings).toHaveLength(1);
  });
});

describe("T-CEIL-04: numbers inside hyphenated words", () => {
  const r = (gap: number) =>
    ceiling({ id: "XX-003", nouns: ["engineer", "engineers", "hour"], max: 5, gap });
  it("6-engineer, 12-developer, fourteen-hour", () => {
    expect(run(r(0), "6-engineer team").findings.map((f) => [f.reason, f.start, f.end])).toEqual([
      ['XX-003 6 exceeds ceiling 5 in "6-engineer"', 0, 10],
    ]);
    const d = ceiling({ id: "XX-003", nouns: ["developer"], max: 5, gap: 0 });
    expect(run(d, "a 12-developer team").findings.map((f) => f.reason)).toEqual(['XX-003 12 exceeds ceiling 5 in "12-developer"']);
    const h = ceiling({ id: "WL-002", nouns: ["hours", "hour"], max: 12, gap: 2, near: { terms: ["battery"], words: 4 } });
    expect(run(h, "A fourteen-hour battery.").findings.map((f) => f.reason)).toEqual([
      'WL-002 14 exceeds ceiling 12 in "fourteen-hour"',
    ]);
  });
  it("the parts of the word between the number and its noun are gap words", () => {
    expect(run(r(0), "8-data-engineers").findings).toEqual([]);
    expect(run(r(1), "8-data-engineers").findings.map((f) => f.reason)).toEqual([
      'XX-003 8 exceeds ceiling 5 in "8-data-engineers"',
    ]);
    expect(run(r(0), "8-senior-data-engineers").findings).toEqual([]);
    expect(run(r(1), "8-senior-data-engineers").findings).toEqual([]);
    expect(run(r(2), "8-senior-data-engineers").findings).toHaveLength(1);
  });
  it("parts of a hyphenated word wherever they stand between the number and its noun", () => {
    // 6-person data-engineers: person, data
    expect(run(r(1), "6-person data-engineers").findings).toEqual([]);
    expect(run(r(2), "6-person data-engineers").findings.map((f) => f.reason)).toEqual([
      'XX-003 6 exceeds ceiling 5 in "6-person data-engineers"',
    ]);
    // A whole hyphenated word between them is one gap word.
    expect(run(r(1), "6 full-time engineers").findings).toHaveLength(1);
    expect(run(r(0), "6 full-time engineers").findings).toEqual([]);
  });
  it("a hyphen that is not between a number and a noun does not make one", () => {
    expect(run(r(0), "engineer-6").findings).toEqual([]);
    expect(run(r(0), "6-person").findings).toEqual([]);
  });
});

describe("T-CEIL-05: exact comparison", () => {
  const r = (max: number) => ceiling({ id: "XX-003", nouns: ["percent"], max, gap: 0, bare: "advisory" });
  it("99.95 exceeds 99.9; 0.3 equals 0.30", () => {
    expect(run(r(99.9), "99.95 percent").findings.map((f) => f.reason)).toEqual([
      'XX-003 99.95 exceeds ceiling 99.9 in "99.95 percent"',
    ]);
    expect(run(r(99.9), "99.9 percent").findings.map((f) => f.reason)).toEqual([
      'XX-003 upper bound 99.9 stated without a range in "99.9 percent"',
    ]);
    expect(run(r(0.3), "0.30 percent").findings.map((f) => f.reason)).toEqual([
      'XX-003 upper bound 0.3 stated without a range in "0.30 percent"',
    ]);
    expect(run(r(0.3), "0.31 percent").findings.map((f) => f.reason)).toEqual([
      'XX-003 0.31 exceeds ceiling 0.3 in "0.31 percent"',
    ]);
    expect(run(r(0.3), "0.299999 percent").findings).toEqual([]);
  });
  it("a value that binary floating point cannot tell from the ceiling is still told apart", () => {
    expect(run(r(0.1), "0.1000000000000001 percent").findings.map((f) => f.reason)).toEqual([
      'XX-003 0.1000000000000001 exceeds ceiling 0.1 in "0.1000000000000001 percent"',
    ]);
    expect(run(r(9007199254740991), "9007199254740993 percent").findings).toHaveLength(1);
  });
  it("a printed value has its thousands separators removed", () => {
    expect(run(r(1000), "1,200.5 percent").findings.map((f) => f.reason)).toEqual([
      'XX-003 1200.5 exceeds ceiling 1000 in "1,200.5 percent"',
    ]);
  });
  it("a ceiling with a decimal prints as written by the rule, never in exponent form", () => {
    expect(run(r(0.000001), "0.000002 percent").findings.map((f) => f.reason)).toEqual([
      'XX-003 0.000002 exceeds ceiling 0.000001 in "0.000002 percent"',
    ]);
    expect(run(r(1e21), "1000000000000000000001 percent").findings.map((f) => f.reason)).toEqual([
      'XX-003 1000000000000000000001 exceeds ceiling 1000000000000000000000 in "1000000000000000000001 percent"',
    ]);
  });
  it("a sentence-final 12 hours. is read as 12", () => {
    const h = ceiling({ id: "XX-003", nouns: ["hours"], max: 11, gap: 0 });
    expect(run(h, "It lasts 12 hours.").findings.map((f) => f.reason)).toEqual(['XX-003 12 exceeds ceiling 11 in "12 hours"']);
  });
  it("% needs no gap and no boundary: 40% is 40", () => {
    const p = ceiling({ id: "XX-003", nouns: ["%"], max: 30, gap: 0 });
    expect(run(p, "40%").findings.map((f) => f.reason)).toEqual(['XX-003 40 exceeds ceiling 30 in "40%"']);
    expect(run(p, "40 %").findings.map((f) => f.reason)).toEqual(['XX-003 40 exceeds ceiling 30 in "40 %"']);
    expect(run(p, "40% 41%").findings).toHaveLength(2);
  });
  it("a long phrase is quoted: 60 characters whole, 61 cut to 57 and ...", () => {
    const noun = "e".repeat(60 - "6 ".length);
    const r2 = ceiling({ id: "XX-003", nouns: [noun, noun + "e"], max: 5, gap: 0 });
    expect(run(r2, `6 ${noun}`).findings.map((f) => f.reason)).toEqual([`XX-003 6 exceeds ceiling 5 in "6 ${noun}"`]);
    expect(run(r2, `6 ${noun}e`).findings.map((f) => f.reason)).toEqual([
      `XX-003 6 exceeds ceiling 5 in "${("6 " + noun + "e").slice(0, 57)}..."`,
    ]);
  });
});

describe("T-CEIL-06: known limit L5 and its kin", () => {
  it("vague quantities, currency and magnitude suffixes are not judged", () => {
    const texts = [
      "Mentored many engineers.",
      "Mentored a large team of engineers.",
      "Mentored seis engineers.",
      "Mentored a fleet of engineers.",
      "Mentored 2M engineers.",
      "Mentored 5k engineers.",
      "Mentored $2M engineers.",
      "Mentored thousands of engineers.",
      "Mentored a thousand engineers.",
      "Mentored hundreds of engineers.",
      "All-day battery life.",
    ];
    for (const t of texts) expect(run(jd3(), t), t).toEqual({ findings: [], allowed: [] });
  });
  it("$2 million is the number 2 and the word million, which counts only as a noun", () => {
    const r = ceiling({ id: "XX-003", nouns: ["million"], max: 1, gap: 0 });
    expect(run(r, "$2 million").findings.map((f) => f.reason)).toEqual(['XX-003 2 exceeds ceiling 1 in "2 million"']);
    expect(run(ceiling({ id: "XX-003", nouns: ["engineers"], max: 1, gap: 2 }), "$2 million engineers").findings).toHaveLength(1);
  });
  it("T-ADV-05: number evasion", () => {
    const cases: [string, string][] = [
      ["Mentored a dozen engineers", "12 exceeds"],
      ["Mentored 5+ engineers", "5+ exceeds"],
      ["Mentored six to eight engineers", "8 exceeds"],
      ["Mentored more than 5 engineers", "6+ exceeds"],
      ["Mentoring a 6-engineer team", "6 exceeds"],
    ];
    for (const [t, want] of cases) {
      const f = run(jd3(), t).findings;
      expect(f, t).toHaveLength(1);
      expect((f[0] as { reason: string }).reason.startsWith(`JD-003 ${want}`), t).toBe(true);
    }
  });
});
