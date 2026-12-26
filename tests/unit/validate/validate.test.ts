import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadRulesFile } from "../../../src/rules/load.js";
import {
  ALLOWED_KEYS,
  BARE_UPPER_BOUNDS,
  CASE_MODES,
  EXPECTS,
  FORMATS,
  LIMIT_PATTERN,
  RULE_ID_PATTERN,
  SCHEMA_ID,
  SELECTOR_WORDS,
  SEVERITIES,
  STATUSES,
  WINDOWS,
} from "../../../src/rules/schema.js";
import { formatError, validateRules } from "../../../src/rules/validate.js";
import type { ValidateResult } from "../../../src/rules/validate.js";
import { JANE_DOE, WRENFIELD } from "./examples.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "claims-lint-validate-"));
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

// [code, line, message] for each error.
function errs(yaml: string): [string, number, string][] {
  const r = run(yaml);
  if (r.ok) throw new Error("expected validation errors");
  return r.errors.map((e) => [e.code, e.line, e.message]);
}

// A small valid file; every failing case below changes it. Line numbers in
// the expectations refer to this layout.
const BASE = `schema: claims-lint/v1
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
    fixtures:
      must_fail:
        - text: "a"
          reason: 'JD-001 x'
      must_pass:
        - text: "b"
`;

function mutate(...pairs: [string, string][]): string {
  let s = BASE;
  for (const [from, to] of pairs) {
    if (!s.includes(from)) throw new Error(`BASE lacks ${JSON.stringify(from)}`);
    s = s.replace(from, to);
  }
  return s;
}

const HASHES = `{ Status: "sha256:a", Permitted: "sha256:b", Forbidden: "sha256:c" }`;
const APPROVED = `{ by: "J", date: "2026-10-25" }`;
const EXTERNAL = `      kind: external\n      ref: "r"\n`;

describe("valid files", () => {
  it("accepts the Jane Doe file of DESIGN.md 1.8", () => {
    const r = run(JANE_DOE);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.counts).toEqual({ approved: 5, candidate: 0, retired: 0 });
      expect(r.rules.rules.map((x) => x.id)).toEqual([
        "JD-001", "JD-002", "JD-003", "JD-004", "JD-007",
      ]);
    }
  });

  it("accepts the Wrenfield file of DESIGN.md 1.9", () => {
    const r = run(WRENFIELD);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.counts).toEqual({ approved: 5, candidate: 0, retired: 0 });
  });

  it("applies defaults after validation", () => {
    const r = run(JANE_DOE);
    if (!r.ok) throw new Error("expected ok");
    expect(r.rules.defaults.abbreviations).toEqual([]);
    const jd001 = r.rules.rules[0]!;
    expect(r.rules.rules.map((x) => [x.id, x.line])).toEqual([
      ["JD-001", 14],
      ["JD-002", 42],
      ["JD-003", 69],
      ["JD-004", 116],
      ["JD-007", 158],
    ]);
    expect(jd001.fixtures.must_fail[0]).toMatchObject({ count: 1, format: "txt", severity: "error" });
    const jd003 = r.rules.rules[2]!;
    if (jd003.type !== "ceiling") throw new Error("expected ceiling");
    expect(jd003.gap_words).toBe(2);
    expect(jd003.near).toEqual({ terms: ["mentored", "mentoring", "mentor"], words: 3 });
    const jd002 = r.rules.rules[1]!;
    if (jd002.type !== "require_with") throw new Error("expected require_with");
    expect(jd002.window).toBe("line");
    // JD-007 is advisory: its fixture severity defaults to the rule's.
    expect(r.rules.rules[4]!.fixtures.must_fail[0]!.severity).toBe("advisory");
  });

  it("records the line of every Wrenfield rule", () => {
    const r = run(WRENFIELD);
    if (!r.ok) throw new Error("expected ok");
    expect(r.rules.rules.map((x) => [x.id, x.line])).toEqual([
      ["WL-001", 14],
      ["WL-002", 36],
      ["WL-003", 72],
      ["WL-004", 101],
      ["WL-005", 125],
    ]);
  });

  it("records the line of a candidate rule", () => {
    const r = run(BASE);
    if (!r.ok) throw new Error("expected ok");
    expect(r.rules.rules.map((x) => [x.id, x.line])).toEqual([["JD-001", 3]]);
  });

  it("defaults a missing window, near words, bare_upper_bound and ledger", () => {
    const yaml = `schema: claims-lint/v1
defaults: { near_words: 5, require_window: segment }
rules:
  - id: AB-001
    type: require_with
    severity: error
    status: retired
    message: "m"
    source: { kind: external, ref: "r" }
    when: ["a"]
    with: [["b"]]
    fixtures:
      must_fail: [{ text: "a", reason: "AB-001 x" }]
      must_pass: [{ text: "b" }]
  - id: AB-002
    type: ceiling
    severity: error
    status: retired
    message: "m"
    source: { kind: external, ref: "r" }
    nouns: ["n"]
    max: 0.5
    near: { terms: ["x"] }
    fixtures:
      must_fail: [{ text: "a", reason: "AB-002 x", severity: advisory, count: 2, format: md }]
      must_pass: [{ text: "b" }]
`;
    const r = run(yaml);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.counts).toEqual({ approved: 0, candidate: 0, retired: 2 });
    expect(r.rules.rules.map((x) => [x.id, x.line])).toEqual([
      ["AB-001", 4],
      ["AB-002", 15],
    ]);
    expect(r.rules.ledger).toEqual({ key_column: "Claim", hash_columns: ["Status", "Permitted", "Forbidden"] });
    const [a, b] = r.rules.rules;
    if (a?.type !== "require_with" || b?.type !== "ceiling") throw new Error("types");
    expect(a.window).toBe("segment");
    expect(b.near).toEqual({ terms: ["x"], words: 5 });
    expect(b.bare_upper_bound).toBe("ignore");
    expect(b.fixtures.must_fail[0]).toMatchObject({ severity: "advisory", count: 2, format: "md" });
  });
});

describe("one failing case per V-code", () => {
  it("V01 unsupported schema", () => {
    expect(errs(mutate(["claims-lint/v1", "claims-lint/v2"]))).toEqual([
      ["V01", 1, 'unsupported schema "claims-lint/v2"; expected "claims-lint/v1"'],
    ]);
  });

  it("V01 schema missing", () => {
    expect(errs(mutate(["schema: claims-lint/v1\n", ""]))).toEqual([
      ["V01", 1, 'unsupported schema ""; expected "claims-lint/v1"'],
    ]);
  });

  it("V02 unknown key", () => {
    expect(errs(mutate(['    terms: ["a"]\n', '    terms: ["a"]\n    trems: ["x"]\n']))).toEqual([
      ["V02", 12, 'unknown key "trems" in JD-001'],
    ]);
  });

  it("V02 unknown top-level key", () => {
    expect(errs(BASE + "ledger_rwo: x\n")).toEqual([
      ["V02", 18, 'unknown key "ledger_rwo" in top level'],
    ]);
  });

  it("V03 invalid severity", () => {
    expect(errs(mutate(["severity: error", "severity: loud"]))).toEqual([
      ["V03", 5, 'JD-001: invalid severity "loud"'],
    ]);
  });

  it("V03 invalid status and case", () => {
    expect(
      errs(mutate(["status: candidate", "status: done\n    case: loose"])),
    ).toEqual([
      ["V03", 6, 'JD-001: invalid status "done"'],
      ["V03", 7, 'JD-001: invalid case "loose"'],
    ]);
  });

  it("V03 invalid type", () => {
    expect(errs(mutate(["type: forbid", "type: nope"]))).toEqual([
      ["V03", 4, 'JD-001: invalid type "nope"'],
    ]);
  });

  it("V04 duplicate id", () => {
    const second = BASE.split("\n").slice(2).join("\n");
    expect(errs(BASE + second)).toEqual([
      ["V04", 18, 'duplicate rule id "JD-001"'],
    ]);
  });

  it("V04 malformed id", () => {
    expect(errs(mutate(["id: JD-001", "id: jd-1"]))).toEqual([
      ["V04", 3, 'malformed rule id "jd-1"'],
    ]);
  });

  it("V05 terms empty", () => {
    expect(errs(mutate(['terms: ["a"]', "terms: []"]))).toEqual([
      ["V05", 11, 'JD-001: "terms" must be a non-empty list of terms'],
    ]);
  });

  it("V05 terms missing is reported at the rule", () => {
    expect(errs(mutate(['    terms: ["a"]\n', ""]))).toEqual([
      ["V05", 3, 'JD-001: "terms" must be a non-empty list of terms'],
    ]);
  });

  it("V05 when, with and nouns", () => {
    const rw = `schema: claims-lint/v1
rules:
  - id: AB-001
    type: require_with
    severity: error
    status: candidate
    message: "m"
    source: { kind: external, ref: "r" }
    when: []
    with: [["b"], []]
    fixtures:
      must_fail: [{ text: "a", reason: "AB-001 x" }]
      must_pass: [{ text: "b" }]
  - id: AB-002
    type: ceiling
    severity: error
    status: candidate
    message: "m"
    source: { kind: external, ref: "r" }
    max: 1
    fixtures:
      must_fail: [{ text: "a", reason: "AB-002 x" }]
      must_pass: [{ text: "b" }]
`;
    expect(errs(rw)).toEqual([
      ["V05", 9, 'AB-001: "when" must be a non-empty list of terms'],
      ["V05", 10, 'AB-001: "with" must be a non-empty list of terms'],
      ["V05", 14, 'AB-002: "nouns" must be a non-empty list of terms'],
    ]);
  });

  it("V06 blank term", () => {
    expect(errs(mutate(['terms: ["a"]', 'terms: ["a", "  "]']))).toEqual([
      ["V06", 11, 'JD-001: pattern "  " can match empty text'],
    ]);
  });

  it("V08 no must_pass", () => {
    expect(errs(mutate(['      must_pass:\n        - text: "b"\n', "      must_pass: []\n"]))).toEqual([
      ["V08", 16, "JD-001: needs at least one must_fail and one must_pass fixture"],
    ]);
  });

  it("V08 must_fail key absent", () => {
    const from = "      must_fail:\n        - text: \"a\"\n          reason: 'JD-001 x'\n";
    expect(errs(mutate([from, ""]))).toEqual([
      ["V08", 13, "JD-001: needs at least one must_fail and one must_pass fixture"],
    ]);
  });

  it("V08 must_pass key absent", () => {
    const from = "      must_pass:\n        - text: \"b\"\n";
    expect(errs(mutate([from, ""]))).toEqual([
      ["V08", 13, "JD-001: needs at least one must_fail and one must_pass fixture"],
    ]);
  });

  it("V08 empty must_fail", () => {
    const from = "      must_fail:\n        - text: \"a\"\n          reason: 'JD-001 x'\n";
    expect(errs(mutate([from, "      must_fail: []\n"]))).toEqual([
      ["V08", 13, "JD-001: needs at least one must_fail and one must_pass fixture"],
    ]);
  });

  it("V08 no fixtures key", () => {
    expect(errs(mutate([BASE.slice(BASE.indexOf("    fixtures:")), ""]))).toEqual([
      ["V08", 3, "JD-001: needs at least one must_fail and one must_pass fixture"],
    ]);
  });

  it("V10 approved without approved", () => {
    expect(errs(mutate(["status: candidate", "status: approved"]))).toEqual([
      ["V10", 3, 'JD-001: approved rule lacks "approved"'],
    ]);
  });

  it("V10 ledger source lacks a hash", () => {
    const yaml = mutate([
      EXTERNAL,
      `      kind: ledger_row\n      row: "R"\n      hashes: { Status: "sha256:a", Permitted: "sha256:b" }\n`,
    ]);
    expect(errs(yaml)).toEqual([
      ["V10", 11, 'JD-001: ledger source lacks a hash for "Forbidden"'],
    ]);
  });

  it("V10 a hash without the sha256: prefix, and custom hash_columns", () => {
    const yaml =
      mutate([
        EXTERNAL,
        `      kind: ledger_row\n      row: "R"\n      hashes: { Status: "sha256:a", Notes: "md5:b" }\n`,
      ]).replace("rules:\n", "ledger: { hash_columns: [Status, Notes] }\nrules:\n");
    expect(errs(yaml)).toEqual([
      ["V10", 12, 'JD-001: ledger source lacks a hash for "Notes"'],
    ]);
  });

  it("V12 zero rules", () => {
    expect(errs("schema: claims-lint/v1\nrules: []\n")).toEqual([
      ["V12", 2, "no rules in file"],
    ]);
  });

  it("V13 allow on require_with", () => {
    const yaml = `schema: claims-lint/v1
rules:
  - id: AB-001
    type: require_with
    severity: error
    status: candidate
    message: "m"
    source: { kind: external, ref: "r" }
    when: ["a"]
    with: [["b"]]
    allow:
      - { id: AB-001-A1, terms: ["x"], reason: "r", fixture: "f" }
    fixtures:
      must_fail: [{ text: "a", reason: "AB-001 x" }]
      must_pass: [{ text: "b" }]
`;
    expect(errs(yaml)).toEqual([
      ["V13", 11, "AB-001: invalid allow entry 1: allow is not valid on require_with"],
    ]);
  });

  const allowRule = (entry: string, near = ""): string =>
    mutate([
      '    terms: ["a"]\n',
      `    terms: ["a"]\n${near}    allow:\n      - ${entry}\n`,
    ]);

  it("V13 allow entry without id, terms, reason or fixture", () => {
    expect(errs(allowRule(`{ terms: ["x"], reason: "r", fixture: "f" }`))).toEqual([
      ["V13", 13, 'JD-001: invalid allow entry 1: missing "id"'],
    ]);
    expect(errs(allowRule(`{ id: JD-001-A1, reason: "r", fixture: "f" }`))).toEqual([
      ["V13", 13, 'JD-001: invalid allow entry 1: missing "terms"'],
    ]);
    expect(errs(allowRule(`{ id: JD-001-A1, terms: ["x"], fixture: "f" }`))).toEqual([
      ["V13", 13, 'JD-001: invalid allow entry 1: missing "reason"'],
    ]);
    expect(errs(allowRule(`{ id: JD-001-A1, terms: ["x"], reason: "r" }`))).toEqual([
      ["V13", 13, 'JD-001: invalid allow entry 1: missing "fixture"'],
    ]);
  });

  it("V13 allow id without the rule id prefix", () => {
    expect(errs(allowRule(`{ id: JD-004-A1, terms: ["x"], reason: "r", fixture: "f" }`))).toEqual([
      ["V13", 13, 'JD-001: invalid allow entry 1: id must start with "JD-001-"'],
    ]);
  });

  it("V13 against without near, and against naming a non-near term", () => {
    const against = (a: string): string =>
      `{ id: JD-001-A1, terms: ["x"], against: [${a}], reason: "r", fixture: "f" }`;
    expect(errs(allowRule(against('"French"')))).toEqual([
      ["V13", 13, 'JD-001: invalid allow entry 1: "against" needs a rule with "near"'],
    ]);
    const near = "    near: { terms: [Spanish], words: 6 }\n";
    expect(errs(allowRule(against('"Spanish", "French"'), near))).toEqual([
      ["V13", 14, 'JD-001: invalid allow entry 1: against names "French", which is not a near term'],
    ]);
    expect(run(allowRule(against('"Spanish"'), near)).ok).toBe(true);
  });

  it("V14 max, words and gap_words out of range", () => {
    const ceiling = (extra: string): string => `schema: claims-lint/v1
rules:
  - id: AB-001
    type: ceiling
    severity: error
    status: candidate
    message: "m"
    source: { kind: external, ref: "r" }
    nouns: ["n"]
${extra}    fixtures:
      must_fail: [{ text: "a", reason: "AB-001 x" }]
      must_pass: [{ text: "b" }]
`;
    expect(errs(ceiling("    max: -1\n"))).toEqual([["V14", 10, "AB-001: max out of range"]]);
    expect(errs(ceiling("    max: 1.1234567\n"))).toEqual([["V14", 10, "AB-001: max out of range"]]);
    expect(errs(ceiling('    max: "5"\n'))).toEqual([["V14", 10, "AB-001: max out of range"]]);
    expect(errs(ceiling("    max: 1\n    gap_words: 6\n"))).toEqual([["V14", 11, "AB-001: gap_words out of range"]]);
    expect(errs(ceiling("    max: 1\n    near: { terms: [x], words: 51 }\n"))).toEqual([
      ["V14", 11, "AB-001: words out of range"],
    ]);
    expect(errs(ceiling("    max: 1\n    near: { terms: [x], words: 0 }\n"))).toEqual([
      ["V14", 11, "AB-001: words out of range"],
    ]);
    expect(run(ceiling("    max: 1.123456\n    gap_words: 5\n    near: { terms: [x], words: 50 }\n")).ok).toBe(true);
    expect(run(ceiling("    max: 0\n    gap_words: 0\n")).ok).toBe(true);
  });

  it("V15 fixture reason names another rule", () => {
    expect(errs(mutate(["reason: 'JD-001 x'", "reason: 'JD-002 x'"]))).toEqual([
      ["V15", 15, "JD-001: fixture reason belongs to another rule"],
    ]);
  });

  it("V17 date unquoted, malformed or not a real date", () => {
    const withDate = (d: string): string =>
      mutate(
        ["status: candidate", "status: approved"],
        ["    terms:", `    approved: { by: "J", date: ${d} }\n    terms:`],
      );
    expect(errs(withDate("2026-10-25"))).toEqual([
      ["V17", 11, 'JD-001: approved.date must be "YYYY-MM-DD"'],
    ]);
    expect(errs(withDate('"2026-02-30"'))).toEqual([
      ["V17", 11, 'JD-001: approved.date must be "YYYY-MM-DD"'],
    ]);
    expect(errs(withDate('"25/10/2026"'))).toEqual([
      ["V17", 11, 'JD-001: approved.date must be "YYYY-MM-DD"'],
    ]);
    expect(run(withDate('"2028-02-29"')).ok).toBe(true);
  });

  it("V19 invalid lines filter", () => {
    const lines = (l: string): string => mutate(["    terms:", `    lines: ${l}\n    terms:`]);
    expect(errs(lines("{ only: [dated], skip: [top_block] }"))).toEqual([
      ["V19", 11, 'JD-001: invalid lines filter: both "only" and "skip"'],
    ]);
    expect(errs(lines("{ only: [dated, nope] }"))).toEqual([
      ["V19", 11, 'JD-001: invalid lines filter: unknown selector "nope"'],
    ]);
    expect(errs(lines('{ skip: [{ section: " " }] }'))).toEqual([
      ["V19", 11, "JD-001: invalid lines filter: section needs a non-empty heading"],
    ]);
    expect(run(lines('{ skip: [dated, top_block, { section: "References" }] }')).ok).toBe(true);
  });
});

describe("reporting", () => {
  it("returns every error across rules, in line order", () => {
    const rule = (id: string, extra: string): string => `  - id: ${id}
    type: forbid
    severity: error
    status: candidate
    message: "m"
    source: { kind: external, ref: "r" }
${extra}    fixtures:
      must_fail: [{ text: "a", reason: "${id} x" }]
      must_pass: [{ text: "b" }]
`;
    const yaml =
      "schema: claims-lint/v1\nrules:\n" +
      rule("AB-001", "    terms: []\n") + // line 9: V05
      rule("AB-002", '    terms: ["a"]\n    mystery: 1\n') + // line 19: V02
      rule("AB-003", '    terms: ["a", ""]\n'); // line 29: V06
    const r = run(yaml);
    if (r.ok) throw new Error("expected errors");
    expect(r.errors).toEqual([
      { code: "V05", line: 9, message: 'AB-001: "terms" must be a non-empty list of terms' },
      { code: "V02", line: 20, message: 'unknown key "mystery" in AB-002' },
      { code: "V06", line: 30, message: 'AB-003: pattern "" can match empty text' },
    ]);
  });

  it("formatError prefixes the path and line", () => {
    expect(formatError("r.yaml", { code: "V12", line: 2, message: "no rules in file" })).toBe(
      "r.yaml:2: no rules in file",
    );
  });

  it("sorts errors on the same line by code", () => {
    const yaml = `schema: claims-lint/v1
rules:
  - { id: jd-1, type: nope, severity: error, status: candidate, message: "m", source: { kind: external, ref: "r" }, terms: ["a"], fixtures: { must_fail: [{ text: "a", reason: "x" }], must_pass: [{ text: "b" }] } }
`;
    expect(errs(yaml)).toEqual([
      ["V03", 3, 'jd-1: invalid type "nope"'],
      ["V04", 3, 'malformed rule id "jd-1"'],
    ]);
  });
});

describe("sort order, line before code", () => {
  it("V04 on line 3 comes before V03 on line 4", () => {
    expect(errs(mutate(["id: JD-001", "id: jd-1"], ["type: forbid", "type: nope"]))).toEqual([
      ["V04", 3, 'malformed rule id "jd-1"'],
      ["V03", 4, 'jd-1: invalid type "nope"'],
    ]);
  });

  it("V05 on line 5 comes before V03 on line 11", () => {
    expect(
      errs(mutate(["    severity: error", "    terms: []"], ['    terms: ["a"]', "    severity: x"])),
    ).toEqual([
      ["V05", 5, 'JD-001: "terms" must be a non-empty list of terms'],
      ["V03", 11, 'JD-001: invalid severity "x"'],
    ]);
  });
});

describe("features not in this version (DESIGN.md 0.2)", () => {
  it("regex is V05 with field regex", () => {
    expect(errs(mutate(['    terms: ["a"]\n', '    terms: ["a"]\n    regex: ["a+"]\n']))).toEqual([
      ["V05", 12, 'JD-001: "regex" must be a non-empty list of terms'],
    ]);
  });

  it("type status_gate is V03", () => {
    expect(errs(mutate(["type: forbid", "type: status_gate"]))).toEqual([
      ["V03", 4, 'JD-001: invalid type "status_gate"'],
    ]);
  });

  it("window: section and window: file are V03", () => {
    const rw = (w: string): string => `schema: claims-lint/v1
rules:
  - id: AB-001
    type: require_with
    severity: error
    status: candidate
    message: "m"
    source: { kind: external, ref: "r" }
    when: ["a"]
    with: [["b"]]
    window: ${w}
    fixtures:
      must_fail: [{ text: "a", reason: "AB-001 x" }]
      must_pass: [{ text: "b" }]
`;
    expect(errs(rw("section"))).toEqual([["V03", 11, 'AB-001: invalid window "section"']]);
    expect(errs(rw("file"))).toEqual([["V03", 11, 'AB-001: invalid window "file"']]);
  });

  it("source kind ledger_section is V03", () => {
    expect(errs(mutate(["kind: external", "kind: ledger_section"]))).toEqual([
      ["V03", 9, 'JD-001: invalid kind "ledger_section"'],
    ]);
  });

  it("bad fixture format, severity, known-limit expect and limit are V03", () => {
    const yaml = mutate(
      ['reason: \'JD-001 x\'', "reason: 'JD-001 x'\n          format: html\n          severity: loud"],
      [
        '        - text: "b"\n',
        '        - text: "b"\n    known_limits:\n      - { limit: L10, text: "t", expect: maybe }\n',
      ],
    );
    expect(errs(yaml)).toEqual([
      ["V03", 16, 'JD-001: invalid format "html"'],
      ["V03", 17, 'JD-001: invalid severity "loud"'],
      ["V03", 21, 'JD-001: invalid limit "L10"'],
      ["V03", 21, 'JD-001: invalid expect "maybe"'],
    ]);
  });

  it("bad window, bare_upper_bound and case on defaults are V03", () => {
    const yaml = BASE.replace("rules:\n", "defaults: { case: loose, require_window: file }\nrules:\n");
    expect(errs(yaml)).toEqual([
      ["V03", 2, 'top level: invalid case "loose"'],
      ["V03", 2, 'top level: invalid require_window "file"'],
    ]);
  });
});

describe("second review: aliases, dates, fixture lists, rule lines", () => {
  // Two approved rules; each takes the text after `approved:` and the terms.
  const two = (a1: string, a2: string, t1 = '["a"]', t2 = '["a"]'): string => {
    const rule = (id: string, a: string, t: string): string => `  - id: ${id}
    type: forbid
    severity: error
    status: approved
    message: "m"
    source:
      kind: external
      ref: "r"
    approved: ${a}
    terms: ${t}
    fixtures:
      must_fail:
        - text: "a"
          reason: '${id} x'
      must_pass:
        - text: "b"
`;
    return "schema: claims-lint/v1\nrules:\n" + rule("JD-001", a1, t1) + rule("JD-002", a2, t2);
  };
  const BAD_DATE = 'approved.date must be "YYYY-MM-DD"';
  const OK_APPROVED = '{ by: "J", date: "2026-01-05" }';

  it("accepts an approved mapping that an alias repeats", () => {
    const r = run(two('&ap { by: "Jane Doe", date: "2026-01-05" }', "*ap"));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.counts).toEqual({ approved: 2, candidate: 0, retired: 0 });
  });

  it("accepts a date that an alias repeats", () => {
    const r = run(two('{ by: "J", date: &d "2026-01-05" }', '{ by: "J", date: *d }'));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.counts).toEqual({ approved: 2, candidate: 0, retired: 0 });
  });

  it("reports an unquoted anchored date at its line and at the alias's line", () => {
    expect(errs(two('&ap { by: "Jane Doe", date: 2026-01-05 }', "*ap"))).toEqual([
      ["V17", 11, `JD-001: ${BAD_DATE}`],
      ["V17", 27, `JD-002: ${BAD_DATE}`],
    ]);
  });

  it("reports a blank term in an aliased list at both lines", () => {
    expect(errs(two(OK_APPROVED, OK_APPROVED, '&t ["a", ""]', "*t"))).toEqual([
      ["V06", 12, 'JD-001: pattern "" can match empty text'],
      ["V06", 28, 'JD-002: pattern "" can match empty text'],
    ]);
  });

  it("reports a rules list that contains itself as a malformed id", () => {
    expect(errs("schema: claims-lint/v1\nrules: &r\n  - *r\n")).toEqual([
      ["V04", 3, 'malformed rule id ""'],
    ]);
  });

  it("accepts a date before the year 0100 and rejects an impossible one", () => {
    const withDate = (d: string): string =>
      mutate(
        ["status: candidate", "status: approved"],
        ["    terms:", `    approved: { by: "J", date: "${d}" }\n    terms:`],
      );
    expect(run(withDate("0099-06-15")).ok).toBe(true);
    expect(errs(withDate("0099-02-30"))).toEqual([["V17", 11, `JD-001: ${BAD_DATE}`]]);
  });

  it("reports V08 then V15 when must_pass is missing", () => {
    const yaml = BASE.replace(
      /    fixtures:\n[\s\S]*$/,
      "    fixtures:\n      must_fail: [{text: a, reason: JD-002 x}]\n",
    );
    expect(errs(yaml)).toEqual([
      ["V08", 13, "JD-001: needs at least one must_fail and one must_pass fixture"],
      ["V15", 13, "JD-001: fixture reason belongs to another rule"],
    ]);
  });

  it("reports a missing must_fail at the fixtures value's line", () => {
    const yaml = BASE.replace(
      /    fixtures:\n[\s\S]*$/,
      "    fixtures: {\n      must_pass: [{text: b}]\n    }\n",
    );
    expect(errs(yaml)).toEqual([
      ["V08", 12, "JD-001: needs at least one must_fail and one must_pass fixture"],
    ]);
  });

  it("keeps two errors of one code in line order", () => {
    expect(errs(mutate(["    type: forbid\n    severity: error", "    severity: x\n    type: x"]))).toEqual([
      ["V03", 4, 'JD-001: invalid severity "x"'],
      ["V03", 5, 'JD-001: invalid type "x"'],
    ]);
  });

  describe("rule lines for rules that are not approved", () => {
    const rule = (id: string, kind: string, status: string): string => {
      const body: Record<string, string> = {
        forbid: '    terms: ["a"]\n',
        require_with: '    when: ["a"]\n    with: [["b"]]\n',
        ceiling: '    nouns: ["n"]\n    max: 0.5\n    near: { terms: ["x"], words: 3 }\n',
      };
      return `  - id: ${id}
    type: ${kind}
    severity: error
    status: ${status}
    message: "m"
    source: { kind: external, ref: "r" }
${body[kind]}    fixtures:
      must_fail: [{ text: "a", reason: "${id} x" }]
      must_pass: [{ text: "b" }]
`;
    };
    for (const status of ["candidate", "retired"]) {
      it(`keeps the line of each ${status} rule`, () => {
        const yaml =
          "schema: claims-lint/v1\nrules:\n" +
          rule("AB-001", "forbid", status) +
          rule("AB-002", "require_with", status) +
          rule("AB-003", "ceiling", status);
        const lines = yaml
          .split("\n")
          .flatMap((l, i) => (l.startsWith("  - id:") ? [i + 1] : []));
        const r = run(yaml);
        if (!r.ok) throw new Error(JSON.stringify(r.errors));
        expect(r.rules.rules.map((x) => [x.id, x.type, x.line])).toEqual([
          ["AB-001", "forbid", lines[0]],
          ["AB-002", "require_with", lines[1]],
          ["AB-003", "ceiling", lines[2]],
        ]);
      });
    }
  });
});

describe("schema/rules.v1.json", () => {
  const schema = JSON.parse(
    readFileSync(new URL("../../../schema/rules.v1.json", import.meta.url), "utf8"),
  ) as { $defs: Record<string, { properties?: Record<string, unknown> }> };

  const ENUM_PATHS: string[] = [
    "$defs.ceiling_rule.properties.bare_upper_bound",
    "$defs.ceiling_rule.properties.case",
    "$defs.defaults.properties.case",
    "$defs.defaults.properties.require_window",
    "$defs.forbid_rule.properties.case",
    "$defs.known_limit.properties.expect",
    "$defs.known_limit.properties.format",
    "$defs.lines_selectors.items.oneOf.0",
    "$defs.must_fail_fixture.properties.format",
    "$defs.must_pass_fixture.properties.format",
    "$defs.require_with_rule.properties.case",
    "$defs.require_with_rule.properties.window",
    "$defs.severity",
    "$defs.status",
  ];

  it("has the enum values schema.ts exports, wherever an enum appears", () => {
    const found: [string, string[]][] = [];
    const walk = (node: unknown, path: string[]): void => {
      if (Array.isArray(node)) {
        node.forEach((v, i) => walk(v, [...path, String(i)]));
      } else if (typeof node === "object" && node !== null) {
        for (const [k, v] of Object.entries(node)) {
          if (k === "enum") {
            expect(Array.isArray(v), `enum at ${path.join(".")} is a list`).toBe(true);
            found.push([path.join("."), v as string[]]);
          } else walk(v, [...path, k]);
        }
      }
    };
    walk(schema, []);
    const expected = (path: string): readonly string[] | undefined => {
      if (path === "$defs.lines_selectors.items.oneOf.0") return SELECTOR_WORDS;
      const name = path.split(".").at(-1);
      switch (name) {
        case "severity": return SEVERITIES;
        case "status": return STATUSES;
        case "case": return CASE_MODES;
        case "require_window":
        case "window": return WINDOWS;
        case "bare_upper_bound": return BARE_UPPER_BOUNDS;
        case "format": return FORMATS;
        case "expect": return EXPECTS;
        default: return undefined;
      }
    };
    expect(found.map(([path]) => path).sort()).toEqual(ENUM_PATHS);
    for (const [path, values] of found) {
      const want = expected(path);
      expect(want, `no constant for the enum at ${path}`).toBeDefined();
      expect([...values].sort(), path).toEqual([...want!].sort());
    }
  });

  it("lists hash_columns as unique names that are not blank", () => {
    const ledger = schema.$defs["ledger"] as { properties: Record<string, unknown> };
    expect(ledger.properties["hash_columns"]).toEqual({
      type: "array",
      minItems: 1,
      uniqueItems: true,
      items: { type: "string", minLength: 1, pattern: "\\S" },
      default: ["Status", "Permitted", "Forbidden"],
    });
  });

  it("defines severity and status as exactly their enum", () => {
    expect(schema.$defs["severity"]).toEqual({ enum: [...SEVERITIES] });
    expect(schema.$defs["status"]).toEqual({ enum: [...STATUSES] });
  });

  it("has no object that holds both an enum and a const", () => {
    const both: string[] = [];
    const walk = (node: unknown, path: string[]): void => {
      if (Array.isArray(node)) {
        node.forEach((v, i) => walk(v, [...path, String(i)]));
      } else if (typeof node === "object" && node !== null) {
        if ("enum" in node && "const" in node) both.push(path.join("."));
        for (const [k, v] of Object.entries(node)) walk(v, [...path, k]);
      }
    };
    walk(schema, []);
    expect(both).toEqual([]);
  });

  it("has the schema id and the limit pattern schema.ts exports", () => {
    const def = schema.$defs as unknown as {
      top: { properties: { schema: { const: string } } };
      known_limit: { properties: { limit: { pattern: string } } };
    };
    expect(def.top.properties.schema.const).toBe(SCHEMA_ID);
    expect(def.known_limit.properties.limit.pattern).toBe(LIMIT_PATTERN.source);
  });

  it("has the rule id pattern schema.ts exports", () => {
    const def = schema.$defs["rule_id"] as unknown as { pattern: string };
    expect(def.pattern).toBe(RULE_ID_PATTERN.source);
  });

  it("has, for every level, exactly the keys schema.ts exports", () => {
    for (const [level, keys] of Object.entries(ALLOWED_KEYS)) {
      const def = schema.$defs[level];
      expect(def, `$defs.${level}`).toBeDefined();
      expect(Object.keys(def?.properties ?? {}).sort(), level).toEqual([...keys].sort());
    }
  });

  it("uses no property name that schema.ts does not export", () => {
    const names = new Set<string>();
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) {
        node.forEach(walk);
      } else if (typeof node === "object" && node !== null) {
        for (const [k, v] of Object.entries(node)) {
          if (k === "properties" && typeof v === "object" && v !== null) {
            for (const name of Object.keys(v)) names.add(name);
          }
          walk(v);
        }
      }
    };
    walk(schema);
    const exported = new Set<string>(Object.values(ALLOWED_KEYS).flat());
    expect([...names].filter((n) => !exported.has(n))).toEqual([]);
    expect([...exported].filter((n) => !names.has(n))).toEqual([]);
  });

  it("forbids unknown keys wherever the validator does", () => {
    for (const level of Object.keys(ALLOWED_KEYS)) {
      expect(
        (schema.$defs[level] as { additionalProperties?: unknown }).additionalProperties,
        level,
      ).toBe(false);
    }
  });
});
