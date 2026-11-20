import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadRulesFile } from "../../../src/rules/load.js";
import { validateRules } from "../../../src/rules/validate.js";
import type { ValidateResult } from "../../../src/rules/validate.js";

// Work order 010: an unknown key inside a lines selector mapping is V02 in the rule.

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "claims-lint-validate-selectors-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function run(yaml: string): ValidateResult {
  const path = join(dir, "rules.yaml");
  writeFileSync(path, yaml);
  const loaded = loadRulesFile(path);
  if (!loaded.ok) throw new Error(`loader failed: ${JSON.stringify(loaded.errors)}`);
  return validateRules(loaded);
}

function errs(yaml: string): [string, number, string][] {
  const r = run(yaml);
  if (r.ok) return [];
  return r.errors.map((e) => [e.code, e.line, e.message]);
}

const HEAD = `schema: claims-lint/v1
rules:
  - id: JD-001
    type: forbid
    severity: error
    status: candidate
    message: "m"
    source:
      kind: external
      ref: "r"
    terms: ["a"]
`;
const TAIL = `    fixtures:
      must_fail:
        - text: "a"
          reason: 'JD-001 x'
      must_pass:
        - text: "b"
`;

// `lines:` is line 12, `only:` line 13, the first selector line 14.
function withSelectors(...lines: string[]): string {
  return `${HEAD}    lines:\n      only:\n${lines.map((l) => `        ${l}`).join("\n")}\n${TAIL}`;
}

describe("lines selector mappings", () => {
  it("reports an extra key beside section as V02 only", () => {
    expect(errs(withSelectors("- section: a", "  x: 1"))).toEqual([
      ["V02", 15, 'unknown key "x" in JD-001'],
    ]);
  });

  it("reports V02 and V19 for an extra key and a blank heading", () => {
    expect(errs(withSelectors('- { section: "", x: 1 }'))).toEqual([
      ["V02", 14, 'unknown key "x" in JD-001'],
      ["V19", 14, "JD-001: invalid lines filter: section needs a non-empty heading"],
    ]);
  });

  it("reports a mapping without section as one V19", () => {
    expect(errs(withSelectors('- { heading: "x" }'))).toEqual([
      ["V19", 14, 'JD-001: invalid lines filter: unknown selector "heading"'],
    ]);
  });

  it("reports an empty mapping as one V19", () => {
    expect(errs(withSelectors("- {}"))).toEqual([
      ["V19", 14, 'JD-001: invalid lines filter: unknown selector "{}"'],
    ]);
  });

  it("accepts a valid section selector", () => {
    const r = run(withSelectors('- { section: "References" }'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const rule = r.rules.rules[0];
    if (rule?.type !== "forbid") throw new Error("expected a forbid rule");
    expect(rule.lines).toEqual({ only: [{ section: "References" }] });
  });

  it("reports an extra key before and after section, under skip", () => {
    const yaml = withSelectors("- dated", '- { x: 1, section: "a", y: 2 }').replace(
      "      only:",
      "      skip:",
    );
    expect(errs(yaml)).toEqual([
      ["V02", 15, 'unknown key "x" in JD-001'],
      ["V02", 15, 'unknown key "y" in JD-001'],
    ]);
  });

  it("names every key of a mapping without section", () => {
    expect(errs(withSelectors("- { x: a, y: b }"))).toEqual([
      ["V19", 14, 'JD-001: invalid lines filter: unknown selector "x, y"'],
    ]);
  });

  it("rejects a numeric heading", () => {
    expect(errs(withSelectors("- { section: 5 }"))).toEqual([
      ["V19", 14, "JD-001: invalid lines filter: section needs a non-empty heading"],
    ]);
  });

  it("reports an empty heading at the heading's own line", () => {
    expect(errs(withSelectors("- x: 1", "  section:", "    [a]"))).toEqual([
      ["V02", 14, 'unknown key "x" in JD-001'],
      ["V19", 16, "JD-001: invalid lines filter: section needs a non-empty heading"],
    ]);
  });
});
