import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WORD, makePrivate, ready, useRepo } from "./helpers.js";

// The four private inputs of `--local`: each is checked before any item runs,
// and unset, missing, empty and with a blank line each give exit 3, naming the
// variable and nothing of the file.
const { s } = useRepo();

type Name = "DENYLIST" | "PRIVATE_PATTERNS" | "PRIVATE_RULES" | "HARNESS_LOG";
const NAMES: Name[] = ["DENYLIST", "PRIVATE_PATTERNS", "PRIVATE_RULES", "HARNESS_LOG"];

function local(over: Partial<Record<Name, string | undefined>>, tag: string) {
  const priv = makePrivate(join(s.work, `priv-${tag}`));
  const env: Record<string, string | undefined> = { ...priv };
  for (const [k, v] of Object.entries(over)) env[k] = v;
  return ready(s.base, "--local", env);
}

describe("--local with all four private inputs", () => {
  it("passes all thirteen items, in table order", () => {
    const r = local({}, "ok");
    expect(r.last).toBe("PASS public-readiness: 13 items");
    expect(r.code).toBe(0);
    expect(r.lines.slice(0, -1).map((l) => l.split(" ")[1])).toEqual([
      "P1", "P2", "P3", "P4", "P5", "P6", "P7", "P9", "P11", "P12", "P13", "P14", "P16",
    ]);
    expect(r.stdout + r.stderr).not.toContain(WORD);
  });

  it("ignores the private inputs in --ci, and runs 8 items", () => {
    const r = ready(s.base, "--ci", { DENYLIST: "/nonexistent" });
    expect(r.last).toBe("PASS public-readiness: 8 items");
  });
});

describe("each private input: unset, empty value, missing, empty, blank line", () => {
  for (const name of NAMES) {
    it(`${name} unset`, () => {
      const r = local({ [name]: undefined }, `unset-${name}`);
      expect([r.code, r.last]).toEqual([3, `ERROR public-readiness: ${name} is not set`]);
      expect(r.stdout).not.toContain("ok P");
    });
    it(`${name} set to an empty value`, () => {
      const r = local({ [name]: "" }, `emptyvalue-${name}`);
      expect([r.code, r.last]).toEqual([3, `ERROR public-readiness: ${name} is not set`]);
    });
    it(`${name} naming a file that does not exist`, () => {
      const r = local({ [name]: join(s.work, "no-such-file") }, `missing-${name}`);
      expect(r.code).toBe(3);
      expect(r.last).toMatch(new RegExp(`^ERROR public-readiness: ${name} (does not name a readable file|names nothing that exists)$`));
    });
  }

  for (const name of ["DENYLIST", "PRIVATE_PATTERNS", "PRIVATE_RULES"] as const) {
    it(`${name} that is an empty file`, () => {
      const file = join(s.work, `empty-${name}`);
      writeFileSync(file, "");
      const r = local({ [name]: file }, `empty-${name}`);
      expect([r.code, r.last]).toEqual([3, `ERROR public-readiness: ${name} is empty`]);
    });
  }

  it("HARNESS_LOG that is an empty file, and a folder with no .jsonl file", () => {
    const file = join(s.work, "empty-log");
    writeFileSync(file, "");
    expect(local({ HARNESS_LOG: file }, "emptylog").last).toBe("ERROR public-readiness: HARNESS_LOG holds an empty file");
    const dir = join(s.work, "empty-log-dir");
    mkdirSync(dir);
    writeFileSync(join(dir, "notes.txt"), "x\n");
    expect(local({ HARNESS_LOG: dir }, "emptydir").last).toBe("ERROR public-readiness: HARNESS_LOG is a folder with no .jsonl file");
  });

  it("DENYLIST and PRIVATE_PATTERNS with a blank line, a whitespace-only line, a CR or a NUL", () => {
    for (const name of ["DENYLIST", "PRIVATE_PATTERNS"] as const) {
      const cases: Array<[string, string]> = [
        [`${WORD}\n\nquux\n`, "has a blank line (line 2)"],
        [`${WORD}\n   \n`, "has a blank line (line 2)"],
        [`\n${WORD}\n`, "has a blank line (line 1)"],
        [`${WORD}\n\t\n`, "has a blank line (line 2)"],
        [`${WORD}\r\nquux\r\n`, "has a carriage return (line 1); save it with plain line ends"],
        [`${WORD}\0\nquux\n`, "holds a NUL byte"],
        ["\n", "has a blank line (line 1)"],
      ];
      for (const [text, what] of cases) {
        const file = join(s.work, `bad-${name}`);
        writeFileSync(file, text);
        const r = local({ [name]: file }, `blank-${name}`);
        expect([r.code, r.last]).toEqual([3, `ERROR public-readiness: ${name} ${what}`]);
        expect(r.stdout + r.stderr).not.toContain(WORD);
      }
    }
  });

  it("a last line with no newline is still a line, and a directory is not a file", () => {
    const file = join(s.work, "nonl");
    writeFileSync(file, `${WORD}\nquux`);
    expect(local({ DENYLIST: file }, "nonl").last).toBe("PASS public-readiness: 13 items");
    expect(local({ DENYLIST: s.work }, "dir").last).toBe("ERROR public-readiness: DENYLIST does not name a readable file");
  });

  it("PRIVATE_RULES that holds nothing but blank lines", () => {
    const file = join(s.work, "blank-rules");
    writeFileSync(file, "\n\n  \n");
    const r = local({ PRIVATE_RULES: file }, "blankrules");
    expect([r.code, r.last]).toEqual([3, "ERROR public-readiness: PRIVATE_RULES holds nothing but blank lines"]);
  });

  it("HARNESS_LOG with a blank line in a file, and in a file of a folder", () => {
    const file = join(s.work, "blank-log");
    writeFileSync(file, '{"a":1}\n\n{"a":2}\n');
    const r = local({ HARNESS_LOG: file }, "blanklog");
    expect([r.code, r.last]).toEqual([3, "ERROR public-readiness: HARNESS_LOG has a blank line (line 2 of one file)"]);
    const dir = join(s.work, "blank-log-dir");
    mkdirSync(dir);
    writeFileSync(join(dir, "a.jsonl"), '{"a":1}\n');
    writeFileSync(join(dir, "b.jsonl"), "\n");
    expect(local({ HARNESS_LOG: dir }, "blanklogdir").last).toBe("ERROR public-readiness: HARNESS_LOG has a blank line (line 1 of one file)");
    rmSync(dir, { recursive: true });
  });

  it("PRIVATE_PATTERNS with a pattern grep -E rejects, or one that matches the empty string", () => {
    const bad = join(s.work, "badpat");
    writeFileSync(bad, `plum(berry\n`);
    const r = local({ PRIVATE_PATTERNS: bad }, "badpat");
    expect([r.code, r.last]).toEqual([3, "ERROR public-readiness: PRIVATE_PATTERNS has a pattern that grep -E rejects"]);
    expect(r.stdout + r.stderr).not.toContain("plum");
    for (const p of ["a*", "x?", "^", "$", "(a|b*)"]) {
      writeFileSync(bad, `plum${p}\nfig\n`.replace(`plum${p}`, p));
      const e = local({ PRIVATE_PATTERNS: bad }, "emptymatch");
      expect([e.code, e.last]).toEqual([3, "ERROR public-readiness: PRIVATE_PATTERNS has a pattern that matches the empty string, so it would match every line"]);
    }
  });
});
