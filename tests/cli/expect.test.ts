import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const EXPECT = resolve("scripts/expect.sh");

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
  // Seventeen node processes, one after another: 1.6 to 4.5 s on a fast Mac.
  it("every case in tests/invalid passes", () => {
    const r = expectAll("tests/invalid");
    expect(r.code).toBe(0);
    expect(r.last).toBe("PASS expect-all: 17 cases in 1 directories");
  }, 30000);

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

  // Writes a case file and runs expect.sh on it with the given command.
  let n = 0;
  function one(body: string, command: string[], env: Record<string, string> = {}, name = `c${(n += 1)}.expected`) {
    const file = join(work, name);
    writeFileSync(file, body);
    const r = spawnSync(EXPECT, [file, "--", ...command], { encoding: "utf8", env: { ...process.env, ...env } });
    const lines = r.stdout.trimEnd().split("\n");
    return { code: r.status, last: lines[lines.length - 1] ?? "", lines, file };
  }

  it("compares the true last line of stdout", () => {
    const body = "exit: 0\nlast: x\n";
    const blank = one(body, ["printf", "x\n\n"]);
    expect(blank.code).toBe(1);
    expect(blank.last).toMatch(/^FAIL expect: c\d+: last line differs: expected 'x', got ''$/);
    const nul = one(body, ["printf", "x\\0\n"]);
    expect(nul.code).toBe(1);
    expect(nul.last).toMatch(/^FAIL expect: c\d+: last line differs: expected 'x', got 'x\?'$/);
    expect(one(body, ["printf", "x"]).code).toBe(0);
    expect(one(body, ["printf", "x\n"]).code).toBe(0);
    const emptyLast = "exit: 0\nlast: \n";
    expect(one(emptyLast, ["printf", "x\n\n"]).code).toBe(0);
    expect(one(emptyLast, ["true"]).code).toBe(0);
    const empty = one(body, ["true"]);
    expect(empty.code).toBe(1);
  });

  it("exit holds one decimal number from 0 to 255", () => {
    for (const v of ["0 0", "256", "999999999999999999999999", "x", ""]) {
      const r = one(`exit: ${v}\nlast: x\n`, ["printf", "x"]);
      expect(r.code).toBe(3);
      expect(r.last).toBe(`ERROR expect: ${r.file}: malformed exit line "exit: ${v}"`);
    }
    expect(one("exit:  3 \nlast: x\n", ["sh", "-c", "printf x; exit 3"]).code).toBe(0);
    expect(one("exit: 255\nlast: x\n", ["sh", "-c", "printf x; exit 255"]).code).toBe(0);
  });

  it("a repeated exit or last line is an error", () => {
    const a = one("exit: 3\nexit: 0\nlast: x\n", ["printf", "x"]);
    expect(a.code).toBe(3);
    expect(a.last).toBe(`ERROR expect: ${a.file}: duplicate exit line`);
    const b = one("exit: 0\nlast: y\nlast: x\n", ["printf", "x"]);
    expect(b.code).toBe(3);
    expect(b.last).toBe(`ERROR expect: ${b.file}: duplicate last line`);
    const folder = join(work, "dups");
    mkdirSync(folder);
    writeFileSync(join(folder, "d.expected"), "command: validate\n" + readFileSync("tests/invalid/V12.expected", "utf8"));
    const all = expectAll(folder);
    expect(all.code).toBe(3);
    expect(all.last).toBe(`ERROR expect-all: ${join(folder, "d.expected")}: duplicate command line`);
    writeFileSync(join(folder, "d.expected"), readFileSync("tests/invalid/V12.expected", "utf8") + "exit: 3\n");
    const dupExit = expectAll(folder);
    expect(dupExit.code).toBe(3);
    expect(dupExit.last).toBe(`ERROR expect-all: ${join(folder, "d.expected")}: duplicate exit line`);
  });

  it("inherited errexit, nounset and CDPATH do not change the result", () => {
    const r = one("exit: 0\nlast: x\n", ["sh", "-c", "echo x; exit 42"], { SHELLOPTS: "errexit" });
    expect(r.code).toBe(1);
    expect(r.last).toMatch(/^FAIL expect: c\d+: expected exit 0, got 42$/);
    // Three cases show the same as all of tests/invalid, in a fifth of the time.
    const folder = join(work, "inherited");
    mkdirSync(folder);
    for (const n of ["V01", "V12", "V20"]) copyFileSync(`tests/invalid/${n}.expected`, join(folder, `${n}.expected`));
    for (const env of [{ SHELLOPTS: "errexit" }, { SHELLOPTS: "errexit:nounset" }, { CDPATH: "." }, { CDPATH: "/" }]) {
      const all = spawnSync("scripts/expect-all.sh", [folder], { encoding: "utf8", env: { ...process.env, ...env } });
      expect(all.status).toBe(0);
      expect(all.stdout.trimEnd().split("\n").pop()).toBe("PASS expect-all: 3 cases in 1 directories");
    }
  });

  it("a case name that starts with a dash keeps its name", () => {
    const folder = join(work, "dash");
    mkdirSync(folder);
    writeFileSync(join(folder, "-a.expected"), "exit: 0\nlast: x\n");
    const r = spawnSync(EXPECT, ["-a.expected", "--", "printf", "x"], { encoding: "utf8", cwd: folder });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("PASS expect: -a\n");
  });

  it("a control character in a case name is one ERROR line", () => {
    const folder = join(work, "ctl");
    mkdirSync(folder);
    const name = "x\ny.expected";
    copyFileSync("tests/invalid/V12.expected", join(folder, name));
    const all = expectAll(folder);
    expect(all.code).toBe(3);
    expect(all.lines).toEqual(["ERROR expect-all: case file name holds a control character"]);
    const r = spawnSync(EXPECT, [join(folder, name), "--", "true"], { encoding: "utf8" });
    expect(r.status).toBe(3);
    expect(r.stdout).toBe("ERROR expect: case file name holds a control character\n");
  });
});
