import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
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

const CLI = resolve("dist/cli.js");

function run(args: string[], cwd?: string) {
  const r = spawnSync("node", [CLI, ...args], { encoding: "utf8", ...(cwd === undefined ? {} : { cwd }) });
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

  it("one rule is written `1 rule`", () => {
    const path = join(dir, "one.yaml");
    writeFileSync(path, JANE_DOE.slice(0, JANE_DOE.indexOf("  - id: JD-002")));
    expect(run(["validate", "--rules", path]).lines).toEqual([
      "PASS claims-lint validate: 1 rule (1 approved, 0 candidate, 0 retired)",
    ]);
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

  it("version with a further word is an error, never a PASS", () => {
    for (const [args, line] of [
      [["--version", "--bogus"], 'ERROR claims-lint: unknown flag "--bogus"'],
      [["--version", "x"], 'ERROR claims-lint: unexpected argument "x"'],
      [["--version", "x", "--bogus"], 'ERROR claims-lint: unexpected argument "x"'],
    ] as const) {
      const r = run([...args]);
      expect(r.lines).toEqual([line]);
      expect(r.code).toBe(3);
      expect(r.stderr).toBe("");
    }
  });

  it("a line break in a value stays one escaped line", () => {
    const path = join(dir, "multiline.yaml");
    writeFileSync(path, "schema: |-\n  a\n  b\nrules: []\n");
    const r = run(["validate", "--rules", path]);
    const first = `${path}:1: unsupported schema "a\\nb"; expected "claims-lint/v1"`;
    expect(r.lines).toEqual([first, `${path}:4: no rules in file`, `ERROR claims-lint: ${first} (+1 more error)`]);
    expect(r.code).toBe(3);
    expect(r.stderr).toBe("");
  });

  it("control characters in a path are escaped, so the result stays the last line", () => {
    const cases: [string, string][] = [
      ["a\nb.yaml", "a\\nb.yaml"],
      ["a\rb.yaml", "a\\rb.yaml"],
      ["a\tb\u0001c.yaml", "a\\tb\\x01c.yaml"],
      ["back\\slash.yaml", "back\\slash.yaml"],
    ];
    for (const [name, shown] of cases) {
      const path = join(dir, name);
      writeFileSync(path, "schema: claims-lint/v1\nrules: []\n");
      const printed = `${dir}/${shown}`;
      const r = run(["validate", "--rules", path]);
      expect(r.lines).toEqual([
        `${printed}:2: no rules in file`,
        `ERROR claims-lint: ${printed}:2: no rules in file`,
      ]);
      expect(r.code).toBe(3);
      expect(r.stderr).toBe("");
    }
  });

  it("--rules takes the next word as the file, whatever it starts with", () => {
    const sub = join(dir, "dash");
    mkdirSync(sub);
    writeFileSync(join(sub, "--x"), JANE_DOE);
    const r = run(["validate", "--rules", "--x"], sub);
    expect(r.lines).toEqual([
      "PASS claims-lint validate: 5 rules (5 approved, 0 candidate, 0 retired)",
    ]);
    expect(r.code).toBe(0);
    const missing = run(["validate", "--rules", "--bogus"], sub);
    expect(missing.lines).toEqual([
      'cannot read rules file "--bogus": not found',
      'ERROR claims-lint: cannot read rules file "--bogus": not found',
    ]);
    expect(missing.code).toBe(3);
  });

  it("validate reads its arguments left to right and the first problem wins", () => {
    const table: [string[], string][] = [
      [["--rules", ""], "ERROR claims-lint: validate needs --rules FILE"],
      [["--rules", "a", "--rules", "b"], "ERROR claims-lint: validate takes one --rules FILE"],
      [["--rules", "a", "--rules"], "ERROR claims-lint: validate takes one --rules FILE"],
      [["--rules", "--rules", "x"], 'ERROR claims-lint: unexpected argument "x"'],
      [["--rules=FILE"], 'ERROR claims-lint: unknown flag "--rules=FILE"'],
      [["--bogus", "--rules"], 'ERROR claims-lint: unknown flag "--bogus"'],
      [["--rules", "a", "--bogus"], 'ERROR claims-lint: unknown flag "--bogus"'],
      [["--rules", "a", "x"], 'ERROR claims-lint: unexpected argument "x"'],
      [["x", "--bogus"], 'ERROR claims-lint: unexpected argument "x"'],
      [["x"], 'ERROR claims-lint: unexpected argument "x"'],
    ];
    for (const [args, line] of table) {
      const r = run(["validate", ...args], dir);
      expect(r.lines, args.join(" ")).toEqual([line]);
      expect(r.code).toBe(3);
      expect(r.stderr).toBe("");
    }
  });

  it("a key that is a list is reported at its own line with nothing on stderr", () => {
    const path = join(dir, "list-key.yaml");
    const text = JANE_DOE.endsWith("\n") ? JANE_DOE : JANE_DOE + "\n";
    writeFileSync(path, text + "? [a, b]\n: x\n");
    const line = text.split("\n").length;
    const r = run(["validate", "--rules", path]);
    expect(r.code).toBe(3);
    expect(r.last).toBe(`ERROR claims-lint: ${path}:${line}: unknown key "[ a, b ]" in top level`);
    expect(r.stderr).toBe("");
  });

  it("a list key inside a mapping key is reported with nothing on stderr", () => {
    const path = join(dir, "nested-key.yaml");
    const text = JANE_DOE.endsWith("\n") ? JANE_DOE : JANE_DOE + "\n";
    writeFileSync(path, text + "? {? [a]: b}\n: x\n");
    const line = text.split("\n").length;
    const r = run(["validate", "--rules", path]);
    expect(r.code).toBe(3);
    expect(r.last).toBe(`ERROR claims-lint: ${path}:${line}: unknown key "{ ? [ a ] : b }" in top level`);
    expect(r.stderr).toBe("");
  });
});
