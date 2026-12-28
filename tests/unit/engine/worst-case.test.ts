import { describe, expect, it } from "vitest";
import { runRule } from "../../../src/engine/run.js";
import type { RuleResult } from "../../../src/engine/types.js";
import type { Format, Rule } from "../../../src/rules/schema.js";
import { passes, selectLines, selectorsOf } from "../../../src/text/lines.js";
import { EXAMPLE_FILES, loadExample, pieces } from "./pipeline.js";
import type { Piece } from "./pipeline.js";
import { limitMs } from "../../speed.js";

// Worst cases: each input is run through every rule of both example files, and
// none throws, each takes under 2 seconds in all.

const LIMIT_MS = limitMs(2000);
const loaded = EXAMPLE_FILES.map((f) => loadExample(f));
const all: { rule: Rule; defaults: (typeof loaded)[number]["defaults"] }[] = loaded.flatMap((f) =>
  f.rules.map((rule) => ({ rule, defaults: f.defaults })),
);

function everyRule(source: string, format: Format = "txt"): { ms: number; results: Map<string, RuleResult> } {
  const ps: Piece[] = pieces(source, format);
  const results = new Map<string, RuleResult>();
  const sels = all.map(({ rule }) =>
    ps.map((p) => (rule.lines !== undefined ? selectLines(source, p.region, format, selectorsOf(rule.lines)) : new Set<number>())),
  );
  const t0 = performance.now();
  all.forEach(({ rule, defaults }, i) => {
    const merged: RuleResult = { findings: [], allowed: [] };
    ps.forEach((p, k) => {
      const r = runRule(rule, p.checked, {
        case: defaults.case,
        counts: (line) => passes(rule.lines, line, sels[i]?.[k] as Set<number>),
      });
      merged.findings.push(...r.findings);
      merged.allowed.push(...r.allowed);
    });
    results.set(rule.id, merged);
  });
  return { ms: performance.now() - t0, results };
}

describe("worst cases: 20,000 repeats in one segment", () => {
  const units = [
    "fluent Spanish ",
    "native English speaker ",
    "5 engineers ",
    "mentored ",
    "engineers ",
    "twenty ",
    "hundred ",
    "to 5 ",
    "5-",
    "5,",
  ];
  for (const u of units) {
    it(`${JSON.stringify(u)}: every rule under 2 seconds, none throws`, () => {
      const text = u.repeat(20000);
      const { ms, results } = everyRule(text);
      expect(ms).toBeLessThan(LIMIT_MS);
      expect(results.size).toBe(all.length);
    });
  }

  it("the findings of the repeats are the ones the repeat says", () => {
    const n = 20000;
    const a = everyRule("fluent Spanish ".repeat(n)).results;
    expect((a.get("JD-004") as RuleResult).findings).toHaveLength(n);
    const b = everyRule("native English speaker ".repeat(n)).results;
    expect((b.get("JD-004") as RuleResult).findings).toEqual([]);
    expect((b.get("JD-004") as RuleResult).allowed).toHaveLength(n);
    const c = everyRule("mentored 6 engineers ".repeat(n)).results;
    expect((c.get("JD-003") as RuleResult).findings).toHaveLength(n);
    const d = everyRule("mentored 5 engineers ".repeat(n)).results;
    expect((d.get("JD-003") as RuleResult).findings.every((f) => f.severity === "advisory")).toBe(true);
    expect((d.get("JD-003") as RuleResult).findings).toHaveLength(n);
    const e = everyRule("5 engineers ".repeat(n)).results;
    expect((e.get("JD-003") as RuleResult).findings).toEqual([]);
    const f = everyRule("UL ".repeat(n)).results;
    expect((f.get("WL-004") as RuleResult).findings).toHaveLength(1);
    const g = everyRule("waterproof not waterproof ".repeat(n)).results;
    expect((g.get("WL-003") as RuleResult).findings).toHaveLength(n);
    expect((g.get("WL-003") as RuleResult).allowed).toHaveLength(n);
  });

  it("masked nouns in a long run, with a number before each", () => {
    const text = "battery 13 hours of use ".repeat(20000);
    const r = runRule(
      {
        ...(loaded[1]?.rules.find((x) => x.id === "WL-002") as Rule),
        allow: [{ id: "WL-002-A1", terms: ["hours of use"], reason: "r", fixture: "f", line: 1 }],
      } as Rule,
      pieces(text, "txt")[0]?.checked as Piece["checked"],
      { case: "insensitive", counts: () => true },
    );
    expect(r.findings).toEqual([]);
    expect(r.allowed).toHaveLength(20000);
  });

  it("overlapping terms: every match overlaps its neighbour", () => {
    const text = "a b ".repeat(20000);
    const r = runRule(
      {
        id: "XX-001", line: 1, type: "forbid", severity: "error", status: "approved", message: "m",
        source: { kind: "external", ref: "r" }, fixtures: { must_fail: [], must_pass: [] }, known_limits: [],
        terms: ["a b a", "b a b", "a b", "b a", "a", "b"], allow: [],
      },
      pieces(text, "txt")[0]?.checked as Piece["checked"],
      { case: "insensitive", counts: () => true },
    );
    const t0 = performance.now();
    expect(r.findings.length).toBeGreaterThan(0);
    expect(performance.now() - t0).toBeLessThan(LIMIT_MS);
    for (let i = 1; i < r.findings.length; i++) {
      expect((r.findings[i] as { start: number }).start).toBeGreaterThanOrEqual((r.findings[i - 1] as { end: number }).end);
    }
  });
});

describe("worst cases: one long run", () => {
  it("200,000 digits", () => {
    const { ms, results } = everyRule("1".repeat(200000));
    expect(ms).toBeLessThan(LIMIT_MS);
    expect(results.size).toBe(all.length);
  });
  it("200,000 spaces", () => {
    const { ms } = everyRule(" ".repeat(200000));
    expect(ms).toBeLessThan(LIMIT_MS);
  });
  it("a claim split by 200,000 spaces", () => {
    const text = "mentored 6" + " ".repeat(200000) + "engineers";
    const { ms, results } = everyRule(text);
    expect(ms).toBeLessThan(LIMIT_MS);
    expect((results.get("JD-003") as RuleResult).findings).toHaveLength(1);
  });
  it("a term split by 200,000 spaces, and by 200,000 line breaks", () => {
    const a = everyRule("Quillon" + " ".repeat(200000) + "Talent");
    expect(a.ms).toBeLessThan(LIMIT_MS);
    const b = everyRule("fluent" + "\n".repeat(200000) + "Spanish");
    expect(b.ms).toBeLessThan(LIMIT_MS);
  });
  it("200,000 hyphens and 200,000 digits with a hyphen between each", () => {
    expect(everyRule("-".repeat(200000)).ms).toBeLessThan(LIMIT_MS);
    expect(everyRule("1-".repeat(100000)).ms).toBeLessThan(LIMIT_MS);
    expect(everyRule("6-engineer ".repeat(20000)).ms).toBeLessThan(LIMIT_MS);
    expect(everyRule("8-data-engineers ".repeat(10000)).ms).toBeLessThan(LIMIT_MS);
  });
});

describe("1 MB of mixed prose with every rule", () => {
  const sentences = [
    "I am fluent in Python. My Spanish is conversational.",
    "Native English speaker with conversational Spanish.",
    "Mentored three to five engineers on the platform team.",
    "Mentored 6 engineers and a 7-engineer group.",
    "Larkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023",
    "Contract role, placed through Quillon Talent.",
    "We shipped a best-in-class pipeline; it is not waterproof, but splash resistant (IP54).",
    "UL certification pending. UL listed.",
    "A waterproof case for the garden.",
    "Battery lasts up to 12 hours; some say 14 hours of battery.",
    "Uses 35% less power than the AQ-1, and up to 30% less in the lab.",
    "Fluent, e.g. in Spanish, and bilingual (English and Spanish).",
    "A medical-grade sensor, clinically proven; the AQ-2 diagnoses poor air.",
    "Director of Data. I reported to the director of analytics.",
    "",
    "- A bullet about many engineers and 2M users, w1 w2 w3 w4 14 hours.",
    "A dozen engineers, over 5 of them, mentored by half a dozen seniors.",
    "## Experience",
  ];
  it("completes quickly, and the engine itself is quick", () => {
    let text = "";
    let i = 0;
    while (text.length < 1_000_000) text += (sentences[i++ % sentences.length] as string) + "\n";
    const t0 = performance.now();
    const { ms, results } = everyRule(text);
    const total = performance.now() - t0;
    expect(results.size).toBe(all.length);
    expect(ms).toBeLessThan(limitMs(10000));
    expect(total).toBeLessThan(limitMs(10000));
    // The mix has every kind of finding, so the run was not empty.
    for (const id of ["JD-001", "JD-002", "JD-003", "JD-004", "JD-007", "WL-001", "WL-002", "WL-003", "WL-004", "WL-005"]) {
      expect((results.get(id) as RuleResult).findings.length, id).toBeGreaterThan(0);
    }
    expect((results.get("JD-004") as RuleResult).allowed.length).toBeGreaterThan(0);
  });
  it("the same as Markdown", () => {
    let text = "";
    let i = 0;
    while (text.length < 1_000_000) text += (sentences[i++ % sentences.length] as string) + "\n";
    const { ms, results } = everyRule(text, "md");
    expect(ms).toBeLessThan(limitMs(10000));
    expect((results.get("JD-003") as RuleResult).findings.length).toBeGreaterThan(0);
  });
});

// The rules of the work order 023: each stays under one second, the engine alone.
describe("worst cases of the review fixes (B-F1, B-F2, B-F18)", () => {
  const ONE_SECOND = 1000;
  const base = {
    line: 1, status: "approved", message: "m", source: { kind: "external", ref: "r" },
    fixtures: { must_fail: [], must_pass: [] }, known_limits: [],
  } as const;
  const timed = (rule: Rule, text: string, format: Format = "txt"): { ms: number; r: RuleResult } => {
    const t = pieces(text, format)[0]?.checked as Piece["checked"];
    const t0 = performance.now();
    const r = runRule(rule, t, { case: "insensitive", counts: () => true });
    return { ms: performance.now() - t0, r };
  };

  it("(B-F1) overlapping terms: `a a` in 200 KB of `a a a ...`", () => {
    const rule = { ...base, id: "XX-001", type: "forbid", severity: "error", terms: ["a a"], allow: [] } as Rule;
    const { ms, r } = timed(rule, "a ".repeat(100_000));
    expect(ms).toBeLessThan(ONE_SECOND);
    expect(r.findings).toHaveLength(50_000);
  });

  it("(B-F1) an exception that overlaps itself over 200 KB, and a `with` group that does", () => {
    const masked = {
      ...base, id: "XX-001", type: "forbid", severity: "error", terms: ["a"],
      allow: [{ id: "XX-001-A1", terms: ["a a"], reason: "r", fixture: "f", line: 1 }],
    } as Rule;
    const a = timed(masked, "a ".repeat(100_000));
    expect(a.ms).toBeLessThan(ONE_SECOND);
    expect(a.r.findings).toEqual([]);
    expect(a.r.allowed).toHaveLength(100_000);
    const req = { ...base, id: "XX-002", type: "require_with", severity: "error", when: ["a a"], with: [["a a"]], window: "paragraph" } as Rule;
    const b = timed(req, "a ".repeat(100_000));
    expect(b.ms).toBeLessThan(ONE_SECOND);
    expect(b.r.findings).toEqual([]);
  });

  it("(B-F2) 20,000 anchors and 20,000 neighbours in one segment", () => {
    const rule = {
      ...base, id: "XX-001", type: "forbid", severity: "error", terms: ["go"], allow: [],
      near: { terms: ["now", "soon"], words: 3 },
    } as Rule;
    const { ms, r } = timed(rule, "go now ".repeat(20_000));
    expect(ms).toBeLessThan(ONE_SECOND);
    expect(r.findings).toHaveLength(20_000);
    const hyphens = timed({ ...rule, terms: ["go"], near: { terms: ["go"], words: 1 } } as Rule, "go-".repeat(40_000) + "go");
    expect(hyphens.ms).toBeLessThan(ONE_SECOND);
  });

  it("(B-F6) 20,000 nouns and neighbours in one segment, with a mask on every noun", () => {
    const rule = {
      ...base, id: "XX-003", type: "ceiling", severity: "error", nouns: ["hours", "days"], max: 5, gap_words: 2,
      bare_upper_bound: "ignore",
      near: { terms: ["battery", "charge"], words: 3 },
      allow: [{ id: "XX-003-A1", terms: ["hours"], against: ["charge"], reason: "r", fixture: "f", line: 1 }],
    } as Rule;
    const { ms, r } = timed(rule, "battery charge 12 hours days ".repeat(20_000));
    expect(ms).toBeLessThan(ONE_SECOND);
    expect(r.findings.length).toBeGreaterThan(0);
  });

  it("(B-F18) a 200 KB run of hyphenated numbers before a noun", () => {
    const rule = {
      ...base, id: "WL-005", type: "ceiling", severity: "error", nouns: ["%"], max: 30, gap_words: 0,
      bare_upper_bound: "ignore", near: { terms: ["power"], words: 8 }, allow: [],
    } as Rule;
    for (const text of ["power " + "1-".repeat(99_995) + "1%", "power " + "1-".repeat(50_000) + "x-".repeat(25_000) + "1%"]) {
      const { ms } = timed(rule, text);
      expect(ms).toBeLessThan(ONE_SECOND);
    }
    const noun = { ...rule, nouns: ["engineers"], max: 1, gap_words: 5 } as Rule;
    expect(timed(noun, "power " + "1+".repeat(100_000) + "-engineers").ms).toBeLessThan(ONE_SECOND);
  });
});
