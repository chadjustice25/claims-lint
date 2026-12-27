import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BASE_PATH,
  ID_NET,
  ID_NSZ,
  NO_GITLEAKS_PATH,
  README,
  testFile,
  WORKFLOW,
  cloneRepo,
  commit,
  git,
  ready,
  readText,
  useRepo,
  write,
} from "./helpers.js";

// Items of `--ci`: each has a case that passes (the shared repository) and a
// case that fails, with the exact last line and exit code. A failing case is a
// clone of the shared repository with one change, so the others stay clean.
const { s, variant } = useRepo();
const PASS8 = "PASS public-readiness: 8 items";

describe("--ci: a repository that passes", () => {
  it("prints eight ok lines in table order, then the PASS line, from any directory", () => {
    const r = ready(s.base, "--ci");
    expect(r.code).toBe(0);
    expect(r.last).toBe(PASS8);
    expect(r.lines.slice(0, -1).map((l) => l.split(" ")[1])).toEqual(["P1", "P2", "P3", "P7", "P9", "P11", "P13", "P14"]);
    expect(r.lines.slice(0, -1).every((l) => l.startsWith("ok P"))).toBe(true);
    expect(r.stderr).toBe("");
  });

  it("works with a path that holds a space, with CDPATH, errexit and nounset inherited", () => {
    const dir = join(s.work, "with space");
    cloneRepo(s.base, dir);
    const r = ready(dir, "--ci", { CDPATH: s.work, SHELLOPTS: "errexit:nounset" });
    expect(r.code).toBe(0);
    expect(r.last).toBe(PASS8);
  });

  it("still passes on a detached HEAD", () => {
    const dir = variant(() => {});
    git(dir, ["checkout", "-q", "--detach", "HEAD"]);
    const r = ready(dir, "--ci");
    expect(r.code).toBe(0);
    expect(r.last).toBe(PASS8);
  });

  it("takes exactly one argument, --ci or --local", () => {
    for (const arg of ["", "--other", "ci"]) {
      const r = ready(s.base, arg);
      expect(r.code).toBe(3);
      expect(r.last).toBe("ERROR public-readiness: usage: public-readiness.sh --ci|--local");
    }
    const two = spawnSync("bash", [join(s.base, "scripts", "public-readiness.sh"), "--ci", "--ci"], { encoding: "utf8" });
    expect(two.status).toBe(3);
  });

  it("stops at the first failure and does not run the items after it", () => {
    const dir = variant((d) => {
      rmSync(join(d, "LICENSE"));
      write(d, "msg.txt", "x");
    }, "Claude-Session: https://example.test");
    const r = ready(dir, "--ci");
    expect(r.code).toBe(1);
    expect(r.last).toBe("FAIL public-readiness: P2 there is no readable LICENSE file");
    expect(r.stdout).not.toContain("ok P9");
  });

  it("is an ERROR when the scripts folder is not at the top of a git repository", () => {
    const outer = join(s.work, "outer");
    mkdirSync(outer);
    git(outer, ["init", "-q", "-b", "main"]);
    const inner = join(outer, "inner");
    cloneRepo(s.base, inner);
    rmSync(join(inner, ".git"), { recursive: true, force: true });
    const r = ready(inner, "--ci");
    expect(r.code).toBe(3);
    expect(r.last).toBe("ERROR public-readiness: the scripts folder is not at the top of a git repository");
  });

  it("is an ERROR when the folder is not a git repository at all", () => {
    const dir = join(s.work, "nogit");
    cloneRepo(s.base, dir);
    rmSync(join(dir, ".git"), { recursive: true, force: true });
    const r = ready(dir, "--ci");
    expect(r.code).toBe(3);
    expect(r.last).toBe("ERROR public-readiness: this folder is not inside a git repository");
  });
});

describe("P1 README limits and their tests", () => {
  it("fails when the heading is missing", () => {
    const dir = variant((d) => write(d, "README.md", README.replace("## What this does not do", "## What it skips")));
    const r = ready(dir, "--ci");
    expect([r.code, r.last]).toEqual([1, 'FAIL public-readiness: P1 README.md has 0 lines "## What this does not do", not 1']);
  });

  it("fails when a bullet is missing, duplicated or extra", () => {
    const missing = variant((d) => write(d, "README.md", README.replace("- **L5.** five\n", "")));
    expect(ready(missing, "--ci").last).toBe("FAIL public-readiness: P1 README.md has 0 bullets for L5 in that section, not 1");
    const twice = variant((d) => write(d, "README.md", README.replace("- **L5.** five\n", "- **L5.** five\n- **L5.** again\n")));
    expect(ready(twice, "--ci").last).toBe("FAIL public-readiness: P1 README.md has 2 bullets for L5 in that section, not 1");
    const extra = variant((d) => write(d, "README.md", README.replace("- **L9.** nine\n", "- **L9.** nine\n- **L10.** ten\n")));
    const r = ready(extra, "--ci");
    expect([r.code, r.last]).toEqual([1, "FAIL public-readiness: P1 README.md has 1 bullets in that section that are not L1 to L9"]);
  });

  it("does not count a bullet outside the section", () => {
    const dir = variant((d) => write(d, "README.md", README.replace("- **L5.** five\n", "") + "\n## Other\n\n- **L5.** here\n"));
    expect(ready(dir, "--ci").last).toBe("FAIL public-readiness: P1 README.md has 0 bullets for L5 in that section, not 1");
  });

  it("fails when README.md is missing", () => {
    const dir = variant((d) => rmSync(join(d, "README.md")));
    const r = ready(dir, "--ci");
    expect([r.code, r.last]).toEqual([3, "ERROR public-readiness: P1: cannot read README.md"]);
  });

  it("looks for a fixture of each of the seven limits that have one", () => {
    const dir = variant(() => {});
    const files = ["examples/jane-doe/rules.yaml", "examples/wrenfield-aq/rules.yaml"];
    const before = files.map((f) => readText(dir, f));
    for (const n of [1, 2, 3, 4, 5, 8, 9]) {
      files.forEach((f, i) => write(dir, f, (before[i] as string).replace(new RegExp(`limit: L${n}\\b`, "g"), "limit: L33")));
      expect(ready(dir, "--ci").last).toBe(`FAIL public-readiness: P1 no known_limits fixture in the example rules names L${n}`);
    }
  });

  it("fails when no known_limits fixture names L3 (both files without it)", () => {
    const dir = variant((d) => {
      for (const f of ["examples/jane-doe/rules.yaml", "examples/wrenfield-aq/rules.yaml"]) {
        write(d, f, readText(d, f).replace(/- limit: L3\b/g, "- limit: L33"));
      }
    });
    const r = ready(dir, "--ci");
    expect([r.code, r.last]).toEqual([1, "FAIL public-readiness: P1 no known_limits fixture in the example rules names L3"]);
  });

  it("is an ERROR when an example rules file does not parse", () => {
    const dir = variant((d) => write(d, "examples/jane-doe/rules.yaml", "rules: [unclosed\n"));
    const r = ready(dir, "--ci");
    expect([r.code, r.last]).toEqual([3, "ERROR public-readiness: P1: cannot read the known_limits of the example rules (exit 2)"]);
  });

  it("fails when no test file names the test of L6, or of L7", () => {
    const six = variant((d) => write(d, "tests/unit.test.ts", testFile(`${ID_NSZ}05, 06, 08`)));
    expect(ready(six, "--ci").last).toBe("FAIL public-readiness: P1 no test file names T-NSZ-07 (the test for L6)");
    const seven = variant((d) => write(d, "tests/unit.test.ts", testFile(`${ID_NSZ}07`, `${ID_NET}02`)));
    expect(ready(seven, "--ci").last).toBe("FAIL public-readiness: P1 no test file names T-NET-01 (the test for L7)");
  });

  it("does not take an ID in a file that is not a test file, or a longer number", () => {
    const dir = variant((d) => {
      write(d, "tests/unit.test.ts", testFile(`${ID_NSZ}070`, `${ID_NET}010`));
      write(d, "tests/notes.md", `${ID_NSZ}07 ${ID_NET}01\n`);
    });
    expect(ready(dir, "--ci").last).toBe("FAIL public-readiness: P1 no test file names T-NSZ-07 (the test for L6)");
  });

  it("accepts the ID written out in full", () => {
    const dir = variant((d) => write(d, "tests/unit.test.ts", testFile(`${ID_NSZ}07`)));
    expect(ready(dir, "--ci").last).toBe(PASS8);
  });

  it("is an ERROR when there is no tests folder", () => {
    const dir = variant((d) => rmSync(join(d, "tests"), { recursive: true }));
    expect(ready(dir, "--ci").last).toBe("ERROR public-readiness: P1: there is no tests folder");
  });
});

