import { spawn, spawnSync } from "node:child_process";
import { chmodSync, linkSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { claims, forbidRules, JANE, RESULT, ROOT, workDir, write } from "./helpers.js";
import { limitMs } from "../speed.js";

const BAD_MD =
  "# Jane Doe\n\nLarkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023\n" +
  "- Mentored five engineers on the platform team.\n\nNative English speaker with conversational Spanish.\n";
const TWO_TXT = "I single-handedly rebuilt it.\nIt was best\u200b-in-class \u{1F600} world-class.\n";

const BAD_MD_OUT = [
  "claims-lint 1.1.0  rules: rules.yaml  (5 approved run, 0 candidate skipped)",
  "file: bad.md  scope: whole file (no markers found)  segments: 4  words: 22",
  "  lines: JD-002 only dated: 1 line",
  'bad.md:3:1: error JD-002 "Larkspur" without "Quillon Talent" in the same line',
  "  message: A Larkspur résumé header names the staffing vendor.",
  '  source:  ledger row "Larkspur Analytics"',
  "  text:    Larkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023",
  'bad.md:4:12: advisory JD-003 upper bound 5 stated without a range in "five engineers"',
  "  message: Mentoring ceiling is five, stated as a range.",
  '  source:  ledger row "Mentoring"',
  "  text:    - Mentored five engineers on the platform team.",
  'bad.md:6:1: allowed JD-004-A1 "Native"',
  "allowed: 1 (JD-004-A1 x1)",
];
const TWO_TXT_OUT = [
  "file: two.txt  scope: whole file (no markers found)  segments: 2  words: 8",
  "  lines: JD-002 only dated: 0 lines",
  'two.txt:1:3: error JD-001 forbidden term "single-handedly"',
  "  message: Superlatives the ledger does not support.",
  '  source:  external "LEDGER.md, section Words she never uses"',
  "  text:    I single-handedly rebuilt it.",
  'two.txt:2:8: error JD-001 forbidden term "best-in-class"',
  "  message: Superlatives the ledger does not support.",
  '  source:  external "LEDGER.md, section Words she never uses"',
  "  text:    It was best<U+200B>-in-class \u{1F600} world-class.",
  'two.txt:2:25: error JD-001 forbidden term "world-class"',
  "  message: Superlatives the ledger does not support.",
  '  source:  external "LEDGER.md, section Words she never uses"',
  "  text:    It was best<U+200B>-in-class \u{1F600} world-class.",
  "allowed: 0",
];

describe("T-OUT-01 the output and its last line", () => {
  it("prints the report of 5.2, two files, with --show-allowed", () => {
    const dir = workDir();
    write(dir, "bad.md", BAD_MD);
    write(dir, "two.txt", TWO_TXT);
    const r = claims(["check", "bad.md", "two.txt", "--rules", "rules.yaml", "--show-allowed"], { dir });
    expect(r.code).toBe(1);
    expect(r.stdout).toBe(
      [
        ...BAD_MD_OUT,
        ...TWO_TXT_OUT,
        "FAIL claims-lint: 4 errors, 1 advisory in 2 of 2 files (5 rules, 1 allowed)",
        "",
      ].join("\n"),
    );
    expect(r.stderr).toBe("");
  });

  it("without --show-allowed the allowed lines are left out, and the count stays", () => {
    const dir = workDir();
    write(dir, "bad.md", BAD_MD);
    const r = claims(["check", "bad.md", "--rules", "rules.yaml"], { dir });
    expect(r.stdout).toBe(
      [
        ...BAD_MD_OUT.filter((l) => !l.includes(": allowed ")),
        "FAIL claims-lint: 1 error, 1 advisory in 1 of 1 files (5 rules, 1 allowed)",
        "",
      ].join("\n"),
    );
  });

  it("a passing run prints the file block and `in 1 file`", () => {
    const dir = workDir();
    write(dir, "ok.txt", "I rebuilt the reporting stack with two colleagues.\n");
    const r = claims(["check", "ok.txt", "--rules", "rules.yaml"], { dir });
    expect(r.code).toBe(0);
    expect(r.stdout).toBe(
      [
        "claims-lint 1.1.0  rules: rules.yaml  (5 approved run, 0 candidate skipped)",
        "file: ok.txt  scope: whole file (no markers found)  segments: 1  words: 8",
        "  lines: JD-002 only dated: 0 lines",
        "allowed: 0",
        "PASS claims-lint: 0 errors, 0 advisory in 1 file (5 rules, 0 allowed)",
        "",
      ].join("\n"),
    );
  });

  it("a control character in a path cannot move the result line", () => {
    const dir = workDir();
    write(dir, "a\nb.txt", "I single-handedly rebuilt it.\n");
    const r = claims(["check", "a\nb.txt", "--rules", "rules.yaml"], { dir });
    expect(r.code).toBe(1);
    expect(r.last).toMatch(RESULT);
    expect(r.stdout).toContain("a\\nb.txt:1:3: error JD-001");
    expect(r.stdout.split("\n").filter((l) => l.startsWith("b.txt")).length).toBe(0);
  });

  it("the result line is the last line for every kind of run", () => {
    const dir = workDir();
    write(dir, "ok.txt", "Fine.\n");
    for (const args of [
      ["check", "ok.txt", "--rules", "rules.yaml"],
      ["check", "ok.txt"],
      ["check", "--rules", "nope.yaml", "ok.txt"],
      ["check", "ok.txt", "--rules", "rules.yaml", "--only", "XX-001"],
      ["check", "nope.txt", "--rules", "rules.yaml"],
    ]) {
      const r = claims(args, { dir, json: false });
      expect(r.last).toMatch(RESULT);
      expect(r.stdout.endsWith("\n")).toBe(true);
    }
  });
});

describe("T-OUT-02 the file header", () => {
  const rules = (dir: string): void => void write(dir, "f.yaml", forbidRules("TT-001", "zzz"));
  it("names the scope and counts segments and words of all regions together", () => {
    const dir = workDir();
    rules(dir);
    write(
      dir,
      "m.md",
      [
        "Quoted text.",
        "<!-- claims-lint: begin -->",
        "One two three. Four five.",
        "<!-- claims-lint: end -->",
        "More quoted.",
        "<!-- claims-lint: begin -->",
        "Six seven.",
        "<!-- claims-lint: end -->",
        "",
      ].join("\n"),
    );
    const r = claims(["check", "m.md", "--rules", "f.yaml"], { dir });
    expect(r.lines[1]).toBe("file: m.md  scope: lines 3-3, 7-7  segments: 3  words: 7");
  });

  it("says whole file with markers ignored, and with front matter excluded", () => {
    const dir = workDir();
    rules(dir);
    write(dir, "m.md", "---\ntitle: x\n---\n<!-- claims-lint: begin -->\nHello there.\n<!-- claims-lint: end -->\n");
    const r = claims(["check", "m.md", "--rules", "f.yaml", "--scope", "whole"], { dir });
    expect(r.lines[1]).toBe(
      "file: m.md  scope: whole file (markers ignored), front matter lines 1-3 excluded  segments: 1  words: 2",
    );
    const auto = claims(["check", "m.md", "--rules", "f.yaml"], { dir });
    expect(auto.lines[1]).toBe("file: m.md  scope: lines 5-5  segments: 1  words: 2");
    write(dir, "n.md", "---\ntitle: x\n---\nHello there.\n");
    expect(claims(["check", "n.md", "--rules", "f.yaml"], { dir }).lines[1]).toBe(
      "file: n.md  scope: whole file (no markers found), front matter lines 1-3 excluded  segments: 1  words: 2",
    );
    write(dir, "w.md", "Hello there.\n");
    expect(claims(["check", "w.md", "--rules", "f.yaml", "--scope", "whole"], { dir }).lines[1]).toBe(
      "file: w.md  scope: whole file  segments: 1  words: 2",
    );
  });

  it("T-SCOPE-08 to T-SCOPE-10, T-LINES-06: the header half", () => {
    const dir = workDir();
    write(dir, "r.txt", "Larkspur Analytics, Engineer\n2019\n2020\n");
    const r = claims(["check", "r.txt", "--rules", "rules.yaml"], { dir });
    expect(r.lines[1]).toContain("scope: whole file (no markers found)");
    expect(r.lines[2]).toBe("  lines: JD-002 only dated: 0 lines");
    write(dir, "d.txt", "Larkspur Analytics, 05/2019 - 03/2023\n");
    expect(claims(["check", "d.txt", "--rules", "rules.yaml"], { dir }).lines[2]).toBe(
      "  lines: JD-002 only dated: 1 line",
    );
  });

  it("a filtered rule is listed with skip, section and a count of zero", () => {
    const dir = workDir();
    write(
      dir,
      "s.yaml",
      forbidRules("TT-001", "zzz", '    lines: { skip: [dated, top_block, { section: "References" }] }'),
    );
    write(dir, "s.txt", "Name\nHello zzz there.\n");
    const r = claims(["check", "s.txt", "--rules", "s.yaml"], { dir });
    expect(r.lines[2]).toMatch(/^  lines: TT-001 skip dated, top_block, section "References": \d+ lines?$/);
  });
});

describe("T-OUT-03 hidden characters are written out", () => {
  it("shows U+200B, U+00A0 and U+0085 in the text: line", () => {
    const dir = workDir();
    write(dir, "h.txt", "A\u00a0single-handedly\u200b done\u0085.\n");
    const r = claims(["check", "h.txt", "--rules", "rules.yaml"], { dir });
    expect(r.stdout).toContain("  text:    A<U+00A0>single-handedly<U+200B> done<U+0085>.\n");
  });

  it("cuts a long line to 160 characters, starting at most 40 before the finding", () => {
    const dir = workDir();
    write(dir, "l.txt", `${"x ".repeat(100)}single-handedly${" y".repeat(100)}\n`);
    const r = claims(["check", "l.txt", "--rules", "rules.yaml"], { dir });
    const text = r.lines.find((l) => l.startsWith("  text:"));
    const shown = (text ?? "").slice("  text:    ".length);
    expect(shown.startsWith("...")).toBe(true);
    expect(shown.endsWith("...")).toBe(true);
    expect(shown.length).toBe(160 + 6);
    expect(shown.slice(3).indexOf("single-handedly")).toBe(40);
  });
});

describe("T-OUT-04 duplicates", () => {
  it("two overlapping matches of one rule are one finding", () => {
    const dir = workDir();
    write(
      dir,
      "o.yaml",
      forbidRules("TT-001", "world class").replace(
        'terms: ["world class"]',
        'terms: ["world class", "world class team"]',
      ),
    );
    write(dir, "o.txt", "A world class team.\n");
    const r = claims(["check", "o.txt", "--rules", "o.yaml"], { dir });
    expect(r.lines.filter((l) => l.startsWith("o.txt:"))).toEqual([
      'o.txt:1:3: error TT-001 forbidden term "world class team"',
    ]);
  });

  it("two rules on the same text are two findings, sorted by file, line, column, rule", () => {
    const dir = workDir();
    write(dir, "a.txt", "We are world-class.\nI single-handedly did it.\n");
    write(dir, "b.txt", "world-class\n");
    const r = claims(["check", "b.txt", "a.txt", "--rules", "rules.yaml"], { dir });
    const found = r.lines.filter((l) => /^[ab]\.txt:/.test(l)).map((l) => l.split(" ")[0]);
    expect(found).toEqual(["b.txt:1:1:", "a.txt:1:8:", "a.txt:2:3:"]);
  });
});

describe("T-OUT-05 the same bytes twice, and no absolute path", () => {
  it("two runs print and write the same bytes; no path is absolute", () => {
    const dir = workDir();
    write(dir, "bad.md", BAD_MD);
    write(dir, "two.txt", TWO_TXT);
    const args = ["check", "bad.md", "./two.txt", "missing.txt", "--rules", "rules.yaml", "--show-allowed"];
    const a = claims([...args, "--json", "one.json"], { dir });
    const b = claims([...args, "--json", "two.json"], { dir });
    expect(a.stdout).toBe(b.stdout);
    expect(readFileSync(join(dir, "one.json"), "utf8")).toBe(readFileSync(join(dir, "two.json"), "utf8"));
    for (const text of [a.stdout, readFileSync(join(dir, "one.json"), "utf8")]) {
      expect(text).not.toContain(dir);
      expect(text).not.toContain(ROOT);
      expect(text).not.toContain(homedir());
    }
    expect(a.stdout).toContain("./two.txt:1:3: error");
  });
});

describe("T-OUT-06 the JSON report validates against the schema", () => {
  it("keeps the shape of 5.4 for a failing run with an allowed occurrence and a filter", () => {
    const dir = workDir();
    write(dir, "bad.md", BAD_MD);
    const r = claims(["check", "bad.md", "--rules", "rules.yaml"], { dir });
    const j = r.json as Record<string, unknown>;
    expect(Object.keys(j)).toEqual(["tool", "version", "rules_file", "result", "exit_code", "counts", "files", "errors"]);
    expect(j["counts"]).toEqual({
      errors: 1,
      advisories: 1,
      allowed: 1,
      files: 1,
      files_failed: 1,
      rules_run: 5,
      rules_candidate_skipped: 0,
      rules_retired_skipped: 0,
    });
    const files = j["files"] as Record<string, unknown>[];
    expect(files[0]?.["findings"]).toEqual([
      {
        rule: "JD-002",
        severity: "error",
        line: 3,
        col: 1,
        end_line: 3,
        end_col: 9,
        reason: 'JD-002 "Larkspur" without "Quillon Talent" in the same line',
        message: "A Larkspur résumé header names the staffing vendor.",
        source: { kind: "ledger_row", row: "Larkspur Analytics" },
      },
      {
        rule: "JD-003",
        severity: "advisory",
        line: 4,
        col: 12,
        end_line: 4,
        end_col: 26,
        reason: 'JD-003 upper bound 5 stated without a range in "five engineers"',
        message: "Mentoring ceiling is five, stated as a range.",
        source: { kind: "ledger_row", row: "Mentoring" },
      },
    ]);
    expect(files[0]?.["allowed"]).toEqual([{ allow_id: "JD-004-A1", rule: "JD-004", line: 6, col: 1 }]);
  });

  it("is written for an ERROR run, with the messages in errors", () => {
    const dir = workDir();
    write(dir, "ok.txt", "Fine.\n");
    const r = claims(["check", "ok.txt", "gone.txt", "--rules", "rules.yaml"], { dir });
    expect(r.code).toBe(3);
    expect((r.json as Record<string, unknown>)["errors"]).toEqual(['cannot read "gone.txt": not found']);
    expect((r.json as Record<string, unknown>)["result"]).toBe("ERROR");
  });

  it("is not written when the arguments or the rules file are invalid", () => {
    const dir = workDir();
    write(dir, "ok.txt", "Fine.\n");
    for (const args of [
      ["check", "ok.txt", "--rules", "rules.yaml", "--scope", "nope", "--json", "x.json"],
      ["check", "ok.txt", "--rules", "gone.yaml", "--json", "y.json"],
    ]) {
      const r = claims(args, { dir, json: false });
      expect(r.code).toBe(3);
    }
    expect(readdirSync(dir).filter((f) => f.endsWith("x.json") || f.endsWith("y.json"))).toEqual([]);
  });
});

describe("T-EXIT-01 to T-EXIT-03 exit codes 0, 1 and 3", () => {
  it("T-EXIT-01: no findings is 0", () => {
    const dir = workDir();
    write(dir, "ok.txt", "Fine.\n");
    expect(claims(["check", "ok.txt", "--rules", "rules.yaml"], { dir }).code).toBe(0);
  });
  it("T-EXIT-02: an error finding is 1", () => {
    const dir = workDir();
    write(dir, "bad.txt", "single-handedly\n");
    const r = claims(["check", "bad.txt", "--rules", "rules.yaml"], { dir });
    expect(r.code).toBe(1);
    expect(r.last).toBe("FAIL claims-lint: 1 error, 0 advisory in 1 of 1 files (5 rules, 0 allowed)");
  });
  it("T-EXIT-03: an ERROR condition is 3", () => {
    const dir = workDir();
    expect(claims(["check", "gone.txt", "--rules", "rules.yaml"], { dir }).code).toBe(3);
  });
});

describe("T-EXIT-04 ERROR outranks FAIL, and findings are still printed", () => {
  const files: Record<string, (d: string) => void> = {
    pass: (d) => void write(d, "pass.txt", "Fine.\n"),
    fail: (d) => void write(d, "fail.txt", "single-handedly\n"),
    gone: () => undefined,
  };
  const names = ["pass.txt", "fail.txt", "gone.txt"];
  const orders = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ];
  for (const order of orders) {
    const given = order.map((i) => names[i] as string);
    it(`passing, failing and unreadable files in the order ${given.join(" ")}`, () => {
      const dir = workDir();
      for (const f of Object.values(files)) f(dir);
      const r = claims(["check", ...given, "--rules", "rules.yaml"], { dir });
      expect(r.code).toBe(3);
      expect(r.last).toBe('ERROR claims-lint: cannot read "gone.txt": not found');
      expect(r.stdout).toContain('fail.txt:1:1: error JD-001 forbidden term "single-handedly"');
      expect(r.stdout).toContain("file: pass.txt");
      expect(r.stdout).toContain('cannot read "gone.txt": not found\n');
      // The files stand in the order given.
      const at = given.map((n) => r.stdout.indexOf(n === "gone.txt" ? 'cannot read "gone.txt"' : `file: ${n}`));
      expect([...at].sort((x, y) => x - y)).toEqual(at);
      const j = r.json as { counts: Record<string, number> };
      expect(j.counts["errors"]).toBe(1);
      expect(j.counts["files"]).toBe(3);
      expect(j.counts["files_failed"]).toBe(2);
    });
  }

  it("every ERROR counts: two bad files give `+1 more error`", () => {
    const dir = workDir();
    write(dir, "ok.txt", "Fine.\n");
    const r = claims(["check", "gone.txt", "ok.txt", "x.pdf", "--rules", "rules.yaml"], { dir });
    expect(r.last).toBe('ERROR claims-lint: cannot read "gone.txt": not found (+1 more error)');
    expect(r.stdout).toContain('"x.pdf": unsupported format ".pdf"; convert to .txt or .md first\n');
  });
});

describe("T-EXIT-05 unknown flags and missing arguments are 3, never 2", () => {
  const rules = ["--rules", "rules.yaml"];
  const cases: [string[], string][] = [
    [["check", "ok.txt", ...rules, "--bogus"], 'ERROR claims-lint: unknown flag "--bogus"'],
    [["check", "--bogus", "ok.txt", ...rules], 'ERROR claims-lint: unknown flag "--bogus"'],
    [["check", "ok.txt", "--bogus", ...rules], 'ERROR claims-lint: unknown flag "--bogus"'],
    [["check", "ok.txt", "--rules=rules.yaml"], 'ERROR claims-lint: unknown flag "--rules=rules.yaml"'],
    [["check", "ok.txt", ...rules, "--ledger", "x"], 'ERROR claims-lint: unknown flag "--ledger"'],
    [["check", "ok.txt", ...rules, "--mutate"], 'ERROR claims-lint: unknown flag "--mutate"'],
    [["check", "ok.txt"], "ERROR claims-lint: check needs --rules FILE"],
    [["check", "ok.txt", "--rules"], "ERROR claims-lint: check needs --rules FILE"],
    [["check", "ok.txt", "--rules", ""], "ERROR claims-lint: check needs --rules FILE"],
    [["check", "ok.txt", ...rules, "--rules", "rules.yaml"], "ERROR claims-lint: check takes one --rules FILE"],
    [["check", "ok.txt", ...rules, "--scope"], "ERROR claims-lint: check needs --scope auto|markers|whole"],
    [["check", "ok.txt", ...rules, "--scope", ""], "ERROR claims-lint: check needs --scope auto|markers|whole"],
    [["check", "ok.txt", ...rules, "--scope", "auto", "--scope", "auto"], "ERROR claims-lint: check takes one --scope auto|markers|whole"],
    [["check", "ok.txt", ...rules, "--scope=whole"], 'ERROR claims-lint: unknown flag "--scope=whole"'],
    [["check", "ok.txt", ...rules, "--scope", "everything"], "ERROR claims-lint: --scope must be auto, markers or whole"],
    [["check", "ok.txt", ...rules, "--scope", "-x"], "ERROR claims-lint: --scope must be auto, markers or whole"],
    [["check", "ok.txt", ...rules, "--stdin-format"], "ERROR claims-lint: check needs --stdin-format txt|md"],
    [["check", "ok.txt", ...rules, "--stdin-format", ""], "ERROR claims-lint: check needs --stdin-format txt|md"],
    [["check", "ok.txt", ...rules, "--stdin-format", "md", "--stdin-format", "md"], "ERROR claims-lint: check takes one --stdin-format txt|md"],
    [["check", "ok.txt", ...rules, "--stdin-format=md"], 'ERROR claims-lint: unknown flag "--stdin-format=md"'],
    [["check", "ok.txt", ...rules, "--stdin-format", "pdf"], "ERROR claims-lint: --stdin-format must be txt or md"],
    [["check", "ok.txt", ...rules, "--only"], "ERROR claims-lint: check needs --only ID,..."],
    [["check", "ok.txt", ...rules, "--only", ""], "ERROR claims-lint: check needs --only ID,..."],
    [["check", "ok.txt", ...rules, "--only", "JD-001", "--only", "JD-001"], "ERROR claims-lint: check takes one --only ID,..."],
    [["check", "ok.txt", ...rules, "--only=JD-001"], 'ERROR claims-lint: unknown flag "--only=JD-001"'],
    [["check", "ok.txt", ...rules, "--json"], "ERROR claims-lint: check needs --json PATH"],
    [["check", "ok.txt", ...rules, "--json", ""], "ERROR claims-lint: check needs --json PATH"],
    [["check", "ok.txt", ...rules, "--json", "a.json", "--json", "b.json"], "ERROR claims-lint: check takes one --json PATH"],
    [["check", "ok.txt", ...rules, "--json=a.json"], 'ERROR claims-lint: unknown flag "--json=a.json"'],
    [["check", "ok.txt", ...rules, "-", "-"], "ERROR claims-lint: check takes one -"],
    [["check", "ok.txt", ...rules, "--scope", "whole", "--require-markers"], "ERROR claims-lint: --require-markers cannot be used with --scope whole"],
    // The first problem, left to right.
    [["check", "--bogus", "--scope", "x"], 'ERROR claims-lint: unknown flag "--bogus"'],
    [["check", "--scope", "x", "--bogus"], "ERROR claims-lint: --scope must be auto, markers or whole"],
    [["check", "--rules", "rules.yaml", "--rules"], "ERROR claims-lint: check takes one --rules FILE"],
  ];
  it.each(cases)("check %j", (args, last) => {
    const dir = workDir();
    write(dir, "ok.txt", "Fine.\n");
    const r = claims(args, { dir, json: false });
    expect(r.code).toBe(3);
    expect(r.stdout).toBe(`${last}\n`);
  });

  it("a value that starts with - is the value", () => {
    const dir = workDir();
    write(dir, "ok.txt", "Fine.\n");
    const r = claims(["check", "ok.txt", "--rules", "-rules.yaml"], { dir, json: false });
    expect(r.stdout).toBe(
      'cannot read rules file "-rules.yaml": not found\nERROR claims-lint: cannot read rules file "-rules.yaml": not found\n',
    );
    const o = claims(["check", "ok.txt", "--rules", "rules.yaml", "--only", "-X"], { dir, json: false });
    expect(o.stdout).toBe('ERROR claims-lint: --only matched no rules\n');
    const j = claims(["check", "ok.txt", "--rules", "rules.yaml", "--json", "-out.json"], { dir, json: false });
    expect(j.code).toBe(0);
    expect(readdirSync(dir)).toContain("-out.json");
  });

  it("validate keeps its messages", () => {
    const r = claims(["validate", "--rules"], { json: false });
    expect(r.stdout).toBe("ERROR claims-lint: validate needs --rules FILE\n");
    const t = claims(["validate", "--rules", JANE, "--rules", JANE], { json: false });
    expect(t.stdout).toBe("ERROR claims-lint: validate takes one --rules FILE\n");
  });
});

describe("T-EXIT-06 an injected fault is 3", () => {
  it("T-ADV-13: a crash exits 3 with an internal error, never 1", () => {
    const dir = workDir();
    write(dir, "ok.txt", "Fine.\n");
    const r = claims(["check", "ok.txt", "--rules", "rules.yaml"], { dir, env: { CLAIMS_LINT_TEST_FAULT: "1" } });
    expect(r.code).toBe(3);
    expect(r.stdout).toBe("ERROR claims-lint: internal error: test fault\n");
  });
});

describe("T-EXIT-07 --strict", () => {
  it("turns an advisory finding into 1, and the line says FAIL", () => {
    const dir = workDir();
    write(dir, "adv.txt", "Mentored five engineers.\n");
    const plain = claims(["check", "adv.txt", "--rules", "rules.yaml"], { dir });
    expect(plain.code).toBe(0);
    expect(plain.last).toBe("PASS claims-lint: 0 errors, 1 advisory in 1 file (5 rules, 0 allowed)");
    const strict = claims(["check", "adv.txt", "--rules", "rules.yaml", "--strict"], { dir });
    expect(strict.code).toBe(1);
    expect(strict.last).toBe("FAIL claims-lint: 0 errors, 1 advisory in 1 of 1 files (5 rules, 0 allowed)");
    expect((strict.json as { counts: Record<string, number> }).counts["files_failed"]).toBe(1);
  });
  it("does not change an ERROR run", () => {
    const dir = workDir();
    const r = claims(["check", "gone.txt", "--rules", "rules.yaml", "--strict"], { dir });
    expect(r.code).toBe(3);
  });
});

describe("T-EXIT-08 an advisory-only run is 0", () => {
  it("prints the advisory finding and exits 0", () => {
    const dir = workDir();
    write(dir, "adv.txt", "Mentored five engineers.\n");
    const r = claims(["check", "adv.txt", "--rules", "rules.yaml"], { dir });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("adv.txt:1:10: advisory JD-003 upper bound 5 stated without a range");
    expect(r.last.startsWith("PASS claims-lint:")).toBe(true);
  });
});

describe("--only, --split-lines, standard input and the other stops", () => {
  it("--only runs the rules named and says so in the header and the count", () => {
    const dir = workDir();
    write(dir, "t.txt", "single-handedly and world-class\n");
    const r = claims(["check", "t.txt", "--rules", "rules.yaml", "--only", "JD-001,JD-002"], { dir });
    expect(r.lines[0]).toBe("claims-lint 1.1.0  rules: rules.yaml  (2 of 5 approved run, 0 candidate skipped)");
    expect(r.last).toBe("FAIL claims-lint: 2 errors, 0 advisory in 1 of 1 files (2 rules, 0 allowed)");
    const none = claims(["check", "t.txt", "--rules", "rules.yaml", "--only", "JD-001,NOPE"], { dir });
    expect(none.stdout).toBe('ERROR claims-lint: --only matched no rule "NOPE"\n');
    expect(none.json).toBeDefined();
  });

  it("an ID of a candidate rule is not one the command runs", () => {
    const dir = workDir();
    write(dir, "t.txt", "Fine.\n");
    write(dir, "c.yaml", readFileSync(join(ROOT, "tests/no-silent-zero/candidate-only.yaml"), "utf8"));
    const r = claims(["check", "t.txt", "--rules", "c.yaml"], { dir });
    expect(r.stdout).toBe('ERROR claims-lint: no approved rules in "c.yaml" (1 candidate)\n');
  });

  it("T-NSZ-09: no input files, and an empty stdin", () => {
    const dir = workDir();
    expect(claims(["check", "--rules", "rules.yaml"], { dir }).stdout).toBe("ERROR claims-lint: no input files\n");
    const e = claims(["check", "-", "--rules", "rules.yaml"], { dir, input: "  \n\t\n" });
    expect(e.stdout).toBe("claims-lint 1.1.0  rules: rules.yaml  (5 approved run, 0 candidate skipped)\nstdin is empty\nERROR claims-lint: stdin is empty\n");
    expect(e.code).toBe(3);
    const none = claims(["check", "-", "--rules", "rules.yaml"], { dir, input: "" });
    expect(none.last).toBe("ERROR claims-lint: stdin is empty");
  });

  it("T-ADV-09: Markdown on stdin is plain text unless --stdin-format md says otherwise", () => {
    const dir = workDir();
    const plain = claims(["check", "-", "--rules", "rules.yaml"], { dir, input: "**single**-handedly\n" });
    expect(plain.code).toBe(0);
    const md = claims(["check", "-", "--rules", "rules.yaml", "--stdin-format", "md"], { dir, input: "**single**-handedly\n" });
    expect(md.code).toBe(1);
    expect(md.stdout).toContain('-:1:3: error JD-001 forbidden term "single-handedly"');
  });

  it("--split-lines makes a line break end a segment", () => {
    const dir = workDir();
    write(dir, "n.txt", "Mentored nine\nengineers on the team.\n");
    expect(claims(["check", "n.txt", "--rules", "rules.yaml"], { dir }).code).toBe(1);
    expect(claims(["check", "n.txt", "--rules", "rules.yaml", "--split-lines"], { dir }).code).toBe(0);
  });

  it("a rules file that is invalid prints every message, as validate does", () => {
    const r = claims(["check", "x.txt", "--rules", "tests/invalid/V01.yaml"], { json: false });
    expect(r.code).toBe(3);
    expect(r.stdout).toBe(
      'tests/invalid/V01.yaml:1: unsupported schema "claims-lint/v0"; expected "claims-lint/v1"\n' +
        'ERROR claims-lint: tests/invalid/V01.yaml:1: unsupported schema "claims-lint/v0"; expected "claims-lint/v1"\n',
    );
  });

  it("a retired rule is not run, and the header says how many were skipped", () => {
    const dir = workDir();
    write(dir, "t.txt", "single-handedly\n");
    const yaml = readFileSync(join(dir, "rules.yaml"), "utf8").replace(
      /(- id: JD-001\n(?:.*\n)*?\s+status: )approved/,
      "$1retired",
    );
    write(dir, "ret.yaml", yaml);
    const r = claims(["check", "t.txt", "--rules", "ret.yaml"], { dir });
    expect(r.lines[0]).toBe(
      "claims-lint 1.1.0  rules: ret.yaml  (4 approved run, 0 candidate skipped, 1 retired skipped)",
    );
    expect(r.code).toBe(0);
  });
});

describe("T-NSZ every row that check meets", () => {
  it("T-NSZ-04, 05, 06, 07, 08, 11: one line per file or region, and every region is named", () => {
    const dir = workDir();
    write(dir, "empty.txt", "");
    write(dir, "ws.md", " \n\t\n");
    write(dir, "zw.txt", "\u200b\u200b\n");
    write(dir, "regions.md", "<!-- claims-lint: begin -->\n<!-- claims-lint: end -->\nx\n<!-- claims-lint: begin -->\n\n<!-- claims-lint: end -->\n<!-- claims-lint: begin -->\n<!-- c -->\n<!-- claims-lint: end -->\n");
    write(dir, "fm.md", "---\ntitle: x\n---\n");
    write(dir, "bin.txt", Buffer.from([0x61, 0x00, 0x62]));
    write(dir, "UP.TXT", "single-handedly\n");
    write(dir, "noext", "x\n");
    const r = claims(
      ["check", "empty.txt", "ws.md", "zw.txt", "regions.md", "fm.md", "bin.txt", "UP.TXT", "noext", "--rules", "rules.yaml"],
      { dir },
    );
    expect(r.code).toBe(3);
    const msgs = (r.json as { errors: string[] }).errors;
    expect(msgs).toEqual([
      '"empty.txt": no text to check',
      '"ws.md": no text to check',
      '"zw.txt": checked region is empty (lines 1-1)',
      '"regions.md": checked region is empty (lines 1-2)',
      '"regions.md": checked region is empty (lines 5-5)',
      '"regions.md": checked region is empty (lines 8-8)',
      '"fm.md": checked region is empty (lines 1-3)',
      '"bin.txt": not valid UTF-8 text at byte 1',
      '"noext": unsupported format ""; convert to .txt or .md first',
    ]);
    expect(r.last).toBe('ERROR claims-lint: "empty.txt": no text to check (+8 more errors)');
    // The file that was readable is still judged, whatever case its extension has.
    expect(r.stdout).toContain('UP.TXT:1:1: error JD-001 forbidden term "single-handedly"');
  });

  it("T-NSZ-05: every region that is empty is reported, and the others are still judged", () => {
    const dir = workDir();
    write(
      dir,
      "r.md",
      "<!-- claims-lint: begin -->\n<!-- claims-lint: end -->\n<!-- claims-lint: begin -->\nsingle-handedly\n<!-- claims-lint: end -->\n",
    );
    const r = claims(["check", "r.md", "--rules", "rules.yaml"], { dir });
    expect(r.code).toBe(3);
    expect(r.stdout).toContain('"r.md": checked region is empty (lines 1-2)\n');
    expect(r.stdout).toContain("file: r.md  scope: lines 4-4");
    expect(r.stdout).toContain('r.md:4:1: error JD-001');
  });

  it("T-ADV-14: a region holding only an HTML comment and an empty image is NSZ-05", () => {
    const dir = workDir();
    write(dir, "c.md", "<!-- claims-lint: begin -->\n<!-- just a note -->\n\n![](pic.png)\n<!-- claims-lint: end -->\n");
    const r = claims(["check", "c.md", "--rules", "rules.yaml"], { dir });
    expect(r.last).toBe('ERROR claims-lint: "c.md": checked region is empty (lines 2-4)');
  });

  it("T-NSZ-11, T-ADV-11, T-ADV-16: the first marker problem, with its line", () => {
    const dir = workDir();
    write(dir, "inline.md", "<!-- claims-lint: begin -->\nText <!-- claims-lint: end --> single-handedly\n<!-- claims-lint: end -->\n");
    write(dir, "code.md", "<!-- claims-lint: begin -->\n```\n<!-- claims-lint: end -->\n```\n<!-- claims-lint: end -->\n");
    write(dir, "open.md", "<!-- claims-lint: begin -->\nsingle-handedly\n");
    write(dir, "typo.md", "<!-- Claims-Lint: begin -->\nx\n");
    const r = claims(["check", "inline.md", "code.md", "open.md", "typo.md", "--rules", "rules.yaml"], { dir });
    expect((r.json as { errors: string[] }).errors).toEqual([
      '"inline.md":2: marker must be alone on its line',
      '"code.md":3: marker inside a code block',
      '"open.md":1: begin without end',
      '"typo.md":1: unknown marker; expected "claims-lint: begin" or "claims-lint: end"',
    ]);
  });

  it("T-NSZ-16: a directory and a file that cannot be read give the reason", () => {
    const dir = workDir();
    mkdirSync(join(dir, "folder.txt"));
    write(dir, "locked.txt", "x\n");
    chmodSync(join(dir, "locked.txt"), 0o000);
    const r = claims(["check", "folder.txt", "locked.txt", "--rules", "rules.yaml"], { dir });
    chmodSync(join(dir, "locked.txt"), 0o600);
    const errors = (r.json as { errors: string[] }).errors;
    expect(errors[0]).toBe('cannot read "folder.txt": is a directory');
    // A process that runs as root can read the file; anyone else gets permission denied.
    if (process.getuid?.() !== 0) expect(errors[1]).toBe('cannot read "locked.txt": permission denied');
  });

  it("T-NSZ-17: a JSON report that cannot be written is an ERROR, and the findings are printed", () => {
    const dir = workDir();
    write(dir, "bad.txt", "single-handedly\n");
    mkdirSync(join(dir, "adir"));
    for (const [target, reason] of [
      ["no/such/report.json", "not found"],
      ["adir", "is a directory"],
    ] as const) {
      const r = claims(["check", "bad.txt", "--rules", "rules.yaml", "--json", target], { dir });
      expect(r.code).toBe(3);
      expect(r.last).toBe(`ERROR claims-lint: cannot write "${target}": ${reason}`);
      expect(r.stdout).toContain("bad.txt:1:1: error JD-001");
    }
  });

  it("T-NSZ-10: --only with an empty ID in the list matches no rule", () => {
    const dir = workDir();
    write(dir, "t.txt", "Fine.\n");
    const r = claims(["check", "t.txt", "--rules", "rules.yaml", "--only", "JD-001,"], { dir });
    expect(r.last).toBe('ERROR claims-lint: --only matched no rule ""');
  });
});

describe("--json never overwrites what the run reads", () => {
  it("refuses the rules file and an input file, also through ./ and a symbolic link", () => {
    const dir = workDir();
    write(dir, "in.txt", "Fine.\n");
    symlinkSync("rules.yaml", join(dir, "link-to-rules.json"));
    symlinkSync("in.txt", join(dir, "link-to-input.json"));
    linkSync(join(dir, "in.txt"), join(dir, "hard.json"));
    const before = {
      rules: readFileSync(join(dir, "rules.yaml")),
      input: readFileSync(join(dir, "in.txt")),
    };
    const cases: [string, string][] = [
      ["rules.yaml", "rules.yaml"],
      ["./rules.yaml", "./rules.yaml"],
      ["in.txt", "in.txt"],
      ["./in.txt", "./in.txt"],
      ["sub/../in.txt", "sub/../in.txt"],
      ["link-to-rules.json", "link-to-rules.json"],
      ["link-to-input.json", "link-to-input.json"],
      ["hard.json", "hard.json"],
    ];
    mkdirSync(join(dir, "sub"));
    for (const [target, shown] of cases) {
      const r = claims(["check", "in.txt", "--rules", "rules.yaml", "--json", target], { dir });
      expect(r.code).toBe(3);
      expect(r.stdout).toBe(`ERROR claims-lint: --json would overwrite "${shown}"\n`);
    }
    expect(readFileSync(join(dir, "rules.yaml"))).toEqual(before.rules);
    expect(readFileSync(join(dir, "in.txt"))).toEqual(before.input);
  });

  it("refuses it before the rules file is read, so even an invalid rules file is not touched", () => {
    const dir = workDir();
    write(dir, "bad.yaml", "not: [valid\n");
    const r = claims(["check", "x.txt", "--rules", "bad.yaml", "--json", "bad.yaml"], { dir });
    expect(r.stdout).toBe('ERROR claims-lint: --json would overwrite "bad.yaml"\n');
    expect(readFileSync(join(dir, "bad.yaml"), "utf8")).toBe("not: [valid\n");
  });
  it("an input file that does not exist is not created by --json under another spelling", () => {
    const dir = workDir();
    const r = claims(["check", "gone.txt", "--rules", "rules.yaml", "--json", "./gone.txt"], { dir });
    expect([r.code, r.stdout]).toEqual([3, 'ERROR claims-lint: --json would overwrite "./gone.txt"\n']);
    expect(readdirSync(dir)).toEqual(["rules.yaml"]);
  });

  it("writes to another path, and a standard input run may name any path", () => {
    const dir = workDir();
    const r = claims(["check", "-", "--rules", "rules.yaml", "--json", "out.json"], { dir, input: "Fine.\n" });
    expect(r.code).toBe(0);
    expect(JSON.parse(readFileSync(join(dir, "out.json"), "utf8")).result).toBe("PASS");
  });
});

describe("closed stdout", () => {
  it("a reader that closes the pipe early changes neither the exit code nor stderr", async () => {
    const dir = workDir();
    write(dir, "many.txt", "world-class ".repeat(20_000));
    const p = spawn("node", [join(ROOT, "dist/cli.js"), "check", "many.txt", "--rules", "rules.yaml"], { cwd: dir });
    let err = "";
    p.stderr.on("data", (d: Buffer) => (err += d.toString()));
    p.stdout.once("data", () => p.stdout.destroy());
    const code = await new Promise((done) => p.on("close", done));
    expect([code, err]).toEqual([1, ""]);
  }, 30_000);

  it("`check ... | head -1` ends quickly, with no stack trace and the first line only", () => {
    const dir = workDir();
    write(dir, "many.txt", "single-handedly ".repeat(5000) + "\n");
    const r = claims(
      ["check", "many.txt", "--rules", "rules.yaml"],
      { dir, json: false },
    );
    expect(r.lines.length).toBeGreaterThan(1000);
    // A shell pipeline: the reader exits after one line.
    const p = spawnSync(
      "sh",
      ["-c", `node "${join(ROOT, "dist/cli.js")}" check many.txt --rules rules.yaml 2>err.txt | head -1`],
      { cwd: dir, encoding: "utf8", timeout: 20000 },
    );
    expect(p.status).toBe(0);
    expect(p.stdout).toContain("claims-lint 1.1.0");
    expect(readFileSync(join(dir, "err.txt"), "utf8")).toBe("");
  });
});

describe("worst cases", () => {
  it("20,000 findings on one line take under 10 seconds, and every one is printed", () => {
    const dir = workDir();
    write(dir, "line.txt", "single-handedly ".repeat(20000) + "\n");
    const t0 = Date.now();
    const r = claims(["check", "line.txt", "--rules", "rules.yaml"], { dir });
    expect(Date.now() - t0).toBeLessThan(limitMs(10000));
    expect(r.code).toBe(1);
    expect(r.last).toBe("FAIL claims-lint: 20000 errors, 0 advisory in 1 of 1 files (5 rules, 0 allowed)");
    expect(r.lines.filter((l) => l.startsWith("line.txt:1:")).length).toBe(20000);
    expect(r.lines.filter((l) => l.startsWith("line.txt:1:"))[19999]).toBe(
      'line.txt:1:319985: error JD-001 forbidden term "single-handedly"',
    );
  }, 30000);

  it("T-ADV-10: 1 MB of .txt with Jane Doe's rules completes in under 60 seconds", () => {
    const dir = workDir();
    const cycle = [
      "Larkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023",
      "- Mentored nine engineers on the platform team.",
      "Native English speaker with conversational Spanish and a world-class data team.",
      "",
      "I led a team of twelve people; fluent in Spanish. Quillon Talent placed me.",
    ];
    let text = "";
    for (let i = 0; text.length < 1_000_000; i++) text += `${cycle[i % cycle.length]}\n`;
    write(dir, "big.txt", text);
    const t0 = Date.now();
    const r = claims(["check", "big.txt", "--rules", "rules.yaml"], { dir });
    expect(Date.now() - t0).toBeLessThan(60000);
    expect(r.code).toBe(1);
    expect(r.last).toMatch(/^FAIL claims-lint: \d+ errors, \d+ advisory in 1 of 1 files \(5 rules, \d+ allowed\)$/);
  }, 90000);
});

describe("T-MD-02 (A-F1), T-NSZ-05 (A-F21), T-NSZ-19 (A-F25): the review's own commands", () => {
  const md = (input: string, rules = "rules.yaml") => {
    const dir = workDir();
    return claims(["check", "--rules", rules, "--stdin-format", "md", "-"], { dir, input });
  };

  it("T-MD-02 (A-F1): [world](x)-class holds the term, at column 2", () => {
    const r = md("[world](x)-class");
    expect(r.code).toBe(1);
    expect(r.lines).toContain('-:1:2: error JD-001 forbidden term "world-class"');
    expect(r.stdout).toContain("segments: 2  words: 2");
  });

  it("T-NSZ-05 (A-F21): a region of punctuation is ERROR, and the header does not list it as judged", () => {
    const r = md("...");
    expect(r.code).toBe(3);
    expect(r.last).toBe('ERROR claims-lint: "-": checked region has no words (lines 1-1)');
    expect(r.stdout).not.toContain("segments:");
  });

  it("T-NSZ-19 (A-F25): 101 quotations deep is ERROR at once; 100 is read", () => {
    const t0 = Date.now();
    const r = md(">".repeat(199989) + "world-class\n");
    expect(Date.now() - t0).toBeLessThan(limitMs(5000));
    expect(r.code).toBe(3);
    expect(r.last).toBe('ERROR claims-lint: "-":1: quotations or lists nested more than 100 deep');
    const ok = md(">".repeat(100) + " world-class\n");
    expect(ok.code).toBe(1);
    expect(ok.lines).toContain('-:1:102: error JD-001 forbidden term "world-class"');
  });

  it("T-SCOPE-07 (A-F5): HTML above a region does not hide a fence that holds its end marker", () => {
    const r = md("<div>\n<!-- claims-lint: begin -->\n~~~\ntext\n<!-- claims-lint: end -->\nworld-class\n~~~");
    expect(r.code).toBe(3);
    expect(r.last).toBe('ERROR claims-lint: "-":5: marker inside a code block');
  });
});
