import { describe, expect, it } from "vitest";
import { compareDecimal, findNumbers, orMoreAfter } from "../../../src/match/numbers.js";
import type { NumberExpr } from "../../../src/match/numbers.js";
import { limitMs } from "../../speed.js";

// DESIGN.md 4.10. Each row: the text and every expression found, as
// [the text of its span, value, range, open]. The span is checked as an
// exact start and end, found by searching for the phrase from the end of the one before.

type Row = [string, [string, string, boolean, boolean][]];

function expected(text: string, want: Row[1]): NumberExpr[] {
  let from = 0;
  return want.map(([phrase, value, range, open]) => {
    const i = text.indexOf(phrase, from);
    if (i === -1) throw new Error(`row error: ${JSON.stringify(phrase)} not in ${JSON.stringify(text)}`);
    from = i + phrase.length;
    return { start: i, end: i + phrase.length, value, range, open };
  });
}

function table(rows: Row[]): void {
  for (const [text, want] of rows) {
    it(JSON.stringify(text), () => {
      // Whether a number is a year has a table of its own, "years and dates are marked".
      expect(findNumbers(text).map(({ year: _, ...n }) => n)).toEqual(expected(text, want));
    });
  }
}

const one = (phrase: string, value: string, range = false, open = false): Row[1] => [[phrase, value, range, open]];

describe("T-NUM: digits", () => {
  table([
    ["6", one("6", "6")],
    ["Mentored 6 engineers.", one("6", "6")],
    ["1,200", one("1,200", "1200")],
    ["1,200,300", one("1,200,300", "1200300")],
    ["12.5", one("12.5", "12.5")],
    ["99.95", one("99.95", "99.95")],
    ["1,200.5", one("1,200.5", "1200.5")],
    ["0.30", one("0.30", "0.30")],
    ["12 hours.", one("12", "12")],
    ["It took 12.", one("12", "12")],
    ["12.", one("12", "12")],
    ["a comma that does not group: 2,3", [["2", "2", false, false], ["3", "3", false, false]]],
    ["1,2000", [["1", "1", false, false], ["2000", "2000", false, false]]],
    ["1,20", [["1", "1", false, false], ["20", "20", false, false]]],
    ["1234,567", [["1234", "1234", false, false], ["567", "567", false, false]]],
    ["1,200abc", [["1", "1", false, false]]],
    ["7 8 9", [["7", "7", false, false], ["8", "8", false, false], ["9", "9", false, false]]],
  ]);
});

describe("T-NUM: number words", () => {
  table([
    ["zero", one("zero", "0")],
    ["seven", one("seven", "7")],
    ["Eleven", one("Eleven", "11")],
    ["nineteen", one("nineteen", "19")],
    ["twenty", one("twenty", "20")],
    ["ninety", one("ninety", "90")],
    ["twenty-five", one("twenty-five", "25")],
    ["twenty five", one("twenty five", "25")],
    ["TWENTY-FIVE", one("TWENTY-FIVE", "25")],
    ["twenty-\nfive", one("twenty-\nfive", "25")],
    ["twenty\nfive", one("twenty\nfive", "25")],
    ["twenty\n\nfive", [["twenty", "20", false, false], ["five", "5", false, false]]],
    ["twenty   five", one("twenty   five", "25")],
    ["twenty ten", [["twenty", "20", false, false], ["ten", "10", false, false]]],
    ["ninety nine", one("ninety nine", "99")],
    ["hundred", one("hundred", "100")],
    ["a hundred", one("a hundred", "100")],
    ["dozen", one("dozen", "12")],
    ["a dozen", one("a dozen", "12")],
    ["half a dozen", one("half a dozen", "6")],
    ["half dozen", one("half dozen", "6")],
    ["two hundred", one("two hundred", "200")],
    ["5 dozen", one("5 dozen", "60")],
    ["5 hundred", one("5 hundred", "500")],
    ["twenty five hundred", one("twenty five hundred", "2500")],
    ["two dozen", one("two dozen", "24")],
    ["two hundred and five", one("two hundred and five", "205")],
    ["two hundred five", one("two hundred five", "205")],
    ["a hundred and twenty", one("a hundred and twenty", "120")],
    ["three hundred sixty five", one("three hundred sixty five", "365")],
    ["one hundred and one", one("one hundred and one", "101")],
    ["two hundred and", [["two hundred", "200", false, false]]],
    ["2.5 dozen", [["2.5", "2.5", false, false], ["dozen", "12", false, false]]],
    ["a half", []],
    ["a a dozen", one("a dozen", "12")],
    ["dozens", one("dozens", "24", false, true)],
    ["dozens of engineers", one("dozens", "24", false, true)],
  ]);
});

describe("T-NUM: ranges", () => {
  table([
    ["3 to 5", one("3 to 5", "5", true)],
    ["3-5", one("3-5", "5", true)],
    ["3\u20135", one("3\u20135", "5", true)],
    ["3\u20145", one("3\u20145", "5", true)],
    ["3 or 5", one("3 or 5", "5", true)],
    ["5 to 3", one("5 to 3", "5", true)],
    ["from 3 to 5", one("from 3 to 5", "5", true)],
    ["between 3 and 5", one("between 3 and 5", "5", true)],
    ["three to five", one("three to five", "5", true)],
    ["six to eight", one("six to eight", "8", true)],
    ["twenty-five to thirty", one("twenty-five to thirty", "30", true)],
    ["3-12", one("3-12", "12", true)],
    ["3-12 developers", one("3-12", "12", true)],
    ["99.9-100.0", one("99.9-100.0", "100.0", true)],
    ["from 3-5", one("3-5", "5", true)],
    ["05/2019 - 5 engineers", [["05", "05", false, false], ["2019", "2019", false, false], ["5", "5", false, false]]],
    ["3 - 5", [["3", "3", false, false], ["5", "5", false, false]]],
    ["3 -5", [["3", "3", false, false], ["5", "5", false, false]]],
    ["3- 5", [["3", "3", false, false], ["5", "5", false, false]]],
    ["3 to", one("3", "3")],
    ["3 to x", one("3", "3")],
    ["3 to\n\n5", [["3", "3", false, false], ["5", "5", false, false]]],
    ["3 to\n5", one("3 to\n5", "5", true)],
    // DESIGN.md 4.10: a number later in a hyphenated word belongs to that word.
    ["3-5-8", one("3-5", "5", true)],
    ["from 3", one("3", "3")],
    ["between 3 or 5", one("3 or 5", "5", true)],
  ]);
});

describe("T-NUM: open-ended and up-to", () => {
  table([
    ["8+", one("8+", "8", false, true)],
    ["5+ engineers", one("5+", "5", false, true)],
    ["5+engineers", one("5+", "5", false, true)],
    ["3-5+", one("3-5+", "5", true, true)],
    ["3 to 5+", one("3 to 5+", "5", true, true)],
    ["more than 4", one("more than 4", "5", false, true)],
    ["More Than 4", one("More Than 4", "5", false, true)],
    ["more\nthan 4", one("more\nthan 4", "5", false, true)],
    ["over 5", one("over 5", "6", false, true)],
    ["over 99.9", one("over 99.9", "100.0", false, true)],
    ["over 0.30", one("over 0.30", "0.31", false, true)],
    ["over 999", one("over 999", "1000", false, true)],
    ["over 1,200", one("over 1,200", "1201", false, true)],
    ["over five", one("over five", "6", false, true)],
    ["at least 5", one("at least 5", "5", false, true)],
    ["upwards of 5", one("upwards of 5", "5", false, true)],
    ["5 or more", one("5 or more", "5", false, true)],
    ["five or more", one("five or more", "5", false, true)],
    ["up to 5", one("up to 5", "5")],
    ["Up to 13 hours", one("Up to 13", "13")],
    ["as many as 5", one("as many as 5", "5")],
    ["as many as five", one("as many as five", "5")],
    ["up to 3-5", one("3-5", "5", true)],
    ["up to three to five", one("three to five", "5", true)],
    ["more than 3 to 5", one("3 to 5", "5", true)],
    ["over 5+", one("5+", "5", false, true)],
    ["at least 5 or more", one("5 or more", "5", false, true)],
    ["more than a dozen", one("more than a dozen", "13", false, true)],
    ["over", []],
    ["more than", []],
    ["more than many", []],
    ["up", []],
    ["as many as", []],
    ["at least", []],
  ]);
});

describe("T-NUM: negated bounds, and a range with `or more`", () => {
  table([
    ["no more than 5", one("no more than 5", "5")],
    ["not more than a dozen", one("not more than a dozen", "12")],
    ["No fewer than five", one("No fewer than five", "5", false, true)],
    ["no less than 99.9", one("no less than 99.9", "99.9", false, true)],
    ["not less than\n5", one("not less than\n5", "5", false, true)],
    ["no more than 3 to 5", one("3 to 5", "5", true)],
    ["no, more than 5", one("more than 5", "6", false, true)],
    ["no more 5", one("5", "5")],
    ["fewer than 5", one("5", "5")],
    ["three to five or more", one("three to five or more", "5", true, true)],
    ["3-5 or more", one("3-5 or more", "5", true, true)],
    ["from 3 to 5 or more", one("from 3 to 5 or more", "5", true, true)],
    ["between 3 and 5 or more", one("between 3 and 5 or more", "5", true, true)],
    ["3 to 5 or 9", [["3 to 5", "5", true, false], ["9", "9", false, false]]],
    ["3 to 5, or more", one("3 to 5", "5", true)],
  ]);
});

describe("T-NUM: years and dates are marked", () => {
  const years = (text: string): string[] =>
    findNumbers(text).map((n) => `${text.slice(n.start, n.end)}: ${n.year ?? "count"}`);
  const rows: [string, string[]][] = [
    // A year for certain: a word, a month, a slash or a date range says so.
    ["since 2019", ["2019: certain"]],
    ["Until 1999", ["1999: certain"]],
    ["during 2019", ["2019: certain"]],
    ["May 2019", ["2019: certain"]],
    ["Sept. 2019", ["2019: certain"]],
    ["05/2019", ["05: certain", "2019: certain"]],
    ["12/05/2019", ["12: certain", "05: certain", "2019: certain"]],
    ["2019 - 2023", ["2019: certain", "2023: certain"]],
    ["2019 \u2013 Present", ["2019: certain"]],
    ["2019 to current", ["2019: certain"]],
    ["2018 - Feb 2019", ["2018: certain", "2019: certain"]],
    ["2018-Feb 2019", ["2018: certain", "2019: certain"]],
    ["from May 2019", ["2019: certain"]],
    // A year unless its noun comes straight after it.
    ["2019-2023 to Present", ["2019-2023: likely"]],
    ["in 2019", ["2019: likely"]],
    ["From\n2019", ["2019: likely"]],
    ["2019-2023", ["2019-2023: likely"]],
    ["from 2019 to 2023", ["from 2019 to 2023: likely"]],
    ["between 2019 and 2023", ["between 2019 and 2023: likely"]],
    ["2019-20", ["2019-20: likely"]],
    // Counts.
    ["2019 engineers", ["2019: count"]],
    ["by 2019 engineers", ["2019: count"]],
    ["in 2,019", ["2,019: count"]],
    ["in 2019.5", ["2019.5: count"]],
    ["in 2019+", ["2019+: count"]],
    ["in 2019 or more", ["2019 or more: count"]],
    ["in 1899 to 2100", ["1899 to 2100: count"]],
    ["in 02019", ["02019: count"]],
    ["since over 2000", ["over 2000: count"]],
    ["from 5 to 2019", ["from 5 to 2019: count"]],
    ["2019 - 5", ["2019: count", "5: count"]],
    ["05/2019 - 5 engineers", ["05: certain", "2019: certain", "5: count"]],
    ["2019-15", ["2019-15: count"]],
    ["2019 and 2023", ["2019: count", "2023: count"]],
    ["5/12", ["5: count", "12: count"]],
    ["120/2019", ["120: count", "2019: count"]],
    ["in 2019 or 5", ["2019 or 5: count"]],
    // DESIGN.md 4.10: the day of a month name with its capital counts only when its noun comes straight after.
    ["May 12", ["12: likely"]],
    ["May\n\n2019", ["2019: count"]],
    ["Mayor 2019", ["2019: count"]],
    ["within 2019", ["2019: count"]],
  ];
  for (const [text, want] of rows) it(JSON.stringify(text), () => expect(years(text)).toEqual(want));
  it("long repeated dates take linear time", () => {
    const t0 = performance.now();
    for (const u of ["in 2019 ", "2019 - ", "2019-", "05/", "05/2019 ", "May 2019 to ", "between 2019 and "]) {
      findNumbers(u.repeat(20_000));
    }
    findNumbers(`2019${" ".repeat(200_000)}2019`);
    expect(performance.now() - t0).toBeLessThan(limitMs(5_000));
  });
});

describe("T-NUM: edges, hyphenated words and units", () => {
  table([
    ["6-engineer", one("6", "6")],
    ["12-developer", one("12", "12")],
    ["8-data-engineers", one("8", "8")],
    ["fourteen-hour", one("fourteen", "14")],
    ["a 6-engineer team", one("6", "6")],
    ["x-6", []],
    ["40%", one("40", "40")],
    ["30.5 percent", one("30.5", "30.5")],
    ["31 per cent", one("31", "31")],
    ["(6)", one("6", "6")],
    ["\"6\"", one("6", "6")],
    ["6/7", [["6", "6", false, false], ["7", "7", false, false]]],
    ["$2 million", one("2", "2")],
  ]);
});

describe("T-NUM: text that only looks like a number expression finds nothing", () => {
  const nothing = [
    "w6", "6th", "2M", "3.2.1", "\u00BD", "2\u00BD", "1\u20442", "21\u20442", "often", "someone", "sixth",
    "network", "ten2", "2ten", "5k", "x2", "1.2.3.4", "$2M", "tenth", "seventeenth", "a hundredth", "adozen",
    "dozenss", "hundreds", "thousand", "million", "many engineers", "seis", "2.5.1 engineers", "v1.2.3", "overt",
    "fourty", "0x10", "3e5", "1st", "2nd", "10x", "3.2.1.", "\u0663", "a", "half", "and", "to", "or", "from", "between",
  ];
  for (const t of nothing) {
    it(JSON.stringify(t), () => {
      expect(findNumbers(t)).toEqual([]);
    });
  }

  it("overt 5: the 5 is found, and is not open", () => {
    expect(findNumbers("overt 5")).toEqual([{ start: 6, end: 7, value: "5", range: false, open: false }]);
  });
  it("a number that touches a letter does not hide its neighbour", () => {
    expect(findNumbers("6th 7")).toEqual([{ start: 4, end: 5, value: "7", range: false, open: false }]);
    expect(findNumbers("w6 7 2M")).toEqual([{ start: 3, end: 4, value: "7", range: false, open: false }]);
  });
  it("a range does not form around a number that touches a letter", () => {
    expect(findNumbers("3-5x")).toEqual([{ start: 0, end: 1, value: "3", range: false, open: false }]);
    expect(findNumbers("x3-5")).toEqual([]);
  });
});

describe("T-NUM: spans never overlap and stay in order", () => {
  it("on a mixed sentence", () => {
    const t = "from 3 to 5, over 7, twenty-five or more, 3-5+ and up to a hundred, half a dozen, 1,2,3.";
    const r = findNumbers(t);
    for (let i = 1; i < r.length; i++) expect((r[i] as NumberExpr).start).toBeGreaterThanOrEqual((r[i - 1] as NumberExpr).end);
    expect(r.map((x) => t.slice(x.start, x.end))).toEqual([
      "from 3 to 5", "over 7", "twenty-five or more", "3-5+", "up to a hundred", "half a dozen", "1", "2", "3",
    ]);
    expect(r.map((x) => [x.value, x.range, x.open])).toEqual([
      ["5", true, false], ["8", false, true], ["25", false, true], ["5", true, true], ["100", false, false],
      ["6", false, false], ["1", false, false], ["2", false, false], ["3", false, false],
    ]);
  });
});

describe("T-NUM: exact decimals", () => {
  const cmp: [string, string, -1 | 0 | 1][] = [
    ["0.3", "0.30", 0],
    ["0.30", "0.3", 0],
    ["99.95", "99.9", 1],
    ["99.9", "99.95", -1],
    ["12", "12.5", -1],
    ["12.5", "12", 1],
    ["12", "12.0", 0],
    ["007", "7", 0],
    ["0", "0.000", 0],
    ["10", "9", 1],
    ["9", "10", -1],
    ["100.0", "99.99", 1],
    ["1200", "1199.999999", 1],
    ["0.000001", "0", 1],
    ["5", "5", 0],
    ["9007199254740993", "9007199254740992", 1],
    ["0.1000000000000000055511151231257827", "0.1", 1],
  ];
  for (const [a, b, want] of cmp) {
    it(`compareDecimal(${a}, ${b}) is ${want}`, () => {
      expect(compareDecimal(a, b)).toBe(want);
    });
  }
  it("a number of 200,000 digits is one expression, compared exactly", () => {
    const big = "9".repeat(200000);
    const r = findNumbers(big);
    expect(r).toEqual([{ start: 0, end: 200000, value: big, range: false, open: false }]);
    expect(compareDecimal(big, "9".repeat(199999) + "8")).toBe(1);
    expect(compareDecimal(big, big)).toBe(0);
  });
});

describe("T-NUM: worst cases are linear", () => {
  const units = ["to 5 ", "5-", "5,", "5 ", "twenty ", "hundred ", "dozen ", "more than ", "over ", "a ", "half ", "and ", "0", " "];
  for (const u of units) {
    it(`20,000 repeats of ${JSON.stringify(u)}`, () => {
      const t = u.repeat(20000);
      const a = performance.now();
      const r = findNumbers(t);
      const ms = performance.now() - a;
      expect(ms).toBeLessThan(limitMs(2000));
      for (let i = 1; i < r.length; i++) expect((r[i] as NumberExpr).start).toBeGreaterThanOrEqual((r[i - 1] as NumberExpr).end);
    });
  }
  it("200,000 spaces and 200,000 digits", () => {
    for (const t of [" ".repeat(200000), "1".repeat(200000), "5" + " ".repeat(200000) + "to" + " ".repeat(200000) + "6", "5,".repeat(100000)]) {
      const a = performance.now();
      findNumbers(t);
      expect(performance.now() - a).toBeLessThan(limitMs(2000));
    }
  });
});

describe("T-NUM (B-F5): `between` takes the `and` that gives a range", () => {
  table([
    ["between one hundred and two hundred", one("between one hundred and two hundred", "200", true)],
    ["between one hundred and fifty and two hundred", one("between one hundred and fifty and two hundred", "200", true)],
    ["between one hundred and two hundred fifty", one("between one hundred and two hundred fifty", "250", true)],
    ["between 100 and 200", one("between 100 and 200", "200", true)],
    ["between one hundred and fifty", one("one hundred and fifty", "150")],
    ["one hundred and two hundred", [["one hundred", "100", false, false], ["two hundred", "200", false, false]]],
    ["one hundred and two dozen", [["one hundred", "100", false, false], ["two dozen", "24", false, false]]],
    ["one hundred and two", one("one hundred and two", "102")],
  ]);
});

describe("T-NUM (B-F15): a decimal that touches a letter holds no number", () => {
  it("`13.5V` and `13.5k` find nothing, and a number after them is still found", () => {
    for (const t of ["13.5V", "13.5k", "13.5M", "13.5th", "0.5x", "13.5V."]) expect(findNumbers(t), t).toEqual([]);
    expect(findNumbers("13.5V, 12 hours").map((n) => n.value)).toEqual(["12"]);
    expect(findNumbers("13.5 hours").map((n) => n.value)).toEqual(["13.5"]);
  });
});

describe("T-NUM (B-F13): the number of a list marker", () => {
  const values = (text: string, lineStart: boolean): string[] => findNumbers(text, lineStart).map((n) => n.value);
  it("is no number at the start of a line, with `.` or `)` and a space, a tab or the end", () => {
    expect(values("6. Mentored 3 engineers.", true)).toEqual(["3"]);
    expect(values("7) Mentored four engineers.", true)).toEqual(["4"]);
    expect(values("  13. 12 hours", true)).toEqual(["12"]);
    expect(values("8.\t3-5 engineers", true)).toEqual(["5"]);
    expect(values("9.", true)).toEqual([]);
  });
  it("is a number elsewhere: mid-line, without a space after it, or as a decimal", () => {
    expect(values("6. Mentored 3 engineers.", false)).toEqual(["6", "3"]);
    expect(values("6.5 engineers", true)).toEqual(["6.5"]);
    expect(values("6.x", true)).toEqual(["6"]);
    expect(values("6,000 engineers", true)).toEqual(["6000"]);
    expect(values("Item 6. Engineers", true)).toEqual(["6"]);
  });
});

describe("T-NUM (B-F14): a number later in a hyphenated word", () => {
  const values = (text: string): string[] => findNumbers(text).map((n) => n.value);
  it("is no number: `level-6`, `grade-7`, `tier-six`, `x-6`", () => {
    for (const t of ["level-6 engineers", "grade-7", "tier-six", "x-6", "x3-5", "Q-3"]) expect(values(t), t).toEqual([]);
  });
  it("but the parts of a range and of a number word are read with their first part", () => {
    expect(values("6-10-person")).toEqual(["10"]);
    expect(values("twenty-five")).toEqual(["25"]);
    expect(values("3-5")).toEqual(["5"]);
    expect(values("6-engineer")).toEqual(["6"]);
    expect(values("8-data-engineers")).toEqual(["8"]);
  });
  it("the words of a form may be joined by hyphens: no part of it is lost", () => {
    const seen = (text: string): string[] =>
      findNumbers(text).map((n) => `${text.slice(n.start, n.end)}=${n.value}${n.open ? "+" : ""}${n.range ? " range" : ""}`);
    const rows: [string, string][] = [
      ["a half-dozen engineers", "half-dozen=6"],
      ["half-a-dozen engineers", "half-a-dozen=6"],
      ["two-dozen engineers", "two-dozen=24"],
      ["a 5-dozen-engineer team", "5-dozen=60"],
      ["a five-hundred person team", "five-hundred=500"],
      ["twenty-five-hundred engineers", "twenty-five-hundred=2500"],
      ["one-hundred-and-five engineers", "one-hundred-and-five=105"],
      ["one-hundred-twenty-five engineers", "one-hundred-twenty-five=125"],
      ["a 10-to-12-person team", "10-to-12=12 range"],
      ["10- to 12-person teams", "10- to 12=12 range"],
      ["five-or-six engineers", "five-or-six=6 range"],
      ["2019-to-2023 engineers", "2019-to-2023=2023 range"],
      ["12-or-more engineers", "12-or-more=12+"],
      ["up-to-12 engineers", "up-to-12=12"],
      ["up-to-\n12 engineers", "up-to-\n12=12"],
      ["as-many-as-12 engineers", "as-many-as-12=12"],
      ["more-than-12 engineers", "more-than-12=13+"],
      ["at-least-12 engineers", "at-least-12=12+"],
      ["not-more-than-5 engineers", "not-more-than-5=5"],
      ["well-over 12 engineers", "over 12=13+"],
    ];
    for (const [text, want] of rows) expect(seen(text), text).toEqual([want]);
    expect(findNumbers("In 2019-to-2023, five engineers").map((n) => [n.value, n.year])).toEqual([["2023", "likely"], ["5", undefined]]);
    // A hyphen with a space before it joins nothing.
    expect(seen("half - dozen")).toEqual(["dozen=12"]);
    expect(seen("10 -to 12")).toEqual(["10=10", "12=12"]);
  });
  it("a number after a hyphen with a space, or after a bracket, is a number", () => {
    expect(values("x - 6")).toEqual(["6"]);
    expect(values("(-6)")).toEqual(["6"]);
    expect(values("level -6")).toEqual(["6"]);
  });
});

describe("T-NUM (N-3): where `or more` ends", () => {
  it("straight after a noun or unit, one run of whitespace between", () => {
    const t = "12 hours or more.";
    expect(orMoreAfter(t, 8)).toBe(16);
    expect(orMoreAfter("30% or longer", 3)).toBe(13);
    expect(orMoreAfter("x or greater", 1)).toBe(12);
    expect(orMoreAfter("x\nor HIGHER", 1)).toBe(11);
  });
  it("not after a comma, a second run, a blank line or part of a word", () => {
    expect(orMoreAfter("12 hours, or more", 8)).toBeUndefined();
    expect(orMoreAfter("12 hours a day or more", 8)).toBeUndefined();
    expect(orMoreAfter("12 hours\n\nor more", 8)).toBeUndefined();
    expect(orMoreAfter("12 hours or morel", 8)).toBeUndefined();
    expect(orMoreAfter("12 hours or less", 8)).toBeUndefined();
    expect(orMoreAfter("12 hoursor more", 8)).toBeUndefined();
  });
  it("`12 or longer`, `12 or greater` and `12 or higher` read as `12 or more` does", () => {
    for (const w of ["longer", "greater", "higher"]) {
      expect(findNumbers(`12 or ${w} hours`).map((n) => [n.value, n.open])).toEqual([["12", true]]);
    }
  });
});

describe("T-NUM (B-F3): a range with a number in words is no range of years", () => {
  // B-F9, B-F10, B-F11 and N-2 have their rows in "years and dates, every row of both tables".
  const years = (text: string): string[] =>
    findNumbers(text).map((n) => `${text.slice(n.start, n.end)}: ${n.year ?? "count"}`);
  it("`from 2000 to ten` is a count, `from 2000 to 2010` is not", () => {
    expect(years("in 2000 to ten")).toEqual(["2000 to ten: count"]);
    expect(years("from 2000 to ten")).toEqual(["from 2000 to ten: count"]);
    expect(years("from ten to 2000")).toEqual(["from ten to 2000: count"]);
    expect(years("from 2000 to 10")).toEqual(["from 2000 to 10: count"]);
    expect(years("from 2000 to 2010")).toEqual(["from 2000 to 2010: likely"]);
    expect(years("between 2000 and a hundred")).toEqual(["between 2000 and a hundred: count"]);
  });
});

describe("T-NUM: years and dates, every row of both tables (B-F9) (B-F10) (B-F11) (N-2)", () => {
  it("what only looks like a date or a pair of years is a count", () => {
    const seen = (text: string): string[] =>
      findNumbers(text).map((n) => `${text.slice(n.start, n.end)}: ${n.year ?? "count"}`);
    expect(seen("2019-250 staff")).toEqual(["2019-250: count"]);
    expect(seen("2020/12/45 engineers")).toEqual(["2020: certain", "12: certain", "45: count"]);
    expect(seen("15-2019 engineers")).toEqual(["15-2019: count"]);
    expect(seen("March 15; 2019 engineers")).toEqual(["15: likely", "2019: count"]);
    expect(seen("By 2019; 2020 engineers")).toEqual(["2019: certain", "2020: count"]);
    expect(seen("2019 - May 12 engineers")).toEqual(["2019: count", "12: likely"]);
    // A year and a month that may be two years: it still counts when its noun is straight after it.
    expect(seen("1990-12 engineers")).toEqual(["1990-12: likely"]);
  });
  const years = (text: string): string[] =>
    findNumbers(text).map((n) => `${text.slice(n.start, n.end)}: ${n.year ?? "count"}`);
  const rows: [string, string[]][] = [
    // Never a count: after since, until, during.
    ["since 2019", ["2019: certain"]],
    ["until 2019", ["2019: certain"]],
    ["during 2019", ["2019: certain"]],
    // Never a count: in a date, with a month name.
    ["May 2019", ["2019: certain"]],
    ["15 March 2019", ["15: certain", "2019: certain"]],
    ["March 15, 2019", ["15: certain", "2019: certain"]],
    ["March 15 2019", ["15: certain", "2019: certain"]],
    ["March 15,2019", ["15: certain", "2019: certain"]],
    // Never a count: slashes or hyphens, the year first or last (B-F11, N-2).
    ["05/2019", ["05: certain", "2019: certain"]],
    ["12/05/2019", ["12: certain", "05: certain", "2019: certain"]],
    ["2020/12/31", ["2020: certain", "12: certain", "31: certain"]],
    ["2020/12", ["2020: certain", "12: certain"]],
    // (a hyphen reads as a range, so the date is one expression, and the part after a second hyphen is no number)
    ["2024-03-15", ["2024-03: certain"]],
    ["15-03-2024", ["15-03: certain"]],
    ["03-2024", ["03-2024: certain"]],
    ["2024-03", ["2024-03: certain"]],
    ["2019-12", ["2019-12: certain"]],
    // Never a count: a range with a date, Present or Current on the other side, or spaces around the dash.
    ["2019 - 2023", ["2019: certain", "2023: certain"]],
    ["2019 \u2013 Present", ["2019: certain"]],
    ["2019 to Current", ["2019: certain"]],
    ["May 2018 - 2019", ["2018: certain", "2019: certain"]],
    // Never a count: a year after a year that is none (N-2 and the list row).
    ["in 2019, 2020 and 2021", ["2019: certain", "2020: certain", "2021: certain"]],
    ["2019, 2020, 2021", ["2019: certain", "2020: certain", "2021: certain"]],
    ["2019, 2020 & 2021", ["2019: certain", "2020: certain", "2021: certain"]],
    ["2019, or 2020", ["2019: certain", "2020: certain"]],
    // Never a count: straight before a comma, a colon, a semicolon or a closing bracket.
    ["By 2020, engineers", ["2020: certain"]],
    ["Q3 2019: engineers", ["2019: certain"]],
    ["by 2020; engineers", ["2020: certain"]],
    ["(since 2020) engineers", ["2020: certain"]],
    ["[2020] engineers", ["2020: certain"]],
    ["(2020) engineers", ["2020: certain"]],
    // A count only when its noun is straight after: after in or from.
    ["in 2019", ["2019: likely"]],
    ["from 2019", ["2019: likely"]],
    // A count only when its noun is straight after: a range or pair of two years (B-F9, B-F10).
    ["2019-2023", ["2019-2023: likely"]],
    ["2019 to 2023", ["2019 to 2023: likely"]],
    ["2019 or 2020", ["2019 or 2020: likely"]],
    ["In 2019 or 2020, engineers", ["2019 or 2020: likely"]],
    ["between 2019 and 2023", ["between 2019 and 2023: likely"]],
    ["2019/2020", ["2019: likely", "2020: likely"]],
    ["2019-20", ["2019-20: likely"]],
    ["2019/20", ["2019: likely", "20: likely"]],
    ["1999-00", ["1999-00: likely"]],
    ["1999/00", ["1999: likely", "00: likely"]],
    ["1999-2000", ["1999-2000: likely"]],
    ["2098-99", ["2098-99: likely"]],
    // A count only when its noun is straight after: the day of a month name with its capital.
    ["March 15", ["15: likely"]],
    ["on March 15,", ["15: likely"]],
    ["In May 12 engineers joined", ["12: likely"]],
    ["15 March", ["15: certain"]],
    ["on 15 March,", ["15: certain"]],
    // Counts.
    ["2019 engineers", ["2019: count"]],
    ["In May 12 engineers", ["12: likely"]],
    ["may 12 engineers", ["12: count"]],
    ["15 march", ["15: count"]],
    ["2019 and 2023", ["2019: count", "2023: count"]],
    ["2019, 2020", ["2019: certain", "2020: certain"]],
    ["2099-00", ["2099-00: count"]],
    ["2019-19", ["2019-19: count"]],
    ["2019-15", ["2019-15: count"]],
    ["2019 or more", ["2019 or more: count"]],
    ["2019+", ["2019+: count"]],
  ];
  for (const [text, want] of rows) it(JSON.stringify(text), () => expect(years(text)).toEqual(want));
});

describe("T-NUM (B-F18): a long run of hyphenated numbers is linear", () => {
  it("200 KB of `1-1-1-...`", () => {
    const t0 = performance.now();
    const r = findNumbers("power " + "1-".repeat(100_000) + "1%");
    expect(r.length).toBeGreaterThan(0);
    expect(performance.now() - t0).toBeLessThan(limitMs(1000));
  });
});
