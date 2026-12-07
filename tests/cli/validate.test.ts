import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// The DESIGN.md 1.8 rules file (Jane Doe, invented), with its hash placeholders.
const JANE_DOE = String.raw`schema: claims-lint/v1
ledger:
  path: LEDGER.md
  key_column: Claim
  hash_columns: [Status, Permitted, Forbidden]
defaults:
  case: insensitive
  near_words: 8
  require_window: paragraph
  newline_is_boundary: false

rules:
  - id: JD-001
    type: forbid
    severity: error
    status: approved
    message: "Superlatives the ledger does not support."
    source:
      kind: external
      ref: "LEDGER.md, section Words she never uses"
    approved: { by: "Jane Doe", date: "2026-10-25" }
    terms: ["single-handedly", "best-in-class", "world-class"]
    fixtures:
      must_fail:
        - text: "I single-handedly rebuilt the reporting stack."
          reason: 'JD-001 forbidden term "single-handedly"'
        - text: "We shipped a best-in-class pipeline."
          reason: 'JD-001 forbidden term "best-in-class"'
        - text: "A world-class data team."
          reason: 'JD-001 forbidden term "world-class"'
      must_pass:
        - text: "I rebuilt the reporting stack with two colleagues."
    known_limits:
      - limit: L4
        text: "I rebuilt the reporting stack by myself."
        expect: pass

  - id: JD-002
    type: require_with
    severity: error
    status: approved
    message: "A Larkspur résumé header names the staffing vendor."
    source:
      kind: ledger_row
      row: "Larkspur Analytics"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Jane Doe", date: "2026-10-25" }
    when: ["Larkspur"]
    with:
      - ["Quillon Talent"]
    window: line
    lines: { only: [dated] }
    fixtures:
      must_fail:
        - text: "Larkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023"
          reason: 'JD-002 "Larkspur" without "Quillon Talent" in the same line'
      must_pass:
        - text: "Larkspur Analytics (Quillon Talent), Senior Data Engineer, 05/2019 - 03/2023"
        - text: "I rebuilt the reporting stack at Larkspur Analytics."

  - id: JD-003
    type: ceiling
    severity: error
    status: approved
    message: "Mentoring ceiling is five, stated as a range."
    source:
      kind: ledger_row
      row: "Mentoring"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Jane Doe", date: "2026-10-25" }
    nouns: ["engineers", "engineer", "developers"]
    max: 5
    gap_words: 2
    near: { terms: ["mentored", "mentoring", "mentor"], words: 3 }
    bare_upper_bound: advisory
    fixtures:
      must_fail:
        - text: "Mentored 6 engineers."
          reason: 'JD-003 6 exceeds ceiling 5 in "6 engineers"'
        - text: "Mentored five engineers."
          reason: 'JD-003 upper bound 5 stated without a range in "five engineers"'
          severity: advisory
      must_pass:
        - text: "Mentored three to five engineers."
        - text: "Larkspur had 400 engineers."
    known_limits:
      - limit: L5
        text: "Mentored many engineers."
        expect: pass

  - id: JD-004
    type: forbid
    severity: error
    status: approved
    message: "Spanish is conversational."
    source:
      kind: ledger_row
      row: "Spanish"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Jane Doe", date: "2026-10-25" }
    terms: ["fluent", "bilingual", "native"]
    near: { terms: ["Spanish"], words: 6 }
    allow:
      - id: JD-004-A1
        terms: ["native English speaker"]
        against: ["Spanish"]
        reason: "The Spanish row permits stating English as her native language."
        fixture: "Native English speaker with conversational Spanish."
    fixtures:
      must_fail:
        - text: "Fluent in Spanish."
          reason: 'JD-004 "Fluent" near "Spanish" (distance 1, limit 6)'
      must_pass:
        - text: "Conversational Spanish."
    known_limits:
      - limit: L2
        text: "I am not fluent in Spanish."
        expect: fail

  - id: JD-007
    type: forbid
    severity: advisory
    status: approved
    case: sensitive
    message: "Her title was Senior Data Engineer."
    source:
      kind: ledger_row
      row: "Job titles"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Jane Doe", date: "2026-10-25" }
    terms: ["Director"]
    fixtures:
      must_fail:
        - text: "Director of Data, Larkspur Analytics."
          reason: 'JD-007 forbidden term "Director"'
      must_pass:
        - text: "I reported to the director of analytics."
`;

// Two defects: a severity that is not a severity (line 5) and an empty terms list (line 11).
const TWO_ERRORS = `schema: claims-lint/v1
rules:
  - id: JD-990
    type: forbid
    severity: loud
    status: candidate
    message: "Superlatives the ledger does not support."
    source:
      kind: external
      ref: "LEDGER.md, section Words she never uses"
    terms: []
    fixtures:
      must_fail:
        - text: "I single-handedly rebuilt the reporting stack."
          reason: 'JD-990 forbidden term "single-handedly"'
      must_pass:
        - text: "I rebuilt the reporting stack with two colleagues."
`;

function run(args: string[]) {
  const r = spawnSync("node", ["dist/cli.js", ...args], { encoding: "utf8" });
  const lines = r.stdout.trimEnd().split("\n");
  return { code: r.status, lines, last: lines[lines.length - 1] ?? "", stderr: r.stderr };
}

let dir = "";
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "claims-lint-validate-"));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("validate command", () => {
  it("a valid file prints the PASS line and exits 0", () => {
    const path = join(dir, "jane-doe.yaml");
    writeFileSync(path, JANE_DOE);
    const r = run(["validate", "--rules", path]);
    expect(r.lines).toEqual([
      "PASS claims-lint validate: 5 rules (5 approved, 0 candidate, 0 retired)",
    ]);
    expect(r.code).toBe(0);
    expect(r.stderr).toBe("");
  });

  it("two errors print both lines, then the result line with (+1 more error)", () => {
    const path = join(dir, "two-errors.yaml");
    writeFileSync(path, TWO_ERRORS);
    const r = run(["validate", "--rules", path]);
    const first = `${path}:5: JD-990: invalid severity "loud"`;
    const second = `${path}:11: JD-990: "terms" must be a non-empty list of terms`;
    expect(r.lines).toEqual([first, second, `ERROR claims-lint: ${first} (+1 more error)`]);
    expect(r.code).toBe(3);
    expect(r.stderr).toBe("");
  });

  it("a missing file is an ERROR naming the path", () => {
    const path = join(dir, "no-such-file.yaml");
    const r = run(["validate", "--rules", path]);
    expect(r.last).toBe(`ERROR claims-lint: cannot read rules file "${path}": not found`);
    expect(r.lines).toHaveLength(2);
    expect(r.code).toBe(3);
    expect(r.stderr).toBe("");
  });

  it("validate without --rules is an ERROR", () => {
    const r = run(["validate"]);
    expect(r.lines).toEqual(["ERROR claims-lint: validate needs --rules FILE"]);
    expect(r.code).toBe(3);
    expect(r.stderr).toBe("");
  });

  it("--rules with no value is an ERROR", () => {
    const r = run(["validate", "--rules"]);
    expect(r.lines).toEqual(["ERROR claims-lint: validate needs --rules FILE"]);
    expect(r.code).toBe(3);
    expect(r.stderr).toBe("");
  });

  it("an unknown flag after validate is the unknown-flag error", () => {
    const r = run(["validate", "--bogus"]);
    expect(r.lines).toEqual(['ERROR claims-lint: unknown flag "--bogus"']);
    expect(r.code).toBe(3);
    expect(r.stderr).toBe("");
  });
});
