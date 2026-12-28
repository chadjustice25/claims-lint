import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { CLI, checkReport } from "./helpers.js";

// Each case is NAME.expected (the command, its exit code and its last line, which
// scripts/expect-all.sh reads too) and NAME.out (the whole of stdout). After a
// change that is meant to alter the output, write the .out files again and read
// the difference before committing it.
const DIRS = ["tests/golden", "tests/adversarial"];
const names = (dir: string, end: string): string[] =>
  readdirSync(dir).filter((f) => f.endsWith(end)).map((f) => f.slice(0, -end.length)).sort();
const field = (text: string, key: string): string => {
  const line = text.split("\n").find((l) => l.startsWith(`${key}: `));
  if (line === undefined) throw new Error(`no ${key} line`);
  return line.slice(key.length + 2);
};

/** The report of a run: valid, and the same result, exit code and counts as the printed result line. */
function agrees(path: string, status: number | null, stdout: string): void {
  const last = stdout.trimEnd().split("\n").pop() ?? "";
  if (!existsSync(path)) {
    // No report is written when the arguments or the rules file are invalid (DESIGN.md 5.4).
    expect([status, last.split(" ")[0]]).toEqual([3, "ERROR"]);
    return;
  }
  const run = { code: status, stdout, stderr: "", lines: [], last };
  const doc = checkReport(path, run) as {
    result: string;
    counts: Record<string, number>;
    errors: string[];
    files: unknown[];
  };
  expect(doc.result).toBe(last.split(" ")[0]);
  if (doc.result === "ERROR") {
    expect(doc.errors.length).toBeGreaterThan(0);
    expect(last).toContain(`ERROR claims-lint: ${doc.errors[0] as string}`);
    return;
  }
  const m = /^(?:PASS|FAIL) claims-lint: (\d+) errors?, (\d+) advisory in (?:(\d+) of )?(\d+) files? \((\d+) rules?, (\d+) allowed\)$/.exec(last);
  expect(m).not.toBeNull();
  const [, errors, advisories, failed, files, rules, allowed] = (m as RegExpExecArray).map(Number);
  expect(doc.counts).toMatchObject({ errors, advisories, files, rules_run: rules, allowed });
  if (failed !== undefined && !Number.isNaN(failed)) expect(doc.counts["files_failed"]).toBe(failed);
  else expect(doc.counts["files_failed"]).toBe(0);
  expect(doc.errors).toEqual([]);
  expect(doc.files).toHaveLength(files as number);
}

describe.each(DIRS)("T-OUT-01 the whole output of every case in %s", (dir) => {
  it("has an .out file for each .expected file, and no other", () => {
    expect(names(dir, ".out")).toEqual(names(dir, ".expected"));
  });

  it.each(names(dir, ".expected"))("%s", (name) => {
    const expected = readFileSync(`${dir}/${name}.expected`, "utf8");
    // T-OUT-06 (C-F28): a `check` run also writes its JSON report, which is checked against the
    // schema and against what was printed. The .expected file keeps the command as a reader runs it.
    const argv = field(expected, "command").split(" ");
    const report = argv[0] === "check" ? join(mkdtempSync(join(tmpdir(), "claims-lint-golden-")), "report.json") : undefined;
    const r = spawnSync(process.execPath, [CLI, ...argv, ...(report === undefined ? [] : ["--json", report])], { encoding: "utf8" });
    if (report !== undefined) {
      agrees(report, r.status, r.stdout);
      rmSync(dirname(report), { recursive: true });
    }
    expect(r.stdout).toBe(readFileSync(`${dir}/${name}.out`, "utf8"));
    expect(r.stdout.trimEnd().split("\n").pop()).toBe(field(expected, "last"));
    expect(r.stderr).toBe("");
    expect(r.status).toBe(Number(field(expected, "exit")));
  });
});

describe("the cases are all there", () => {
  it("has the four samples", () => {
    expect(names("tests/golden", ".expected")).toEqual([
      "bad-resume", "clean-cover-letter", "letter-with-quoted-posting", "product-page",
    ]);
  });

  it("has a file for every attack of DESIGN.md 8.2 that a command line can express", () => {
    // 09 needs stdin, 10 a generated file and 13 an environment variable: check.test.ts has them.
    const ids = new Set(names("tests/adversarial", ".expected").map((n) => n.slice(6, 8)));
    expect([...ids]).toEqual(["01", "02", "03", "04", "05", "06", "07", "08", "11", "12", "14", "15", "16", "17"]);
  });

  it("keeps the hidden characters the attacks depend on", () => {
    const read = (n: string): string => readFileSync(`tests/adversarial/${n}`, "utf8");
    for (const c of ["\u00ad", "\u2011", "\uff57", "\u202e"]) {
      expect(read("T-ADV-01-hidden-characters.txt")).toContain(c);
    }
    expect(read("T-ADV-15-lookalike-letter.txt")).toContain("w\u043erld");
  });
});
