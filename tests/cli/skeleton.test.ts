import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const RESULT = /^(PASS|FAIL|ERROR) claims-lint( [a-z]+)?: /;

function run(args: string[], env: Record<string, string> = {}) {
  const r = spawnSync("node", ["dist/cli.js", ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  const lines = r.stdout.trimEnd().split("\n");
  return { code: r.status, stdout: r.stdout, last: lines[lines.length - 1] ?? "", stderr: r.stderr };
}

function expectCase(r: ReturnType<typeof run>, code: number, last: string): void {
  expect(r.code).toBe(code);
  expect(r.last).toBe(last);
  expect(r.last).toMatch(RESULT);
  expect(r.stderr).toBe("");
}

describe("cli skeleton", () => {
  it("--version prints the package version", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
    expect(pkg.version).toBe("1.1.0");
    const r = run(["--version"]);
    expectCase(r, 0, `PASS claims-lint version: ${pkg.version}`);
    expect(r.stdout).toBe("PASS claims-lint version: 1.1.0\n");
  });

  it("no arguments is an error", () => {
    expectCase(run([]), 3, "ERROR claims-lint: no command given");
  });

  it("unknown command is exit 3", () => {
    expectCase(run(["frobnicate"]), 3, 'ERROR claims-lint: unknown command "frobnicate"');
  });

  it("unknown flag is exit 3", () => {
    expectCase(run(["--bogus"]), 3, 'ERROR claims-lint: unknown flag "--bogus"');
  });

  it("internal faults are caught (T-EXIT-06)", () => {
    expectCase(
      run(["--version"], { CLAIMS_LINT_TEST_FAULT: "1" }),
      3,
      "ERROR claims-lint: internal error: test fault",
    );
  });

  // Only the two process listeners can catch these. Node hands an unhandled rejection
  // to `uncaughtException` unless its settings silence it, so `unhandledRejection` is
  // tested with those settings: without the listener the crash would exit 0.
  it.each([
    ["timer", ""],
    ["reject", ""],
    ["reject", "--unhandled-rejections=none"],
  ])("a fault outside a command is caught: %s %s (T-EXIT-06)", (kind, options) => {
    const line = `ERROR claims-lint: internal error: test fault (${kind})`;
    const r = run(["--version"], { CLAIMS_LINT_TEST_FAULT: kind, NODE_OPTIONS: options });
    expectCase(r, 3, line);
    expect(r.stdout).toBe(`${line}\n`);
  });
});
