import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The cases of tests/no-silent-zero/: one NSZ-xx.expected for each row of 5.7 that
// `check` or `selftest` can meet and a command line without quoting can express.
// NSZ-12 and NSZ-13 are reserved; NSZ-14 and NSZ-15 belong to `drift`. NSZ-10 has a
// second case, for `selftest`, and NSZ-18 belongs to `selftest`.
describe("T-NSZ-01 to T-NSZ-19 the no-silent-zero cases", () => {
  it("has a case for every row `check` and `selftest` meet", () => {
    const names = readdirSync("tests/no-silent-zero")
      .filter((f) => f.endsWith(".expected"))
      .map((f) => f.replace(".expected", ""))
      .sort();
    expect(names).toEqual(
      ["01", "02", "03", "04", "05", "05-no-words", "06", "07", "08", "09", "10", "10-selftest", "11", "16", "17", "18", "19"].map(
        (n) => `NSZ-${n}`,
      ),
    );
  });

  it("every case passes", () => {
    const r = spawnSync("scripts/expect-all.sh", ["tests/no-silent-zero"], { encoding: "utf8" });
    expect(r.stdout.trimEnd().split("\n").pop()).toBe("PASS expect-all: 17 cases in 1 directories");
    expect(r.status).toBe(0);
  }, 60000);
});
