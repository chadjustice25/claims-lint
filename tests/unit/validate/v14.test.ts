import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadRulesFile } from "../../../src/rules/load.js";
import { validateRules } from "../../../src/rules/validate.js";
import type { ValidateResult } from "../../../src/rules/validate.js";

// DESIGN.md 1.7, V14: `max` is written so that the number read back is exactly the number in the file (B-F7).

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "claims-lint-v14-"));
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

const rule = (id: string, max: string): string => `  - id: ${id}
    type: ceiling
    severity: error
    status: candidate
    message: "m"
    source: { kind: external, ref: "r" }
    nouns: ["n"]
    max: ${max}
    fixtures:
      must_fail: [{ text: "a", reason: "${id} x" }]
      must_pass: [{ text: "b" }]
`;
const file = (...rules: string[]): string => `schema: claims-lint/v1\nrules:\n${rules.join("")}`;
const errors = (yaml: string): string[] => {
  const r = run(yaml);
  return r.ok ? [] : r.errors.map((e) => `${e.code} ${e.line} ${e.message}`);
};

describe("T-VAL V14 (B-F7): a max that is rounded when it is read", () => {
  it("refuses a whole number above 9007199254740991 that cannot be read exactly", () => {
    expect(errors(file(rule("AB-001", "9007199254740995")))).toEqual(["V14 10 AB-001: max out of range"]);
    expect(errors(file(rule("AB-001", "9007199254740993")))).toEqual(["V14 10 AB-001: max out of range"]);
  });
  it("refuses a decimal whose digits are lost, the review's example", () => {
    expect(errors(file(rule("AB-001", "10000000000.000001")))).toEqual(["V14 10 AB-001: max out of range"]);
  });
  it("accepts a number that is read exactly, whole or with up to 6 places", () => {
    for (const ok of ["5", "0", "0.5", "0.30", "99.9", "5.0", "1.123456", "9007199254740991", "9007199254740992", "12", "1e3", "0x10", "+5"]) {
      expect(errors(file(rule("AB-001", ok))), ok).toEqual([]);
    }
  });
  it("accepts a large number that is exact, and names the line of the rule that is not", () => {
    expect(errors(file(rule("AB-001", "5"), rule("AB-002", "9007199254740995"), rule("AB-003", "6")))).toEqual([
      "V14 21 AB-002: max out of range",
    ]);
  });
  it("still refuses a negative number, more than 6 places and a string", () => {
    expect(errors(file(rule("AB-001", "-1")))).toEqual(["V14 10 AB-001: max out of range"]);
    expect(errors(file(rule("AB-001", "1.1234567")))).toEqual(["V14 10 AB-001: max out of range"]);
    expect(errors(file(rule("AB-001", '"5"')))).toEqual(["V14 10 AB-001: max out of range"]);
  });
  it("reads the number behind an alias, whatever the anchor is called", () => {
    // The anchor is named like another number: its name is not the text of the number.
    const yaml = (max: string): string => file(rule("AB-001", `&7 ${max}`), rule("AB-002", "*7"));
    expect(errors(yaml("5"))).toEqual([]);
    expect(errors(yaml("9007199254740995"))).toEqual(["V14 10 AB-001: max out of range", "V14 21 AB-002: max out of range"]);
  });
  it("judges a number with a huge exponent without failing", () => {
    for (const bad of ["1e400", "1e-400", "1e-99999999999", "1e99999999999"]) {
      expect(errors(file(rule("AB-001", bad))), bad).toEqual(["V14 10 AB-001: max out of range"]);
    }
    for (const ok of ["0e-99999999999", "0e5", "0.0"]) expect(errors(file(rule("AB-001", ok))), ok).toEqual([]);
  });
  it("needs no second look at the file", () => {
    const path = join(dir, "rules.yaml");
    writeFileSync(path, file(rule("AB-001", "9007199254740995")));
    const loaded = loadRulesFile(path);
    rmSync(path);
    if (!loaded.ok) throw new Error("loader failed");
    const r = validateRules(loaded);
    expect(r.ok ? [] : r.errors.map((e) => e.message)).toEqual(["AB-001: max out of range"]);
  });
  it("a value with no change in the number is read from the text, not compared as a number", () => {
    // 9007199254740996 is a double, and is the number in the file; 9007199254740997 is not.
    expect(errors(file(rule("AB-001", "9007199254740996")))).toEqual([]);
    expect(errors(file(rule("AB-001", "9007199254740997")))).toEqual(["V14 10 AB-001: max out of range"]);
  });
});
