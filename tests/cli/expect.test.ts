import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

function expectAll(...dirs: string[]) {
  const r = spawnSync("scripts/expect-all.sh", dirs, { encoding: "utf8" });
  const lines = r.stdout.trimEnd().split("\n");
  return { code: r.status, lines, last: lines[lines.length - 1] ?? "" };
}

let work = "";
beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), "claims-lint-expect-"));
});
afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

describe("expect scripts", () => {
  it("every case in tests/invalid passes", () => {
    const r = expectAll("tests/invalid");
    expect(r.code).toBe(0);
    expect(r.last).toBe("PASS expect-all: 16 cases in 1 directories");
  });

  it("a wrong last line fails, and the FAIL line names the case", () => {
    const folder = join(work, "wrong-last");
    mkdirSync(folder);
    copyFileSync("tests/invalid/V12.yaml", join(folder, "V12.yaml"));
    const text = readFileSync("tests/invalid/V12.expected", "utf8")
      .replace("tests/invalid/V12.yaml", join(folder, "V12.yaml"))
      .replace(/^last: .*$/m, "last: ERROR claims-lint: something else");
    writeFileSync(join(folder, "V12.expected"), text);
    const r = expectAll(folder);
    expect(r.code).toBe(1);
    expect(r.lines).toContain(
      "FAIL expect: V12: last line differs: expected 'ERROR claims-lint: something else', got " +
        `'ERROR claims-lint: ${folder}/V12.yaml:2: no rules in file'`,
    );
    expect(r.last).toBe("FAIL expect-all: 1 of 1 cases failed (first: V12)");
  });

  it("a wrong exit code fails", () => {
    const folder = join(work, "wrong-exit");
    mkdirSync(folder);
    const text = readFileSync("tests/invalid/V12.expected", "utf8").replace("exit: 3", "exit: 0");
    writeFileSync(join(folder, "V12.expected"), text);
    const r = expectAll(folder);
    expect(r.code).toBe(1);
    expect(r.lines).toContain("FAIL expect: V12: expected exit 0, got 3");
  });

  it("an empty folder is an ERROR, not a pass", () => {
    const folder = join(work, "empty");
    mkdirSync(folder);
    const r = expectAll(folder);
    expect(r.code).toBe(3);
    expect(r.last).toBe(`ERROR expect-all: directory "${folder}" holds no cases`);
  });

  it("a missing folder is an ERROR", () => {
    const folder = join(work, "missing");
    const r = expectAll(folder);
    expect(r.code).toBe(3);
    expect(r.last).toBe(`ERROR expect-all: directory "${folder}" does not exist`);
  });

  it("expect.sh runs one case, and rejects a malformed case file", () => {
    const ok = spawnSync(
      "scripts/expect.sh",
      ["tests/invalid/V12.expected", "--", "node", "dist/cli.js", "validate", "--rules", "tests/invalid/V12.yaml"],
      { encoding: "utf8" },
    );
    expect(ok.status).toBe(0);
    expect(ok.stdout).toBe("PASS expect: V12\n");

    const bad = join(work, "bad.expected");
    writeFileSync(bad, "exit: three\nlast: x\n");
    const r = spawnSync("scripts/expect.sh", [bad, "--", "true"], { encoding: "utf8" });
    expect(r.status).toBe(3);
    expect(r.stdout.trimEnd().split("\n").pop()).toMatch(/^ERROR expect: /);
  });
});
