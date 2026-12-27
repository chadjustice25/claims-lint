import { describe, expect, it } from "vitest";
import { checkFile } from "../../../src/commands/check-file.js";
import type { CheckConfig } from "../../../src/commands/check-file.js";
import type { Defaults, Format, Rule } from "../../../src/rules/schema.js";
import { forbid, requireWith } from "../engine/rules.js";

// The per-file checker, called directly: that the settings of the rules file and
// of the command line reach the text and engine functions, and that what they
// give back is counted and placed. The functions themselves have tests of their own.

const DEFAULTS: Defaults = {
  case: "insensitive",
  near_words: 8,
  require_window: "paragraph",
  newline_is_boundary: false,
  abbreviations: [],
};

function check(rules: Rule[], source: string, format: Format = "txt", over: Partial<CheckConfig> = {}) {
  const cfg = { rules, defaults: DEFAULTS, scope: "auto", requireMarkers: false, splitLines: false, ...over } as const;
  return checkFile({ path: `f.${format}`, format, source }, cfg);
}

const MARKED = (...parts: string[]): string =>
  parts.map((p) => `<!-- claims-lint: begin -->\n${p}\n<!-- claims-lint: end -->\n`).join("outside\n");

describe("checkFile: settings reach the engine", () => {
  const larkspur = (lines?: { only: ["dated"] } | { skip: ["dated"] }): Rule =>
    requireWith({ when: ["Larkspur"], with: [["Quillon"]], window: "line", ...(lines && { lines }) });
  const text = "Larkspur, 2019 - 2023, on the platform team there.\nLarkspur was a good place to work in those years.\n";
  it("a rule's line filter decides which lines are judged", () => {
    const at = (r: Rule) => check([r], text).findings.map((f) => f.line);
    expect(at(larkspur())).toEqual([1, 2]);
    expect(at(larkspur({ only: ["dated"] }))).toEqual([1]);
    expect(at(larkspur({ skip: ["dated"] }))).toEqual([2]);
  });
  it("a filter's line count is the sum over the regions", () => {
    const r = check([larkspur({ only: ["dated"] })], MARKED("Acme, 2019 - 2020.", "Acme, 2020 - 2021.\nAcme, 2021 - 2022."), "md");
    expect(r.filters).toEqual([{ rule: "XX-002", text: "only dated", lines: 3 }]);
    expect(r.scope?.ranges).toEqual([{ first_line: 2, last_line: 2 }, { first_line: 6, last_line: 7 }]);
    expect([r.segments, r.words]).toEqual([3, 9]);
  });
  const near = forbid({ terms: ["fluent"], near: { terms: ["Spanish"], words: 6 } });
  it("a line break ends a segment with newline_is_boundary or --split-lines", () => {
    const t = "I have long been fluent in reading and\nSpanish is the language that I speak at home.";
    expect(check([near], t).findings).toHaveLength(1);
    expect(check([near], t, "txt", { splitLines: true }).findings).toEqual([]);
    expect(check([near], t, "txt", { defaults: { ...DEFAULTS, newline_is_boundary: true } }).findings).toEqual([]);
  });
  it("defaults.abbreviations and defaults.case are used", () => {
    const t = "Fluent, esp. Spanish.";
    expect(check([near], t).findings).toEqual([]);
    expect(check([near], t, "txt", { defaults: { ...DEFAULTS, abbreviations: ["esp."] } }).findings).toHaveLength(1);
    expect(check([forbid({ terms: ["fluent"] })], t, "txt", { defaults: { ...DEFAULTS, case: "sensitive" } }).findings).toEqual([]);
  });
});

describe("checkFile: places and order", () => {
  it("a finding over a line break starts on one line and ends on the next", () => {
    const [f] = check([forbid({ terms: ["best in class"] })], "We are best in\nclass at this.").findings;
    expect(f).toMatchObject({ line: 1, col: 8, end_line: 2, end_col: 6 });
  });
  it("two rules at one place are ordered by rule id, not by their order in the file", () => {
    const rules = [forbid({ id: "ZZ-001", terms: ["expert"] }), forbid({ id: "AA-001", terms: ["expert"] })];
    expect(check(rules, "An expert.").findings.map((f) => f.rule)).toEqual(["AA-001", "ZZ-001"]);
  });
});

describe("checkFile: front matter", () => {
  const FM = "---\ntitle: x\n---\n";
  it("is named when the whole file is checked, and not beside marked regions", () => {
    expect(check([], `${FM}text\n`, "md").scope?.front_matter).toEqual({ first_line: 1, last_line: 3 });
    expect(check([], FM + MARKED("text"), "md").scope).toEqual({
      mode: "markers",
      ranges: [{ first_line: 5, last_line: 5 }],
      front_matter: null,
    });
  });
  it("a file of front matter alone is an ERROR that names its lines", () => {
    expect(check([], FM, "md").errors).toEqual(['"f.md": checked region is empty (lines 1-3)']);
  });
});
