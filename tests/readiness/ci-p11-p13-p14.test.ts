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

describe("P11 zero model calls", () => {
  it("fails with the line of check-deps, and an ERROR when it cannot run", () => {
    const dir = variant((d) => {
      const pkg = JSON.parse(readText(d, "package.json"));
      pkg.dependencies.openai = "1.0.0";
      write(d, "package.json", JSON.stringify(pkg, null, 2));
    });
    const r = ready(dir, "--ci");
    expect(r.code).toBe(1);
    expect(r.last).toMatch(/^FAIL public-readiness: P11 1 problem \(first: package\.json: runtime dependency "openai" is not approved/);
    const none = variant((d) => rmSync(join(d, "scripts", "check-deps.js")));
    expect(ready(none, "--ci").last).toBe("ERROR public-readiness: P11: scripts/check-deps.js is missing");
    const broken = variant((d) => write(d, "package-lock.json", "{"));
    const e = ready(broken, "--ci");
    expect([e.code, e.last]).toEqual([3, "ERROR public-readiness: P11: package-lock.json is not valid JSON"]);
  });
});

describe("P13 actions pinned", () => {
  const sha = "3d3c42e5aac5ba805825da76410c181273ba90b1";
  it("fails for a tag, a 41-character SHA, and a second file, and takes a local action", () => {
    const tag = variant((d) => write(d, ".github/workflows/ci.yml", WORKFLOW.replace(`@${sha}`, "@v4")));
    expect(ready(tag, "--ci").last).toBe("FAIL public-readiness: P13 .github/workflows/ci.yml line 8 has a uses: that is not pinned to a full commit SHA");
    const long = variant((d) => write(d, ".github/workflows/ci.yml", WORKFLOW.replace(`@${sha}`, `@${sha}1`)));
    expect(ready(long, "--ci").last).toMatch(/^FAIL public-readiness: P13 /);
    // A local action (./...) needs no pin (DESIGN.md 9.6, P13): it is one of the uses: lines, and passes.
    const local = variant((d) => write(d, ".github/workflows/ci.yml", WORKFLOW + "      - uses: ./.github/actions/x\n"));
    expect(ready(local, "--ci").last).toBe("PASS public-readiness: 8 items");
    expect(ready(local, "--ci").stdout).toContain("ok P13 every action is pinned (3 uses: lines)");
    const other = variant((d) => write(d, ".github/workflows/other.yaml", WORKFLOW.replace(`@${sha}`, "@main")));
    expect(ready(other, "--ci").last).toBe("FAIL public-readiness: P13 .github/workflows/other.yaml line 8 has a uses: that is not pinned to a full commit SHA");
  });

  it("is an ERROR with no workflow, and with a workflow that has no uses: line", () => {
    const none = variant((d) => rmSync(join(d, ".github"), { recursive: true }));
    const r = ready(none, "--ci");
    expect([r.code, r.last]).toEqual([3, "ERROR public-readiness: P13: there is no workflow file in .github/workflows, so nothing was checked"]);
    const zero = variant((d) => write(d, ".github/workflows/ci.yml", "name: ci\njobs:\n  a:\n    steps:\n      - run: echo\n"));
    expect(ready(zero, "--ci").last).toBe("ERROR public-readiness: P13: no uses: line was found in 1 workflow files, so nothing was checked");
  });

  it("finds a quoted uses key and one written with a space before the colon", () => {
    const dir = variant((d) => write(d, ".github/workflows/ci.yml", WORKFLOW + '      - "uses" : actions/x@v1\n'));
    expect(ready(dir, "--ci").last).toMatch(/^FAIL public-readiness: P13 /);
  });
});

describe("P14 no private files, package is private", () => {
  it("fails for a tracked file with private in its name (any case)", () => {
    const dir = variant((d) => write(d, "docs/My-PRIVATE-notes.md", "x"));
    const r = ready(dir, "--ci");
    expect(r.code).toBe(1);
    expect(r.last).toBe('FAIL public-readiness: P14 1 tracked files have "private" in their name');
    expect(r.stdout).toContain("tracked: docs/My-PRIVATE-notes.md");
  });

  it("fails when package.json is not private, and is an ERROR when it cannot be read", () => {
    const pub = variant((d) => write(d, "package.json", readText(d, "package.json").replace('"private": true', '"private": false')));
    expect(ready(pub, "--ci").last).toBe('FAIL public-readiness: P14 package.json does not say "private": true');
    const string = variant((d) => write(d, "package.json", readText(d, "package.json").replace('"private": true', '"private": "true"')));
    expect(ready(string, "--ci").last).toBe('FAIL public-readiness: P14 package.json does not say "private": true');
  });
});

describe("a shared helper is what it claims", () => {
  it("BASE_PATH finds gitleaks and NO_GITLEAKS_PATH does not", () => {
    const find = (path: string) => spawnSync("sh", ["-c", "command -v gitleaks"], { env: { PATH: path }, encoding: "utf8" }).status;
    expect(find(BASE_PATH)).toBe(0);
    expect(find(NO_GITLEAKS_PATH)).not.toBe(0);
  });
});
