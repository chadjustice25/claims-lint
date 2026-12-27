import { describe, expect, it } from "vitest";
import { at, forbid, run } from "./rules.js";

// DESIGN.md 4.8 and 4.12.

describe("T-FORBID-01: a single term", () => {
  const rule = forbid({ terms: ["single-handedly", "world-class"] });
  it("each unmasked occurrence is one finding, with the exact reason, span and severity", () => {
    const text = "I single-handedly built a World-Class team, then single-handedly left.";
    expect(run(rule, text)).toEqual({
      findings: [
        { ...at(text, "single-handedly"), rule: "XX-001", severity: "error", reason: 'XX-001 forbidden term "single-handedly"' },
        { ...at(text, "World-Class"), rule: "XX-001", severity: "error", reason: 'XX-001 forbidden term "World-Class"' },
        { ...at(text, "single-handedly", 1), rule: "XX-001", severity: "error", reason: 'XX-001 forbidden term "single-handedly"' },
      ],
      allowed: [],
    });
  });
  it("carries the rule's severity", () => {
    const r = run(forbid({ terms: ["Director"], severity: "advisory", case: "sensitive" }), "Director of Data.");
    expect(r.findings).toEqual([
      { start: 0, end: 8, rule: "XX-001", severity: "advisory", reason: 'XX-001 forbidden term "Director"' },
    ]);
  });
  it("quotes the matched text, whitespace collapsed to single spaces", () => {
    const text = "a  \n b";
    expect(run(forbid({ terms: ["a b"] }), text).findings).toEqual([
      { start: 0, end: 6, rule: "XX-001", severity: "error", reason: 'XX-001 forbidden term "a b"' },
    ]);
  });
  it("finds nothing in text without the term, and does not read a term as a pattern", () => {
    expect(run(forbid({ terms: ["a.c", "(x)"] }), "abc a-c (y)")).toEqual({ findings: [], allowed: [] });
  });
  it("a rule's own case wins over the default; the default applies otherwise", () => {
    expect(run(forbid({ terms: ["Director"], case: "sensitive" }), "director").findings).toEqual([]);
    expect(run(forbid({ terms: ["Director"] }), "director", "txt", { case: "sensitive" }).findings).toEqual([]);
    expect(run(forbid({ terms: ["Director"], case: "insensitive" }), "director", "txt", { case: "sensitive" }).findings).toHaveLength(1);
    expect(run(forbid({ terms: ["Director"] }), "director").findings).toHaveLength(1);
  });
  it("a line the filter leaves out does not count", () => {
    const text = "bad\nbad\nbad";
    const r = run(forbid({ terms: ["bad"] }), text, "txt", { counts: (l) => l !== 2 });
    expect(r.findings.map((f) => f.start)).toEqual([0, 8]);
  });
});

describe("T-FORBID-02: near, in both directions", () => {
  const rule = forbid({ terms: ["fluent"], near: { terms: ["Spanish"], words: 6 } });
  it("a near term after the anchor", () => {
    const text = "Fluent in Spanish.";
    expect(run(rule, text).findings).toEqual([
      { start: 0, end: 6, rule: "XX-001", severity: "error", reason: 'XX-001 "Fluent" near "Spanish" (distance 1, limit 6)' },
    ]);
  });
  it("a near term before the anchor", () => {
    const text = "Spanish (fluent).";
    expect(run(rule, text).findings).toEqual([
      { start: 9, end: 15, rule: "XX-001", severity: "error", reason: 'XX-001 "fluent" near "Spanish" (distance 0, limit 6)' },
    ]);
  });
  it("a near term in another segment does not count", () => {
    expect(run(rule, "I am fluent in Python. My Spanish is conversational.")).toEqual({ findings: [], allowed: [] });
    expect(run(rule, "Fluent! Spanish.")).toEqual({ findings: [], allowed: [] });
  });
  it("the near terms alone are not findings", () => {
    expect(run(rule, "Spanish Spanish Spanish")).toEqual({ findings: [], allowed: [] });
  });
  it("an abbreviation does not end the segment", () => {
    expect(run(rule, "Fluent, e.g. in Spanish.").findings.map((f) => f.reason)).toEqual([
      'XX-001 "Fluent" near "Spanish" (distance 2, limit 6)',
    ]);
  });
});

describe("T-FORBID-03: the nearest near occurrence is reported", () => {
  const rule = forbid({ terms: ["fluent"], near: { terms: ["Spanish", "French"], words: 6 } });
  it("the nearer of two terms, wherever it stands", () => {
    expect(run(rule, "Spanish w1 w2 fluent w3 French").findings.map((f) => f.reason)).toEqual([
      'XX-001 "fluent" near "French" (distance 1, limit 6)',
    ]);
    expect(run(rule, "French w1 fluent w2 w3 Spanish").findings.map((f) => f.reason)).toEqual([
      'XX-001 "fluent" near "French" (distance 1, limit 6)',
    ]);
  });
  it("of two occurrences of one term, the nearer", () => {
    expect(run(rule, "Spanish w1 w2 w3 fluent w4 Spanish").findings.map((f) => f.reason)).toEqual([
      'XX-001 "fluent" near "Spanish" (distance 1, limit 6)',
    ]);
  });
  it("ties: the earlier one", () => {
    expect(run(rule, "French fluent Spanish").findings.map((f) => f.reason)).toEqual([
      'XX-001 "fluent" near "French" (distance 0, limit 6)',
    ]);
    expect(run(rule, "Spanish w fluent w French").findings.map((f) => f.reason)).toEqual([
      'XX-001 "fluent" near "Spanish" (distance 1, limit 6)',
    ]);
  });
  it("ties on start: the longer one", () => {
    const r = forbid({ terms: ["fluent"], near: { terms: ["Spanish", "Spanish language"], words: 6 } });
    expect(run(r, "fluent Spanish language").findings.map((f) => f.reason)).toEqual([
      'XX-001 "fluent" near "Spanish language" (distance 0, limit 6)',
    ]);
    const r2 = forbid({ terms: ["fluent"], near: { terms: ["Spanish language", "Spanish"], words: 6 } });
    expect(run(r2, "fluent Spanish language").findings.map((f) => f.reason)).toEqual([
      'XX-001 "fluent" near "Spanish language" (distance 0, limit 6)',
    ]);
  });
  it("a near term that overlaps the anchor is at distance 0", () => {
    const r = forbid({ terms: ["native"], near: { terms: ["native speaker"], words: 2 } });
    expect(run(r, "A native speaker.").findings.map((f) => f.reason)).toEqual([
      'XX-001 "native" near "native speaker" (distance 0, limit 2)',
    ]);
  });
});

describe("T-FORBID-04: one finding per anchor occurrence", () => {
  const rule = forbid({ terms: ["fluent", "bilingual"], near: { terms: ["Spanish"], words: 6 } });
  it("each anchor is judged on its own", () => {
    const text = "Fluent and bilingual in Spanish, fluent.";
    expect(run(rule, text)).toEqual({
      findings: [
        { ...at(text, "Fluent"), rule: "XX-001", severity: "error", reason: 'XX-001 "Fluent" near "Spanish" (distance 3, limit 6)' },
        { ...at(text, "bilingual"), rule: "XX-001", severity: "error", reason: 'XX-001 "bilingual" near "Spanish" (distance 1, limit 6)' },
        { ...at(text, "fluent"), rule: "XX-001", severity: "error", reason: 'XX-001 "fluent" near "Spanish" (distance 0, limit 6)' },
      ],
      allowed: [],
    });
  });
  it("two anchors beside one near term are two findings, and one anchor beside two near terms is one", () => {
    expect(run(rule, "fluent Spanish fluent").findings).toHaveLength(2);
    expect(run(rule, "Spanish fluent Spanish").findings).toHaveLength(1);
  });
});

describe("T-OUT-04: overlapping matches of one rule are one finding", () => {
  it("the longer match is reported", () => {
    const text = "Larkspur Analytics hired me.";
    const r = run(forbid({ terms: ["Larkspur", "Larkspur Analytics"] }), text);
    expect(r.findings).toEqual([
      { ...at(text, "Larkspur Analytics"), rule: "XX-001", severity: "error", reason: 'XX-001 forbidden term "Larkspur Analytics"' },
    ]);
    const r2 = run(forbid({ terms: ["Larkspur Analytics", "Larkspur"] }), text);
    expect(r2).toEqual(r);
  });
  it("the longest is kept first, then the next longest that overlaps nothing kept", () => {
    // "a b c d": "b c d" is the longest; "a b" overlaps it and goes; "a" stays out of it.
    const text = "a b c d e";
    const r = run(forbid({ terms: ["a b", "b c d", "c d e", "a"] }), text);
    expect(r.findings.map((f) => text.slice(f.start, f.end))).toEqual(["a", "b c d"]);
    const r2 = run(forbid({ terms: ["a b", "b c", "c d", "d e"] }), text);
    expect(r2.findings.map((f) => text.slice(f.start, f.end))).toEqual(["a b", "c d"]);
  });
  it("of two equally long, the earlier", () => {
    const text = "a b c";
    const r = run(forbid({ terms: ["b c", "a b"] }), text);
    expect(r.findings.map((f) => text.slice(f.start, f.end))).toEqual(["a b"]);
  });
  it("the same term listed twice, or in two cases, is one finding", () => {
    expect(run(forbid({ terms: ["bad", "bad", "BAD"] }), "so bad").findings).toHaveLength(1);
  });
  it("matches that only touch are two findings", () => {
    const text = "ab cd";
    expect(run(forbid({ terms: ["ab", "cd"] }), text).findings).toHaveLength(2);
    expect(run(forbid({ terms: ["ab ", "cd"] }), text).findings).toHaveLength(2);
  });
  it("two different rules matching the same text are two findings", () => {
    const a = run(forbid({ id: "XX-001", terms: ["bad"] }), "bad").findings;
    const b = run(forbid({ id: "XX-009", terms: ["bad"] }), "bad").findings;
    expect(a.length + b.length).toBe(2);
  });
});
