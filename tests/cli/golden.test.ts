import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CLI } from "./helpers.js";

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

describe.each(DIRS)("T-OUT-01 the whole output of every case in %s", (dir) => {
  it("has an .out file for each .expected file, and no other", () => {
    expect(names(dir, ".out")).toEqual(names(dir, ".expected"));
  });

  it.each(names(dir, ".expected"))("%s", (name) => {
    const expected = readFileSync(`${dir}/${name}.expected`, "utf8");
    const r = spawnSync(process.execPath, [CLI, ...field(expected, "command").split(" ")], { encoding: "utf8" });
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
