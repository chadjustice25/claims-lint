import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { claims, write } from "./helpers.js";
import type { Run } from "./helpers.js";

// `claims-lint selftest` (DESIGN.md 5.1, 5.6, 6.1, 6.2, 6.4, 6.5): the built command, its exit code
// and its whole stdout. T-SELF-01 to T-SELF-06, T-NSZ-10 and T-NSZ-18 for `selftest`.

const EXAMPLES = ["examples/jane-doe/rules.yaml", "examples/wrenfield-aq/rules.yaml"];

interface Fixture {
  text?: string;
}
interface RuleDoc {
  id: string;
  status: string;
  fixtures: { must_fail: Fixture[]; must_pass: Fixture[] };
  allow?: { id: string }[];
  known_limits?: { limit: string }[];
}

/** The lines `selftest` must print for a rules file that passes, counted from the YAML itself. */
function expectedOk(path: string, only?: string[]): { lines: string[]; rules: number; fixtures: number } {
  const doc = parse(readFileSync(path, "utf8"), { version: "1.2" }) as { rules: RuleDoc[] };
  const all = doc.rules.filter((r) => r.status !== "retired");
  const run = all.filter((r) => only === undefined || only.includes(r.id));
  const lines: string[] = [];
  for (const r of run) {
    r.fixtures.must_fail.forEach((_, i) => lines.push(`ok ${r.id} must_fail[${i}]`));
    r.fixtures.must_pass.forEach((_, i) => lines.push(`ok ${r.id} must_pass[${i}]`));
    for (const a of r.allow ?? []) lines.push(`ok ${r.id} allow ${a.id}`);
    (r.known_limits ?? []).forEach((k, i) => lines.push(`ok ${r.id} known_limits[${i}] ${k.limit}`));
  }
  return { lines, rules: run.length, fixtures: lines.length };
}

function header(path: string, run: number, all: number, retired = 0, only = false): string {
  const of = only ? all : run;
  return `claims-lint 1.1.0  rules: ${path}  (${only ? `${run} of ` : ""}${of} ${of === 1 ? "rule" : "rules"} run, ${retired} retired skipped)`;
}

/** The numbers in the printed lines, the result line and the exit code must agree. */
function agree(r: Run): void {
  expect(r.stderr).toBe("");
  const body = r.lines.slice(1, -1);
  const m = /^(PASS|FAIL) claims-lint selftest: (\d+) rules?, (\d+) fixtures?, (\d+) failures?(?: \(first: .*\))?$/.exec(r.last);
  if (m === null) {
    // An ERROR about a fixture ends with the counts after a `;` (DESIGN.md 6.4); one that stops
    // the run before any fixture is run has none.
    expect(r.last).toMatch(/^ERROR claims-lint: /);
    expect(r.code).toBe(3);
    return;
  }
  expect(body).toHaveLength(Number(m[3]));
  expect(body.filter((l) => l.startsWith("FAIL "))).toHaveLength(Number(m[4]));
  expect(body.filter((l) => l.startsWith("ok "))).toHaveLength(Number(m[3]) - Number(m[4]));
  expect(r.code).toBe(m[1] === "PASS" ? 0 : 1);
  expect(m[1] === "PASS").toBe(m[4] === "0");
}

describe("T-SELF-06 both example files: every fixture runs, passes, and is counted", () => {
  for (const path of EXAMPLES) {
    it(`${path}: the whole output, counted from the YAML`, () => {
      const want = expectedOk(path);
      expect(want.fixtures).toBeGreaterThan(20);
      const r = claims(["selftest", "--rules", path]);
      expect(r.code).toBe(0);
      expect(r.stdout).toBe(
        [
          header(path, want.rules, want.rules),
          ...want.lines,
          `PASS claims-lint selftest: ${want.rules} rules, ${want.fixtures} fixtures, 0 failures`,
          "",
        ].join("\n"),
      );
      agree(r);
    });
  }

  it("the two files hold 68 fixtures together (36 + 21 + 2 + 9)", () => {
    expect(EXAMPLES.map((p) => expectedOk(p).fixtures).reduce((a, b) => a + b, 0)).toBe(68);
  });

  it("--only runs only the rules it names, and says so", () => {
    const path = EXAMPLES[0] as string;
    const want = expectedOk(path, ["JD-001", "JD-004"]);
    const r = claims(["selftest", "--rules", path, "--only", "JD-001,JD-004"]);
    expect(r.stdout).toBe(
      [
        header(path, 2, 5, 0, true),
        ...want.lines,
        `PASS claims-lint selftest: 2 rules, ${want.fixtures} fixtures, 0 failures`,
        "",
      ].join("\n"),
    );
    expect(want.lines.every((l) => / JD-00[14] /.test(l))).toBe(true);
    agree(r);
  });
});

describe("T-SELF-01 the meta-tests: the selftest can fail", () => {
  const FULL: Record<string, { code: number; stdout: string }> = {
    "fixture-never-fires": {
      code: 1,
      stdout: [
        header("tests/meta/fixture-never-fires.yaml", 1, 1),
        "FAIL JD-901 must_fail[0]: expected 1 finding(s), got 0",
        "ok JD-901 must_pass[0]",
        "FAIL claims-lint selftest: 1 rule, 2 fixtures, 1 failure (first: JD-901 must_fail[0])",
      ].join("\n"),
    },
    "wrong-reason": {
      code: 1,
      stdout: [
        header("tests/meta/wrong-reason.yaml", 1, 1),
        `FAIL JD-902 must_fail[0]: reason mismatch: expected 'JD-902 forbidden word "single-handedly"', got 'JD-902 forbidden term "single-handedly"'`,
        "ok JD-902 must_pass[0]",
        "FAIL claims-lint selftest: 1 rule, 2 fixtures, 1 failure (first: JD-902 must_fail[0])",
      ].join("\n"),
    },
    "pass-fixture-fires": {
      code: 1,
      stdout: [
        header("tests/meta/pass-fixture-fires.yaml", 1, 1),
        "ok JD-903 must_fail[0]",
        `FAIL JD-903 must_pass[0]: expected 0 findings, got 1: 'JD-903 forbidden term "single-handedly"'`,
        "FAIL claims-lint selftest: 1 rule, 2 fixtures, 1 failure (first: JD-903 must_pass[0])",
      ].join("\n"),
    },
    "dead-allow": {
      code: 3,
      stdout: [
        'tests/meta/dead-allow.yaml:14: JD-904: allow "JD-904-A1" masks nothing in its fixture',
        'ERROR claims-lint: tests/meta/dead-allow.yaml:14: JD-904: allow "JD-904-A1" masks nothing in its fixture',
      ].join("\n"),
    },
    "known-limit-flipped": {
      code: 1,
      stdout: [
        header("tests/meta/known-limit-flipped.yaml", 1, 1),
        "ok JD-905 must_fail[0]",
        "ok JD-905 must_pass[0]",
        "FAIL JD-905 known_limits[0]: outcome changed; update README limit L4",
        "FAIL claims-lint selftest: 1 rule, 3 fixtures, 1 failure (first: JD-905 known_limits[0])",
      ].join("\n"),
    },
  };

  it("holds the five files of 6.5, each with its .expected file", () => {
    const files = readdirSync("tests/meta").sort();
    const names = Object.keys(FULL).sort();
    expect(files).toEqual(names.flatMap((n) => [`${n}.expected`, `${n}.yaml`]).sort());
  });

  for (const [name, want] of Object.entries(FULL)) {
    it(`${name}: exit ${want.code}, the whole output, and the .expected last line`, () => {
      const r = claims(["selftest", "--rules", `tests/meta/${name}.yaml`]);
      expect(r.code).toBe(want.code);
      expect(r.stdout).toBe(want.stdout + "\n");
      const expected = readFileSync(`tests/meta/${name}.expected`, "utf8");
      expect(expected).toBe(
        `command: selftest --rules tests/meta/${name}.yaml\nexit: ${want.code}\nlast: ${want.stdout.split("\n").at(-1)}\n`,
      );
      agree(r);
    });
  }

  it("scripts/expect-all.sh tests/meta passes all five", () => {
    const r = spawnSync("scripts/expect-all.sh", ["tests/meta"], { encoding: "utf8" });
    expect(r.stdout.trimEnd().split("\n").at(-1)).toBe("PASS expect-all: 5 cases in 1 directories");
    expect(r.status).toBe(0);
  }, 60000);
});

// A rules file around some rules; every rule is a candidate, which `selftest` runs.
const FILE = (defaults: string, ...rules: string[]): string =>
  `schema: claims-lint/v1\n${defaults}rules:\n${rules.join("")}`;
const RULE = (id: string, body: string, status = "candidate"): string =>
  `  - id: ${id}\n    status: ${status}\n    severity: error\n    message: "m"\n    source: { kind: external, ref: r }\n` +
  (status === "approved" ? '    approved: { by: "T", date: "2026-10-25" }\n' : "") +
  body;
const ALPHA = (id: string, extra = "", status = "candidate"): string =>
  RULE(id, `    type: forbid\n    terms: ["alpha"]\n${extra}    fixtures:\n      must_fail:\n        - { text: "An alpha.", reason: '${id} forbidden term "alpha"' }\n      must_pass:\n        - { text: "Nothing." }\n`, status);

function selftest(yaml: string, ...more: string[]): Run & { name: string } {
  const dir = mkdtempSync(join(tmpdir(), "claims-lint-selftest-"));
  const name = write(dir, "r.yaml", yaml);
  return { ...claims(["selftest", "--rules", name, ...more], { dir }), name };
}

describe("T-SELF-02 to T-SELF-04: each failure line, through the command", () => {
  const BAD = FILE(
    "",
    RULE(
      "XX-001",
      `    type: forbid
    terms: ["alpha"]
    allow:
      - { id: XX-001-A1, terms: ["not alpha"], reason: r, fixture: "This is not alpha." }
      - { id: XX-001-A2, terms: ["not alpha"], reason: r, fixture: "This is not alpha." }
    fixtures:
      must_fail:
        - { text: "An alpha.", reason: 'XX-001 forbidden term "alpha"' }
        - { text: "A beta.", reason: 'XX-001 forbidden term "alpha"' }
        - { text: "An alpha.", reason: 'XX-001 forbidden word "alpha"' }
        - { text: "An alpha.", reason: 'XX-001 forbidden term "alpha"', severity: advisory }
        - { text: "alpha alpha", reason: 'XX-001 forbidden term "alpha"', count: 2 }
        - { text: "alpha alpha", reason: 'XX-001 forbidden term "alpha"' }
      must_pass:
        - { text: "Nothing." }
        - { text: "alpha twice alpha." }
    known_limits:
      - { limit: L4, text: "An alpha.", expect: pass }
      - { limit: L2, text: "An alpha.", expect: fail }
`,
    ),
  );

  it("prints every fixture, the first line that applies, and a result line that counts them", () => {
    const r = selftest(BAD);
    expect(r.code).toBe(1);
    expect(r.stdout).toBe(
      [
        header(r.name, 1, 1),
        "ok XX-001 must_fail[0]",
        "FAIL XX-001 must_fail[1]: expected 1 finding(s), got 0",
        `FAIL XX-001 must_fail[2]: reason mismatch: expected 'XX-001 forbidden word "alpha"', got 'XX-001 forbidden term "alpha"'`,
        "FAIL XX-001 must_fail[3]: severity mismatch: expected advisory, got error",
        "ok XX-001 must_fail[4]",
        "FAIL XX-001 must_fail[5]: expected 1 finding(s), got 2",
        "ok XX-001 must_pass[0]",
        `FAIL XX-001 must_pass[1]: expected 0 findings, got 2: 'XX-001 forbidden term "alpha"'`,
        "ok XX-001 allow XX-001-A1",
        "FAIL XX-001 allow XX-001-A2: fixture counts no permitted occurrence",
        "FAIL XX-001 known_limits[0]: outcome changed; update README limit L4",
        "ok XX-001 known_limits[1] L2",
        "FAIL claims-lint selftest: 1 rule, 12 fixtures, 7 failures (first: XX-001 must_fail[1])",
        "",
      ].join("\n"),
    );
    agree(r);
  });
});

describe("T-SELF-06 and T-NSZ: a fixture that cannot be judged", () => {
  const MIXED = FILE(
    "",
    RULE(
      "XX-001",
      `    type: forbid
    terms: ["alpha"]
    fixtures:
      must_fail:
        - { text: "An alpha.", reason: 'XX-001 forbidden term "alpha"' }
        - { text: "A beta.", reason: 'XX-001 forbidden term "alpha"' }
        - { text: "---\\ntitle: x\\n---\\n", reason: 'XX-001 forbidden term "alpha"', format: md }
      must_pass:
        - { text: "alpha." }
        - { text: "---\\ntitle: y\\n---\\n", format: md }
`,
    ),
  );

  it("is exit 3 beside one that fails and one that passes, and all the lines are printed", () => {
    const r = selftest(MIXED);
    expect(r.code).toBe(3);
    expect(r.stdout).toBe(
      [
        header(r.name, 1, 1),
        "ok XX-001 must_fail[0]",
        "FAIL XX-001 must_fail[1]: expected 1 finding(s), got 0",
        '"XX-001 must_fail[2]": checked region is empty (lines 1-3)',
        `FAIL XX-001 must_pass[0]: expected 0 findings, got 1: 'XX-001 forbidden term "alpha"'`,
        '"XX-001 must_pass[1]": checked region is empty (lines 1-3)',
        'ERROR claims-lint: "XX-001 must_fail[2]": checked region is empty (lines 1-3) (+1 more error); 1 rule, 5 fixtures, 2 failures',
        "",
      ].join("\n"),
    );
  });

  it("one ERROR fixture alone gives one ERROR line, with the counts", () => {
    const one = MIXED.replace('        - { text: "---\\ntitle: y\\n---\\n", format: md }\n', "").replace(
      '        - { text: "A beta.", reason: \'XX-001 forbidden term "alpha"\' }\n',
      "",
    );
    const r = selftest(one);
    expect(r.code).toBe(3);
    expect(r.last).toBe('ERROR claims-lint: "XX-001 must_fail[1]": checked region is empty (lines 1-3); 1 rule, 3 fixtures, 1 failure');
  });

  it("an ERROR outranks a FAIL, and a FAIL outranks a PASS", () => {
    expect(selftest(MIXED).code).toBe(3);
    expect(selftest(MIXED.replace("format: md }\n      must_pass", "format: md }\n      must_pass_x")).code).toBe(3);
    const failOnly = ALPHA("XX-001").replace('{ text: "Nothing." }', '{ text: "alpha." }');
    expect(selftest(FILE("", failOnly)).code).toBe(1);
    expect(selftest(FILE("", ALPHA("XX-001"))).code).toBe(0);
  });
});

describe("T-SELF: the settings of the file and of each fixture reach the run", () => {
  const SETTINGS = FILE(
    'defaults: { case: sensitive, newline_is_boundary: true, abbreviations: ["esp."] }\n',
    RULE("ST-001", `    type: forbid\n    terms: ["Alpha"]\n    fixtures:\n      must_fail:\n        - { text: "An Alpha.", reason: 'ST-001 forbidden term "Alpha"' }\n      must_pass:\n        - { text: "An alpha." }\n`),
    RULE(
      "ST-002",
      `    type: forbid
    terms: ["fluent"]
    near: { terms: ["Spanish"], words: 6 }
    fixtures:
      must_fail:
        - { text: "fluent, esp. Spanish.", reason: 'ST-002 "fluent" near "Spanish" (distance 1, limit 6)' }
      must_pass:
        - { text: "fluent in reading and\\nSpanish is spoken." }
`,
    ),
    RULE(
      "ST-003",
      `    type: forbid
    terms: ["best-in-class"]
    fixtures:
      must_fail:
        - { text: "best-in-**class** and best-in-**class**", reason: 'ST-003 forbidden term "best-in-class"', count: 2, format: md }
      must_pass:
        - { text: "best-in-**class**" }
`,
    ),
    RULE(
      "ST-004",
      `    type: ceiling
    nouns: ["engineers"]
    max: 5
    bare_upper_bound: advisory
    near: { terms: ["Mentored"], words: 3 }
    fixtures:
      must_fail:
        - { text: "Mentored five engineers.", reason: 'ST-004 upper bound 5 stated without a range in "five engineers"', severity: advisory }
      must_pass:
        - { text: "Mentored three to five engineers." }
`,
    ),
    RULE(
      "ST-005",
      `    type: require_with
    when: ["Larkspur"]
    with: [["Quillon"]]
    window: line
    lines: { only: [dated] }
    fixtures:
      must_fail:
        - { text: "Larkspur, 2019 - 2023.", reason: 'ST-005 "Larkspur" without "Quillon" in the same line' }
      must_pass:
        - { text: "Larkspur was a good place to work." }
`,
    ),
    RULE(
      "ST-006",
      `    type: forbid
    case: insensitive
    terms: ["director"]
    fixtures:
      must_fail:
        - { text: "A Director.", reason: 'ST-006 forbidden term "Director"' }
      must_pass:
        - { text: "Nothing." }
`,
    ),
  );

  it("with every setting honoured, all fixtures pass: 12 counted from the file", () => {
    const r = selftest(SETTINGS);
    expect(r.last).toBe("PASS claims-lint selftest: 6 rules, 12 fixtures, 0 failures");
    expect(r.code).toBe(0);
    expect(r.lines.filter((l) => l.startsWith("ok "))).toHaveLength(12);
    expect((SETTINGS.match(/\{ text:/g) ?? []).length).toBe(12);
    agree(r);
  });

  // Each change below turns one setting of the file into the opposite; exactly the fixture it
  // governs must then fail, so a run that ignored the setting would have passed.
  const CHANGES: [string, string, string, string][] = [
    ["defaults.case", "case: sensitive,", "case: insensitive,", "FAIL ST-001 must_pass[0]: expected 0 findings, got 1: 'ST-001 forbidden term \"alpha\"'"],
    ["defaults.newline_is_boundary", "newline_is_boundary: true", "newline_is_boundary: false", "FAIL ST-002 must_pass[0]: expected 0 findings, got 1: 'ST-002 \"fluent\" near \"Spanish\" (distance 3, limit 6)'"],
    ["defaults.abbreviations", 'abbreviations: ["esp."]', "abbreviations: []", "FAIL ST-002 must_fail[0]: expected 1 finding(s), got 0"],
    ["the fixture's format", "count: 2, format: md }", "count: 2, format: txt }", "FAIL ST-003 must_fail[0]: expected 2 finding(s), got 0"],
    ["the fixture's count", "count: 2, format: md }", "count: 1, format: md }", "FAIL ST-003 must_fail[0]: expected 1 finding(s), got 2"],
    ["the fixture's severity", "severity: advisory }", "severity: error }", "FAIL ST-004 must_fail[0]: severity mismatch: expected error, got advisory"],
    ["the rule's line filter", "    lines: { only: [dated] }\n", "", "FAIL ST-005 must_pass[0]: expected 0 findings, got 1: 'ST-005 \"Larkspur\" without \"Quillon\" in the same line'"],
    ["the rule's own case", "    case: insensitive\n", "    case: sensitive\n", "FAIL ST-006 must_fail[0]: expected 1 finding(s), got 0"],
  ];
  for (const [what, from, to, line] of CHANGES) {
    it(`${what}: the opposite setting fails exactly the fixture it governs`, () => {
      expect(SETTINGS).toContain(from);
      const r = selftest(SETTINGS.replace(from, to));
      expect(r.code).toBe(1);
      const failures = r.lines.filter((l) => l.startsWith("FAIL ") && !l.startsWith("FAIL claims-lint"));
      expect(failures).toEqual([line]);
      expect(r.last).toMatch(/^FAIL claims-lint selftest: 6 rules, 12 fixtures, 1 failure \(first: /);
      agree(r);
    });
  }

  it("a fixture of one rule is not judged by another rule of the file", () => {
    // XX-002's term is in XX-001's must_pass text: with every rule loaded it would fire.
    const two = FILE("", ALPHA("XX-001").replace('{ text: "Nothing." }', '{ text: "A gamma." }'), RULE("XX-002", `    type: forbid\n    terms: ["gamma"]\n    fixtures:\n      must_fail:\n        - { text: "A gamma.", reason: 'XX-002 forbidden term "gamma"' }\n      must_pass:\n        - { text: "Nothing." }\n`));
    expect(selftest(two).last).toBe("PASS claims-lint selftest: 2 rules, 4 fixtures, 0 failures");
  });
});

describe("T-NSZ-10 and T-NSZ-18 for selftest, retired and candidate rules", () => {
  it("--only that matches no rule is an ERROR", () => {
    const r = claims(["selftest", "--rules", EXAMPLES[0] as string, "--only", "JD-999"]);
    expect([r.code, r.stdout]).toEqual([3, "ERROR claims-lint: --only matched no rules\n"]);
  });

  it("--only runs each rule once, in the order of the file, however the IDs are given", () => {
    const run = (ids: string): string => claims(["selftest", "--rules", EXAMPLES[0] as string, "--only", ids]).stdout;
    const want = run("JD-001,JD-004");
    expect(want).toMatch(/PASS claims-lint selftest: 2 rules, \d+ fixtures, 0 failures\n$/);
    expect(run("JD-004,JD-001")).toBe(want);
    expect(run("JD-004,JD-001,JD-004")).toBe(want);
  });

  it("--only with one ID that matches none is an ERROR naming it", () => {
    const r = claims(["selftest", "--rules", EXAMPLES[0] as string, "--only", "JD-001,JD-999"]);
    expect([r.code, r.stdout]).toEqual([3, 'ERROR claims-lint: --only matched no rule "JD-999"\n']);
    expect(claims(["selftest", "--rules", EXAMPLES[0] as string, "--only", "JD-001,"]).last).toBe(
      'ERROR claims-lint: --only matched no rule ""',
    );
  });

  it("every rule retired is an ERROR, whatever --only says", () => {
    const yaml = FILE("", ALPHA("XX-001", "", "retired"), ALPHA("XX-002", "", "retired"));
    const msg = (name: string): string => `ERROR claims-lint: no rules to test in "${name}" (2 retired)\n`;
    const r = selftest(yaml);
    expect([r.code, r.stdout]).toEqual([3, msg(r.name)]);
    const o = selftest(yaml, "--only", "XX-001");
    expect([o.code, o.stdout]).toEqual([3, msg(o.name)]);
  });

  it("a retired rule is validated and never run, and --only cannot name it", () => {
    const yaml = FILE("", ALPHA("XX-001", "", "approved"), ALPHA("XX-002", "", "retired"));
    const r = selftest(yaml);
    expect(r.stdout).toBe(
      [
        header(r.name, 1, 1, 1),
        "ok XX-001 must_fail[0]",
        "ok XX-001 must_pass[0]",
        "PASS claims-lint selftest: 1 rule, 2 fixtures, 0 failures",
        "",
      ].join("\n"),
    );
    const o = selftest(yaml, "--only", "XX-002");
    expect([o.code, o.stdout]).toEqual([3, 'ERROR claims-lint: --only matched no rules\n']);
    const both = selftest(yaml, "--only", "XX-001,XX-002");
    expect(both.last).toBe('ERROR claims-lint: --only matched no rule "XX-002"');
  });

  it("a retired rule with broken fixtures does not fail the run", () => {
    const broken = ALPHA("XX-002", "", "retired").replace('{ text: "An alpha."', '{ text: "A beta."');
    const r = selftest(FILE("", ALPHA("XX-001", "", "approved"), broken));
    expect(r.last).toBe("PASS claims-lint selftest: 1 rule, 2 fixtures, 0 failures");
  });

  it("a candidate rule is run, and the header counts rules run beside retired ones skipped", () => {
    const r = selftest(FILE("", ALPHA("XX-001"), ALPHA("XX-002", "", "approved"), ALPHA("XX-003", "", "retired")));
    expect(r.lines[0]).toBe(header(r.name, 2, 2, 1));
    expect(r.last).toBe("PASS claims-lint selftest: 2 rules, 4 fixtures, 0 failures");
    const only = selftest(FILE("", ALPHA("XX-001"), ALPHA("XX-002", "", "approved"), ALPHA("XX-003", "", "retired")), "--only", "XX-001");
    expect(only.lines[0]).toBe(header(only.name, 1, 2, 1, true));
    expect(only.last).toBe("PASS claims-lint selftest: 1 rule, 2 fixtures, 0 failures");
  });
});

describe("selftest arguments follow 5.1", () => {
  const J = EXAMPLES[0] as string;
  const err = (args: string[]): [number | null, string] => {
    const r = claims(["selftest", ...args]);
    return [r.code, r.stdout];
  };
  it("--mutate is an unknown flag", () => {
    expect(err(["--rules", J, "--mutate"])).toEqual([3, 'ERROR claims-lint: unknown flag "--mutate"\n']);
    expect(err(["--mutate", "--rules", J])).toEqual([3, 'ERROR claims-lint: unknown flag "--mutate"\n']);
  });
  it("a missing rules file argument, a missing or empty value, a second use", () => {
    expect(err([])).toEqual([3, "ERROR claims-lint: selftest needs --rules FILE\n"]);
    expect(err(["--rules"])).toEqual([3, "ERROR claims-lint: selftest needs --rules FILE\n"]);
    expect(err(["--rules", ""])).toEqual([3, "ERROR claims-lint: selftest needs --rules FILE\n"]);
    expect(err(["--rules", J, "--rules", J])).toEqual([3, "ERROR claims-lint: selftest takes one --rules FILE\n"]);
    expect(err(["--rules", J, "--only"])).toEqual([3, "ERROR claims-lint: selftest needs --only ID,...\n"]);
    expect(err(["--rules", J, "--only", "JD-001", "--only", "JD-002"])).toEqual([3, "ERROR claims-lint: selftest takes one --only ID,...\n"]);
  });
  it("the word after a flag is its value, whatever it starts with", () => {
    const r = claims(["selftest", "--rules", "--only"]);
    expect([r.code, r.last]).toEqual([3, 'ERROR claims-lint: cannot read rules file "--only": not found']);
  });
  it("flag=value, other flags and positional words are errors; the first problem is the one reported", () => {
    expect(err([`--rules=${J}`])).toEqual([3, `ERROR claims-lint: unknown flag "--rules=${J}"\n`]);
    expect(err(["--rules", J, "--strict"])).toEqual([3, 'ERROR claims-lint: unknown flag "--strict"\n']);
    expect(err(["--rules", J, "x.txt"])).toEqual([3, 'ERROR claims-lint: unexpected argument "x.txt"\n']);
    expect(err(["--bogus", "--rules"])).toEqual([3, 'ERROR claims-lint: unknown flag "--bogus"\n']);
  });
  it("a rules file that cannot be read or is invalid is the ERROR of validate, then nothing is run", () => {
    expect(err(["--rules", "tests/no-silent-zero/missing.yaml"])).toEqual([
      3,
      'cannot read rules file "tests/no-silent-zero/missing.yaml": not found\n' +
        'ERROR claims-lint: cannot read rules file "tests/no-silent-zero/missing.yaml": not found\n',
    ]);
    const r = claims(["selftest", "--rules", "tests/invalid/V18.yaml"]);
    expect(r.code).toBe(3);
    expect(r.stdout).toBe(
      'tests/invalid/V18.yaml:13: JD-918: allow "JD-918-A1" masks nothing in its fixture\n' +
        'ERROR claims-lint: tests/invalid/V18.yaml:13: JD-918: allow "JD-918-A1" masks nothing in its fixture\n',
    );
  });
});
