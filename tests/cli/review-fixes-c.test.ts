import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CLI, claims, forbidRules, workDir, write } from "./helpers.js";

// The findings C-F20 to C-F27 of the outside review (docs/reviews/m1-014-021_gpt-6.3-astra_C.md).
// C-F28 is in golden.test.ts.

type Stdio = { stdin?: string; stdout?: string };

/** Run `check` with standard input and output tied to files, as a shell redirection does. */
function redirected(dir: string, args: string[], io: Stdio): { code: number | null; stdout: string } {
  const open = (name: string | undefined, flags: string): number | "pipe" =>
    name === undefined ? "pipe" : openSync(join(dir, name), flags);
  const fdIn = open(io.stdin, "r");
  const fdOut = open(io.stdout, "a");
  const r = spawnSync("node", [CLI, ...args], { cwd: dir, encoding: "utf8", stdio: [fdIn, fdOut, "pipe"] });
  for (const fd of [fdIn, fdOut]) if (fd !== "pipe") closeSync(fd);
  return { code: r.status, stdout: r.stdout ?? "" };
}

const text = (dir: string, name: string): string => readFileSync(join(dir, name), "utf8");
const R = ["--rules", "rules.yaml"];

describe("T-JSON-01 (C-F20): the file behind standard input is not overwritten", () => {
  it("check - < in.txt --json in.txt exits 3 and leaves in.txt as it was", () => {
    const dir = workDir();
    write(dir, "in.txt", "Fine.\n");
    const r = redirected(dir, ["check", "-", ...R, "--json", "in.txt"], { stdin: "in.txt" });
    expect([r.code, r.stdout]).toEqual([3, 'ERROR claims-lint: --json would overwrite "in.txt"\n']);
    expect(text(dir, "in.txt")).toBe("Fine.\n");
  });
  it("also through a symbolic link, a hard link and another spelling", () => {
    const dir = workDir();
    write(dir, "in.txt", "Fine.\n");
    symlinkSync("in.txt", join(dir, "sym.json"));
    mkdirSync(join(dir, "sub"));
    for (const target of ["sym.json", "./in.txt", "sub/../in.txt"]) {
      const r = redirected(dir, ["check", "-", ...R, "--json", target], { stdin: "in.txt" });
      expect([r.code, r.stdout]).toEqual([3, `ERROR claims-lint: --json would overwrite "${target}"\n`]);
    }
    expect(text(dir, "in.txt")).toBe("Fine.\n");
  });
  it("a different JSON file, or a pipe as standard input, still works", () => {
    const dir = workDir();
    write(dir, "a.txt", "Fine.\n");
    const r = redirected(dir, ["check", "-", ...R, "--json", "b.json"], { stdin: "a.txt" });
    expect(r.code).toBe(0);
    expect(JSON.parse(text(dir, "b.json")).result).toBe("PASS");
    expect(text(dir, "a.txt")).toBe("Fine.\n");
  });
  it("standard input that is not read (no `-`) is not guarded", () => {
    const dir = workDir();
    write(dir, "a.txt", "Fine.\n");
    write(dir, "in.txt", "Other.\n");
    const r = redirected(dir, ["check", "a.txt", ...R, "--json", "in.txt"], { stdin: "in.txt" });
    expect(r.code).toBe(0);
  });
});

describe("T-JSON-02 (C-F21): the file or pipe that standard output goes to is not the JSON file", () => {
  it("check in.txt --json both > both exits 3, and the file holds the one ERROR line", () => {
    const dir = workDir();
    write(dir, "in.txt", "Fine.\n");
    const r = redirected(dir, ["check", "in.txt", ...R, "--json", "both"], { stdout: "both" });
    expect(r.code).toBe(3);
    expect(text(dir, "both")).toBe('ERROR claims-lint: --json and standard output are the same file "both"\n');
  });
  it("through a symbolic link as well", () => {
    const dir = workDir();
    write(dir, "in.txt", "Fine.\n");
    write(dir, "out.txt", "");
    symlinkSync("out.txt", join(dir, "link.json"));
    const r = redirected(dir, ["check", "in.txt", ...R, "--json", "link.json"], { stdout: "out.txt" });
    expect(r.code).toBe(3);
    expect(text(dir, "out.txt")).toBe('ERROR claims-lint: --json and standard output are the same file "link.json"\n');
  });
  it("standard output in one file and the report in another are both whole", () => {
    const dir = workDir();
    write(dir, "in.txt", "Fine.\n");
    const r = redirected(dir, ["check", "in.txt", ...R, "--json", "report.json"], { stdout: "out.txt" });
    expect(r.code).toBe(0);
    expect(text(dir, "out.txt").trimEnd().split("\n").pop()).toMatch(/^PASS claims-lint: /);
    expect(JSON.parse(text(dir, "report.json")).result).toBe("PASS");
  });
  it("/dev/null as the JSON file is not refused, with standard output in /dev/null too", () => {
    const dir = workDir();
    write(dir, "in.txt", "Fine.\n");
    const r = spawnSync("node", [CLI, "check", "in.txt", ...R, "--json", "/dev/null"], { cwd: dir, encoding: "utf8", stdio: ["pipe", "ignore", "pipe"] });
    expect(r.status).toBe(0);
    const piped = claims(["check", "in.txt", ...R, "--json", "/dev/null"], { dir });
    expect(piped.code).toBe(0);
  });
  it("a named pipe that standard output goes to is refused too", () => {
    const dir = workDir();
    write(dir, "in.txt", "Fine.\n");
    expect(spawnSync("mkfifo", [join(dir, "fifo")]).status).toBe(0);
    const fd = openSync(join(dir, "fifo"), "r+");
    const r = spawnSync("node", [CLI, "check", "in.txt", ...R, "--json", "fifo"], { cwd: dir, stdio: ["pipe", fd, "pipe"] });
    closeSync(fd);
    expect(r.status).toBe(3);
  });
});

describe("T-JSON-03 (C-F22): a symbolic link to an input that does not exist yet", () => {
  it("check gone.txt --json link, link -> gone.txt, creates nothing", () => {
    const dir = workDir();
    symlinkSync("gone.txt", join(dir, "destination"));
    const r = claims(["check", "gone.txt", ...R, "--json", "destination"], { dir });
    expect([r.code, r.stdout]).toEqual([3, 'ERROR claims-lint: --json would overwrite "destination"\n']);
    expect(existsSync(join(dir, "gone.txt"))).toBe(false);
  });
  it("through several links, and links in another folder", () => {
    const dir = workDir();
    mkdirSync(join(dir, "sub"));
    symlinkSync("gone.txt", join(dir, "l2"));
    symlinkSync("l2", join(dir, "l1"));
    symlinkSync("../l1", join(dir, "sub", "l0"));
    for (const target of ["l1", "sub/l0"]) {
      const r = claims(["check", "gone.txt", ...R, "--json", target], { dir });
      expect([r.code, r.stdout]).toEqual([3, `ERROR claims-lint: --json would overwrite "${target}"\n`]);
    }
    expect(readdirSync(dir).sort()).toEqual(["l1", "l2", "rules.yaml", "sub"]);
  });
  it("an input that is itself the dangling link, and a folder that does not exist yet", () => {
    const dir = workDir();
    symlinkSync("target.json", join(dir, "in.txt"));
    const r = claims(["check", "in.txt", ...R, "--json", "target.json"], { dir });
    expect([r.code, r.stdout]).toEqual([3, 'ERROR claims-lint: --json would overwrite "target.json"\n']);
    expect(existsSync(join(dir, "target.json"))).toBe(false);
    // `..` after a link is taken from where the link leads: lnk/.. is a/, not the folder itself.
    mkdirSync(join(dir, "a/b"), { recursive: true });
    symlinkSync("a/b", join(dir, "lnk"));
    const s = claims(["check", "lnk/../x.txt", ...R, "--json", "a/x.txt"], { dir });
    expect(s.stdout).toBe('ERROR claims-lint: --json would overwrite "a/x.txt"\n');
    expect(existsSync(join(dir, "a/x.txt"))).toBe(false);
  });
  it("a link by its full address, a loop of links, and two names in a folder that does not exist", () => {
    const dir = workDir();
    symlinkSync(join(dir, "gone.txt"), join(dir, "full"));
    const full = claims(["check", "gone.txt", ...R, "--json", "full"], { dir });
    expect(full.stdout).toBe('ERROR claims-lint: --json would overwrite "full"\n');
    symlinkSync("two", join(dir, "one"));
    symlinkSync("one", join(dir, "two"));
    const loop = claims(["check", "gone.txt", ...R, "--json", "one"], { dir });
    expect([loop.code, loop.last]).toEqual([3, 'ERROR claims-lint: cannot read "gone.txt": not found (+1 more error)']);
    expect(loop.stdout).toContain('cannot write "one": ');
    // Not the same file, though neither exists: the report fails for its own reason.
    const other = claims(["check", "nowhere/a.txt", ...R, "--json", "nowhere/b.txt"], { dir });
    expect(other.stdout).not.toContain("would overwrite");
    expect(other.stdout).toContain('cannot write "nowhere/b.txt": not found');
  });
  it("a file named - is not standard input", () => {
    const dir = workDir();
    const r = claims(["check", "-", ...R, "--json", "./-"], { dir, input: "Nothing here.\n" });
    expect(r.code).toBe(0);
    expect(JSON.parse(text(dir, "-")).exit_code).toBe(0);
  });
  it("a report in a new place is still written, though the input is missing", () => {
    const dir = workDir();
    const r = claims(["check", "gone.txt", ...R, "--json", "new.json"], { dir });
    expect(r.code).toBe(3);
    expect(r.last).toBe('ERROR claims-lint: cannot read "gone.txt": not found');
    expect(JSON.parse(text(dir, "new.json")).exit_code).toBe(3);
    expect(existsSync(join(dir, "gone.txt"))).toBe(false);
  });
});

describe("T-EXIT-05 (C-F24): the first conflict on the command line is the one reported", () => {
  const conflict = "ERROR claims-lint: --require-markers cannot be used with --scope whole";
  const cases: [string[], string][] = [
    [["--scope", "whole", "--require-markers", "--bad"], conflict],
    [["--require-markers", "--scope", "whole", "--bad"], conflict],
    [["--bad", "--scope", "whole", "--require-markers"], 'ERROR claims-lint: unknown flag "--bad"'],
    [["--scope", "whole", "--bad", "--require-markers"], 'ERROR claims-lint: unknown flag "--bad"'],
    [["--require-markers", "--scope", "nope", "--bad"], "ERROR claims-lint: --scope must be auto, markers or whole"],
    [["--scope", "whole", "--require-markers", "--scope"], conflict],
    [["--scope", "whole", "--require-markers", "--json"], conflict],
    [["--scope", "whole", "--require-markers", "-", "-"], conflict],
  ];
  it.each(cases)("check --rules rules.yaml %j", (args, last) => {
    const dir = workDir();
    const r = claims(["check", ...R, ...args], { dir });
    expect([r.code, r.stdout]).toEqual([3, `${last}\n`]);
  });
  it("--scope markers or auto with --require-markers is no conflict", () => {
    const dir = workDir();
    write(dir, "m.txt", "Fine.\n");
    const r = claims(["check", "m.txt", ...R, "--require-markers", "--scope", "markers"], { dir });
    expect(r.last).toBe('ERROR claims-lint: "m.txt": no claims-lint markers found');
  });
});

describe("T-OUT-01 (C-F25): every error of a run is printed", () => {
  it("an input error and a failed JSON write give both lines, in the order of 5.2", () => {
    const dir = workDir();
    const r = claims(["check", "gone.txt", ...R, "--json", "no/report"], { dir });
    expect(r.code).toBe(3);
    expect(r.lines.slice(1)).toEqual([
      'cannot read "gone.txt": not found',
      'cannot write "no/report": not found',
      'ERROR claims-lint: cannot read "gone.txt": not found (+1 more error)',
    ]);
  });
  it("after the files, so a readable file's output stands before the run-level line", () => {
    const dir = workDir();
    write(dir, "ok.txt", "Fine.\n");
    const r = claims(["check", "ok.txt", "gone.txt", ...R, "--json", "no/report"], { dir });
    const at = (s: string): number => r.lines.indexOf(s);
    expect(at("allowed: 0")).toBeLessThan(at('cannot read "gone.txt": not found'));
    expect(at('cannot read "gone.txt": not found')).toBeLessThan(at('cannot write "no/report": not found'));
    expect(r.last).toBe('ERROR claims-lint: cannot read "gone.txt": not found (+1 more error)');
  });
  it("a failed write alone is the result line only, not said twice", () => {
    const dir = workDir();
    write(dir, "ok.txt", "Fine.\n");
    const r = claims(["check", "ok.txt", ...R, "--json", "no/report"], { dir });
    expect(r.lines.filter((l) => l.includes("cannot write"))).toEqual(['ERROR claims-lint: cannot write "no/report": not found']);
  });
});

describe("T-NSZ-08 (C-F23): a NUL character in a fixture is an ERROR", () => {
  const withNul = (where: "must_pass" | "must_fail"): string => {
    const base = forbidRules("XX-001", "alpha");
    return where === "must_pass"
      ? base.replace('text: "nothing here"', 'text: "nothing\\0here"')
      : base.replace('text: "has alpha in it"', 'text: "has alpha\\0 in it"');
  };
  it.each(["must_pass", "must_fail"] as const)("selftest: a NUL in %s[0] is exit 3 with its byte offset", (kind) => {
    const dir = workDir();
    write(dir, "nul.yaml", withNul(kind));
    const r = claims(["selftest", "--rules", "nul.yaml"], { dir });
    expect(r.code).toBe(3);
    const at = kind === "must_pass" ? 7 : 9;
    expect(r.stdout).toContain(`"XX-001 ${kind}[0]": not valid UTF-8 text at byte ${at}\n`);
    expect(r.last).toBe(`ERROR claims-lint: "XX-001 ${kind}[0]": not valid UTF-8 text at byte ${at}; 1 rule, 2 fixtures, 0 failures`);
  });
  it("selftest: a NUL in an allow fixture and in a known limit", () => {
    const dir = workDir();
    const rules = text(dir, "rules.yaml")
      .replace('fixture: "Native English speaker with', 'fixture: "Native English speaker\\0 with')
      .replace("- limit: L8\n        text: \"", "- limit: L8\n        text: \"\\0");
    write(dir, "nul.yaml", rules);
    const r = claims(["selftest", "--rules", "nul.yaml"], { dir });
    expect(r.code).toBe(3);
    expect(r.stdout).toContain('"JD-004 allow JD-004-A1": not valid UTF-8 text at byte 22\n');
    expect(r.stdout).toContain('"JD-001 known_limits[0]": not valid UTF-8 text at byte 0\n');
  });
  it("counts bytes, not characters", () => {
    const dir = workDir();
    write(dir, "nul.yaml", forbidRules("XX-001", "alpha").replace('text: "nothing here"', 'text: "n\u00e9e\\0here"'));
    const r = claims(["selftest", "--rules", "nul.yaml"], { dir });
    expect(r.stdout).toContain('"XX-001 must_pass[0]": not valid UTF-8 text at byte 4\n');
  });
  it("check on the same bytes says the same thing", () => {
    const dir = workDir();
    const r = claims(["check", "-", ...R], { dir, input: Buffer.from("nothing\0here") });
    expect(r.last).toBe('ERROR claims-lint: "-": not valid UTF-8 text at byte 7');
  });
});

describe("T-SELF-06 (C-F27): an ERROR about a fixture ends with the counts", () => {
  it("the review's own file: two fixtures attempted, none failed", () => {
    const dir = workDir();
    write(dir, "empty.yaml", forbidRules("XX-001", "alpha").replace('text: "nothing here"', 'text: "<!-- -->", format: md'));
    const r = claims(["selftest", "--rules", "empty.yaml"], { dir });
    expect(r.code).toBe(3);
    expect(r.last).toBe('ERROR claims-lint: "XX-001 must_pass[0]": checked region is empty (lines 1-1); 1 rule, 2 fixtures, 0 failures');
  });
  it("with more errors and a failure", () => {
    const dir = workDir();
    const rules = forbidRules("XX-001", "alpha")
      .replace('text: "nothing here"', 'text: "<!-- -->", format: md')
      .replace("      must_pass:", '        - { text: "alpha", reason: \'XX-001 forbidden term "beta"\' }\n      must_pass:');
    write(dir, "m.yaml", rules);
    const r = claims(["selftest", "--rules", "m.yaml"], { dir });
    expect(r.last).toBe('ERROR claims-lint: "XX-001 must_pass[0]": checked region is empty (lines 1-1); 1 rule, 3 fixtures, 1 failure');
  });
});

describe("T-OUT-06 (C-F26): rules_run is the number of rules that judged some text", () => {
  const json = (dir: string, args: string[]): { rules_run: number; files: number } => {
    claims(["check", ...args, ...R, "--json", "r.json"], { dir, json: false });
    return JSON.parse(text(dir, "r.json")).counts;
  };
  it("is 0 with no input file, and when no file could be read or judged", () => {
    const dir = workDir();
    write(dir, "empty.txt", "\n");
    expect(json(dir, []).rules_run).toBe(0);
    expect(json(dir, ["gone.txt"]).rules_run).toBe(0);
    expect(json(dir, ["gone.txt", "empty.txt"]).rules_run).toBe(0);
  });
  it("is the number of rules run when one file was judged, with or without --only", () => {
    const dir = workDir();
    write(dir, "ok.txt", "Fine.\n");
    expect(json(dir, ["gone.txt", "ok.txt"]).rules_run).toBe(5);
    const only = claims(["check", "ok.txt", ...R, "--only", "JD-001,JD-002", "--json", "r.json"], { dir, json: false });
    expect(JSON.parse(text(dir, "r.json")).counts.rules_run).toBe(2);
    expect(only.lines[0]).toContain("(2 of 5 approved run");
  });
  it("the header of a run whose files all failed still counts the rules selected", () => {
    const dir = workDir();
    const r = claims(["check", "gone.txt", ...R, "--only", "JD-001,JD-002"], { dir });
    expect(r.lines[0]).toContain("(2 of 5 approved run");
  });
});
