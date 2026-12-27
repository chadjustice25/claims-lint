import { describe, expect, it } from "vitest";
import { allowEntry, ceiling, forbid, requireWith, run } from "./rules.js";

// Both sides of every limit of DESIGN.md 4.8 to 4.10, and text that only looks like a match.

const filler = (n: number): string => Array.from({ length: n }, (_, i) => `w${i + 1}`).join(" ");

describe("limits: forbid near, distance N and N+1", () => {
  for (const words of [1, 2, 6, 50]) {
    it(`words: ${words}`, () => {
      const rule = forbid({ terms: ["fluent"], near: { terms: ["Spanish"], words } });
      for (const dir of ["after", "before"] as const) {
        const mk = (n: number): string =>
          dir === "after" ? `Fluent ${filler(n)} Spanish.` : `Spanish ${filler(n)} fluent.`;
        const at = run(rule, mk(words));
        expect(at.findings.map((f) => f.reason)).toEqual([
          dir === "after"
            ? `XX-001 "Fluent" near "Spanish" (distance ${words}, limit ${words})`
            : `XX-001 "fluent" near "Spanish" (distance ${words}, limit ${words})`,
        ]);
        expect(run(rule, mk(words + 1))).toEqual({ findings: [], allowed: [] });
        expect(run(rule, mk(words - 1)).findings).toHaveLength(1);
      }
    });
  }
});

describe("limits: ceiling near words, N and N+1", () => {
  for (const words of [0, 1, 3, 8]) {
    it(`near.words: ${words}`, () => {
      const rule = ceiling({ nouns: ["engineers"], max: 5, near: { terms: ["mentored"], words } });
      const before = (n: number): string => `Mentored ${filler(n)} 6 engineers.`;
      const after = (n: number): string => `6 engineers ${filler(n)} mentored.`;
      for (const mk of [before]) {
        expect(run(rule, mk(words)).findings).toHaveLength(1);
        expect(run(rule, mk(words + 1)).findings).toEqual([]);
      }
      // A near term after the noun is measured from the number: the noun is a word between them.
      if (words >= 1) {
        expect(run(rule, after(words - 1)).findings).toHaveLength(1);
        expect(run(rule, after(words)).findings).toEqual([]);
      } else {
        expect(run(rule, after(0)).findings).toEqual([]);
      }
    });
  }
});

describe("limits: ceiling gap_words, N and N+1", () => {
  for (const gap of [0, 1, 2, 5]) {
    it(`gap_words: ${gap}`, () => {
      const rule = ceiling({ nouns: ["engineers"], max: 5, gap });
      expect(run(rule, `6 ${filler(gap)} engineers`.replace("  ", " ")).findings).toHaveLength(1);
      expect(run(rule, `6 ${filler(gap + 1)} engineers`).findings).toEqual([]);
    });
  }
});

describe("limits: max, and one step either side", () => {
  const cases: [number, string, string][] = [
    // [max, below, above]
    [5, "4", "6"],
    [0, "", "1"],
    [5.5, "5.4", "5.6"],
    [0.000001, "0.000000", "0.000002"],
    [99.9, "99.8", "100"],
    [12, "11.999999", "12.000001"],
  ];
  for (const [max, below, above] of cases) {
    it(`max ${max}`, () => {
      const r = ceiling({ id: "XX-003", nouns: ["percent"], max, gap: 0, bare: "advisory" });
      const word = String(max);
      const shown = max === 0.000001 ? "0.000001" : word;
      if (below !== "") expect(run(r, `${below} percent`).findings, `${below}`).toEqual([]);
      expect(run(r, `${shown} percent`).findings.map((f) => [f.severity, f.reason])).toEqual([
        ["advisory", `XX-003 upper bound ${shown} stated without a range in "${shown} percent"`],
      ]);
      expect(run(r, `${above} percent`).findings.map((f) => [f.severity, f.reason])).toEqual([
        ["error", `XX-003 ${above} exceeds ceiling ${shown} in "${above} percent"`],
      ]);
      // The same figure as a range's upper end is no bare upper bound.
      expect(run(r, `0 to ${shown} percent`).findings).toEqual([]);
      // At the ceiling an open-ended number is already over it; a step below is not.
      expect(run(r, `${shown}+ percent`).findings.map((f) => f.reason)).toEqual([
        `XX-003 ${shown}+ exceeds ceiling ${shown} in "${shown}+ percent"`,
      ]);
    });
  }
  it("max 0: any positive figure is over, zero is the bare upper bound", () => {
    const r = ceiling({ id: "XX-003", nouns: ["percent"], max: 0, gap: 0, bare: "advisory" });
    expect(run(r, "0 percent").findings.map((f) => f.reason)).toEqual(['XX-003 upper bound 0 stated without a range in "0 percent"']);
    expect(run(r, "0.0 percent").findings).toHaveLength(1);
    expect(run(r, "0.01 percent").findings.map((f) => f.reason)).toEqual(['XX-003 0.01 exceeds ceiling 0 in "0.01 percent"']);
    expect(run(r, "zero percent").findings).toHaveLength(1);
  });
  it("over steps by the last written place, so 'over max-step' is exactly at the ceiling", () => {
    const r = ceiling({ id: "XX-003", nouns: ["percent"], max: 5.5, gap: 0 });
    expect(run(r, "over 5.4 percent").findings.map((f) => f.reason)).toEqual([
      'XX-003 5.5+ exceeds ceiling 5.5 in "over 5.4 percent"',
    ]);
    expect(run(r, "over 5.3 percent").findings).toEqual([]);
    expect(run(r, "more than 5 percent").findings.map((f) => f.reason)).toEqual([
      'XX-003 6+ exceeds ceiling 5.5 in "more than 5 percent"',
    ]);
  });
});

describe("limits: quoted text, 60 and 61 characters", () => {
  const word = (n: number): string => "x".repeat(n);
  it("forbid: the matched text", () => {
    const r = forbid({ terms: [word(60), word(61)] });
    expect(run(r, word(60)).findings.map((f) => f.reason)).toEqual([`XX-001 forbidden term "${word(60)}"`]);
    expect(run(r, word(61)).findings.map((f) => f.reason)).toEqual([`XX-001 forbidden term "${word(57)}..."`]);
  });
  it("forbid with near: the anchor and the near text are each cut", () => {
    const r = forbid({ terms: [word(61)], near: { terms: ["y".repeat(60), "y".repeat(61)], words: 1 } });
    expect(run(r, `${word(61)} ${"y".repeat(60)}`).findings.map((f) => f.reason)).toEqual([
      `XX-001 "${word(57)}..." near "${"y".repeat(60)}" (distance 0, limit 1)`,
    ]);
    expect(run(r, `${word(61)} ${"y".repeat(61)}`).findings.map((f) => f.reason)).toEqual([
      `XX-001 "${word(57)}..." near "${"y".repeat(57)}..." (distance 0, limit 1)`,
    ]);
  });
  it("whitespace is collapsed before the length is taken", () => {
    const term = `${"a".repeat(30)} ${"b".repeat(29)}`; // 60 characters
    const r = forbid({ terms: [term] });
    expect(run(r, `${"a".repeat(30)}   \n  ${"b".repeat(29)}`).findings.map((f) => f.reason)).toEqual([
      `XX-001 forbidden term "${term}"`,
    ]);
    const term61 = `${"a".repeat(30)} ${"b".repeat(30)}`;
    expect(run(forbid({ terms: [term61] }), `${"a".repeat(30)} \n ${"b".repeat(30)}`).findings.map((f) => f.reason)).toEqual([
      `XX-001 forbidden term "${term61.slice(0, 57)}..."`,
    ]);
  });
  it("require_with: the when text", () => {
    const r = requireWith({ when: [word(60), word(61)], with: [["z"]], window: "line" });
    expect(run(r, word(60)).findings.map((f) => f.reason)).toEqual([`XX-002 "${word(60)}" without "z" in the same line`]);
    expect(run(r, word(61)).findings.map((f) => f.reason)).toEqual([`XX-002 "${word(57)}..." without "z" in the same line`]);
  });
  it("counts characters, not UTF-16 units", () => {
    const e = "\u{1F600}";
    const r = forbid({ terms: [e.repeat(60), e.repeat(61)] });
    expect(run(r, e.repeat(60)).findings.map((f) => f.reason)).toEqual([`XX-001 forbidden term "${e.repeat(60)}"`]);
    expect(run(r, e.repeat(61)).findings.map((f) => f.reason)).toEqual([`XX-001 forbidden term "${e.repeat(57)}..."`]);
  });
});

describe("limits: require_with windows", () => {
  it("a with term on the next line is outside a line window and inside a segment window", () => {
    const text = "Larkspur Analytics, a long enough line to not be a heading,\nQuillon Talent placed me, as a contractor.";
    const line = requireWith({ when: ["Larkspur"], with: [["Quillon Talent"]], window: "line" });
    const seg = requireWith({ when: ["Larkspur"], with: [["Quillon Talent"]], window: "segment" });
    expect(run(line, text).findings).toHaveLength(1);
    expect(run(seg, text).findings).toEqual([]);
  });
  it("a with term that ends one character past the window is outside it", () => {
    const seg = requireWith({ when: ["UL"], with: [["pending."]], window: "segment" });
    // `pending.` includes the full stop that ends the segment: it lies in the segment, the segment is trimmed of nothing.
    expect(run(seg, "UL certification pending.").findings).toHaveLength(0);
    const two = requireWith({ when: ["UL"], with: [["pending. X"]], window: "segment" });
    expect(run(two, "UL certification pending. X").findings).toHaveLength(1);
  });
});

describe("text that only looks like a match finds nothing", () => {
  it("terms do not match inside longer words", () => {
    const r = forbid({ terms: ["fluent", "native", "UL"], case: "insensitive" });
    for (const t of ["fluently", "nativeness", "alternative", "ultra full", "Ulm", "influent", "nonnative"]) {
      expect(run(r, t).findings, t).toEqual([]);
    }
    expect(run(forbid({ terms: ["Director"], case: "sensitive" }), "directors; Directors; director").findings).toEqual([]);
    expect(run(forbid({ terms: ["Director"], case: "sensitive" }), "Director-level").findings).toHaveLength(1);
  });
  it("a when term inside a word does not open a window; a with term inside a word does not satisfy it", () => {
    const r = requireWith({ when: ["UL"], with: [["pending"]], window: "segment" });
    expect(run(r, "Ultra full pending.")).toEqual({ findings: [], allowed: [] });
    expect(run(r, "UL certified, nonpending.").findings).toHaveLength(1);
    expect(run(r, "UL certified, pendingly.").findings).toHaveLength(1);
  });
  it("numbers that touch letters are no numbers, and 'overt' is no 'over'", () => {
    const r = ceiling({ nouns: ["engineers"], max: 5, gap: 2 });
    for (const t of ["w6 engineers", "6th engineers", "2M engineers", "3.2.1 engineers", "sixth engineers", "often engineers", "someone engineers", "½ engineers", "2½ engineers"]) {
      expect(run(r, t).findings, t).toEqual([]);
    }
    expect(run(r, "overt 6 engineers").findings.map((f) => f.reason)).toEqual(['XX-003 6 exceeds ceiling 5 in "6 engineers"']);
    expect(run(r, "6 reengineers").findings).toEqual([]);
  });
  it("an allow term that only looks like the permitted phrase masks nothing", () => {
    const r = forbid({ terms: ["native"], allow: [allowEntry("XX-001-A1", ["native English speaker"])] });
    expect(run(r, "native English speakers").findings).toHaveLength(1);
    expect(run(r, "native English").findings).toHaveLength(1);
    expect(run(r, "native English speaker").findings).toHaveLength(0);
    expect(run(r, "native  English \n speaker").findings).toHaveLength(0);
    expect(run(r, "nativeEnglish speaker").findings).toHaveLength(0);
  });
});
