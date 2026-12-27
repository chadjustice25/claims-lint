import { mkdirSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REPO, copyScripts, linkBuild, readSlowly, remove, runNode, tempDir, write } from "./helpers.js";

// P5: scripts/term-overlap.js FIRST SECOND, on rules files it writes itself.

let work = "";
let n = 0;
const PRIVATE_WORD = "quuxberry";

beforeAll(() => {
  work = tempDir("term-overlap-");
  copyScripts(work, ["term-overlap.js"]);
  linkBuild(work);
});
afterAll(() => remove(work));

function rule(body: string, id = "AA-001"): string {
  return `  - id: ${id}\n    type: forbid\n${body}`;
}
function file(rules: string): string {
  if (work === "") throw new Error("file() ran before beforeAll made the folder");
  const path = `f${++n}.yaml`;
  write(work, path, `schema: claims-lint/v1\nrules:\n${rules}`);
  return join(work, path);
}
const run = (a: string, b: string) => runNode(work, "term-overlap.js", [a, b]);

describe("P5 term-overlap.js: what counts as the same term", () => {
  let first = "";
  beforeAll(() => {
    first = file(rule('    terms: ["Larkspur Analytics"]\n'));
  });

  it("passes the two shipped examples, and fails one against itself", () => {
    const ok = run(join(REPO, "examples/jane-doe/rules.yaml"), join(REPO, "examples/wrenfield-aq/rules.yaml"));
    expect(ok.code).toBe(0);
    expect(ok.last).toBe("PASS term-overlap: 15 terms in the first file, none in the second");
    const same = run(join(REPO, "examples/jane-doe/rules.yaml"), join(REPO, "examples/jane-doe/rules.yaml"));
    expect(same.code).toBe(1);
    expect(same.last).toMatch(/^FAIL term-overlap: \d+ terms? also in the second file \(first: JD-001: term "single-handedly" is also in the second file\)$/);
  });

  it("passes when no term is shared", () => {
    const r = run(first, file(rule('    terms: ["Quillon Talent"]\n')));
    expect([r.code, r.last]).toEqual([0, "PASS term-overlap: 1 terms in the first file, none in the second"]);
  });

  it("fails for the same term in another case", () => {
    const r = run(first, file(rule('    terms: ["LARKSPUR analytics"]\n', "ZZ-009")));
    expect([r.code, r.last]).toEqual([1, 'FAIL term-overlap: 1 term also in the second file (first: AA-001: term "Larkspur Analytics" is also in the second file)']);
  });

  it("fails for a non-breaking hyphen, and for a hyphen that stands for a space", () => {
    const a = file(rule('    terms: ["best-in-class"]\n'));
    expect(run(a, file(rule('    terms: ["best\u2011in\u2011class"]\n'))).code).toBe(1);
    expect(run(a, file(rule('    terms: ["best in class"]\n'))).code).toBe(1);
    expect(run(a, file(rule('    terms: ["Best  In\\u00a0Class"]\n'))).code).toBe(1);
    expect(run(a, file(rule('    terms: ["best-in"]\n'))).code).toBe(0);
  });

  it("fails for the same term after Unicode compatibility folding (full-width letters, a ligature)", () => {
    const a = file(rule('    terms: ["office"]\n'));
    expect(run(a, file(rule('    terms: ["o\uFB03ce"]\n'))).code).toBe(1);
    expect(run(file(rule('    terms: ["abc"]\n')), file(rule('    terms: ["\uFF41\uFF42\uFF43"]\n'))).code).toBe(1);
  });

  it("fails when the shared term is a near term, an allow term, a when term or a with term", () => {
    const second = (body: string) => file(rule(body, "ZZ-001"));
    const a = file(rule('    terms: ["alpha"]\n    near: { terms: ["omega"], words: 4 }\n    allow:\n      - id: AA-001-A1\n        terms: ["gamma delta"]\n        reason: r\n        fixture: f\n'));
    expect(run(a, second('    terms: ["x1"]\n    near: { terms: ["OMEGA"], words: 2 }\n')).last).toMatch(/AA-001: term "omega"/);
    expect(run(a, second('    terms: ["x1"]\n    allow:\n      - id: ZZ-001-A1\n        terms: ["Gamma Delta"]\n')).last).toMatch(/AA-001: term "gamma delta"/);
    const b = file(
      `  - id: AA-002\n    type: require_with\n    when: ["trigger one"]\n    with:\n      - ["needed", "also needed"]\n      - ["second group"]\n    window: line\n`,
    );
    expect(run(b, second('    terms: ["Trigger One"]\n')).last).toMatch(/AA-002: term "trigger one"/);
    expect(run(b, second('    terms: ["ALSO NEEDED"]\n')).last).toMatch(/AA-002: term "also needed"/);
    expect(run(b, second('    terms: ["second group"]\n')).code).toBe(1);
    const c = file(rule('    terms: ["x1"]\n', "ZZ-002") + rule('    terms: ["trigger one"]\n', "ZZ-003"));
    expect(run(b, c).code).toBe(1);
  });

  it("does not count the same noun, which is no overlap", () => {
    const ceiling = (nouns: string, context: string) =>
      file(`  - id: CC-001\n    type: ceiling\n    nouns: [${nouns}]\n    max: 3\n    near: { terms: ["${context}"], words: 4 }\n`);
    expect(run(ceiling('"engineers"', "alpha"), ceiling('"engineers"', "beta"))).toMatchObject({ code: 0 });
    const r = run(ceiling('"engineers"', "alpha"), ceiling('"Engineers", "hours"', "beta"));
    expect([r.code, r.last]).toEqual([0, "PASS term-overlap: 1 terms in the first file, none in the second"]);
    // The near term of a ceiling rule is a term, though.
    expect(run(ceiling('"engineers"', "alpha"), ceiling('"hours"', "ALPHA")).code).toBe(1);
  });

  it("names only the term of the first file when it is a near term in the second", () => {
    const r = run(first, file(rule('    terms: ["other"]\n    near: { terms: ["larkspur analytics"], words: 2 }\n')));
    expect(r.code).toBe(1);
    expect(r.stdout).not.toContain("near");
    expect(r.stdout).not.toContain("ZZ");
  });
});

describe("P5 term-overlap.js: errors, never a pass", () => {
  it("is an ERROR for a file that does not parse, holds no rules or holds no terms", () => {
    const good = file(rule('    terms: ["alpha"]\n'));
    const cases: Array<[string, string]> = [
      ["rules: [unclosed\n", "does not parse as YAML"],
      ["", "has no rules list"],
      ["schema: x\n", "has no rules list"],
      ["rules: []\n", "holds no terms, so nothing was compared"],
      ["rules:\n  - id: AA-001\n    type: ceiling\n    nouns: [hours]\n", "holds no terms, so nothing was compared"],
      ["rules:\n  - 5\n", "has a rule that is not a mapping"],
      ["rules:\n  - id: A\n    terms: [[a]]\n", "has a term that is not text"],
      ["rules:\n  - id: A\n    terms: ['\u200b']\n", "has a term with no characters left after normalising"],
      ["rules:\n  - id: A\n    terms: x\n", "has a term list that is not a list"],
      ["rules:\n  - id: A\n    terms: [a]\n    terms: [b]\n", "does not parse as YAML"],
    ];
    for (const [text, what] of cases) {
      write(work, "case.yaml", text);
      const second = run(good, join(work, "case.yaml"));
      expect([text, second.code, second.last]).toEqual([text, 3, `ERROR term-overlap: the second file ${what}`]);
      const firstArg = run(join(work, "case.yaml"), good);
      expect([text, firstArg.code, firstArg.last]).toEqual([text, 3, `ERROR term-overlap: the first file ${what}`]);
    }
  });

  it("is an ERROR for a file that cannot be read, saying nothing of its name", () => {
    const good = file(rule('    terms: ["alpha"]\n'));
    const r = run(good, join(work, `secret-name-${PRIVATE_WORD}.yaml`));
    expect([r.code, r.last]).toEqual([3, "ERROR term-overlap: cannot read the second file"]);
    expect(r.stdout + r.stderr).not.toContain(PRIVATE_WORD);
  });

  it("prints nothing of the second file when it does not parse or holds no terms", () => {
    const good = file(rule('    terms: ["alpha"]\n'));
    write(work, "p1.yaml", `rules: [unclosed ${PRIVATE_WORD}\n  - ${PRIVATE_WORD}: {\n`);
    write(work, "p2.yaml", `rules:\n  - id: ${PRIVATE_WORD}\n    note: ${PRIVATE_WORD}\n`);
    write(work, "p3.yaml", `rules:\n  - id: ${PRIVATE_WORD}\n    terms: [${PRIVATE_WORD}, ${PRIVATE_WORD}]\n    terms: [x]\n`);
    for (const p of ["p1.yaml", "p2.yaml", "p3.yaml"]) {
      const r = run(good, join(work, p));
      expect(r.code).toBe(3);
      expect(r.stdout + r.stderr).not.toContain(PRIVATE_WORD);
    }
  });

  it("does not print the private term when it does not overlap, or the file's other terms when one does", () => {
    const a = file(rule('    terms: ["alpha"]\n'));
    const ok = run(a, file(rule(`    terms: ["${PRIVATE_WORD}", "other"]\n`)));
    expect(ok.code).toBe(0);
    expect(ok.stdout + ok.stderr).not.toContain(PRIVATE_WORD);
    const bad = run(a, file(rule(`    terms: ["${PRIVATE_WORD}", "alpha"]\n`, "ZZ-005")));
    expect(bad.code).toBe(1);
    expect(bad.stdout + bad.stderr).not.toContain(PRIVATE_WORD);
    expect(bad.stdout + bad.stderr).not.toContain("ZZ-005");
  });

  it("needs two arguments", () => {
    for (const args of [[], ["a"], ["a", "b", "c"]]) {
      const r = runNode(work, "term-overlap.js", args);
      expect([r.code, r.last]).toEqual([3, "ERROR term-overlap: usage: term-overlap.js FIRST SECOND"]);
    }
  });

  it("is an ERROR that says to build first when dist/ is missing", () => {
    const dir = join(work, "nodist");
    mkdirSync(dir);
    copyScripts(dir, ["term-overlap.js"]);
    symlinkSync(join(REPO, "node_modules"), join(dir, "node_modules"));
    const a = file(rule('    terms: ["alpha"]\n'));
    const r = runNode(dir, "term-overlap.js", [a, a]);
    expect([r.code, r.last]).toEqual([3, "ERROR term-overlap: dist/text/normalize.js is missing; run npm run build first"]);
    rmSync(dir, { recursive: true });
  });
});

describe("P5 term-overlap.js: nothing private is printed, and the tool's own loader decides what a term is", () => {
  it("T-RDY-01 (C-F1): an alias with no anchor is a fixed ERROR, with no word of the file and no stack, on either stream", () => {
    const good = file(rule('    terms: ["alpha"]\n'));
    write(work, "alias.yaml", `rules: [{id: JD-001, terms: [*${PRIVATE_WORD}]}]\n`);
    for (const [a, b, which] of [
      [good, join(work, "alias.yaml"), "second"],
      [join(work, "alias.yaml"), good, "first"],
    ] as const) {
      const r = run(a, b);
      expect([r.code, r.last]).toEqual([3, `ERROR term-overlap: the ${which} file does not parse as YAML`]);
      expect(r.stdout + r.stderr).not.toContain(PRIVATE_WORD);
      expect(r.stderr).toBe("");
      expect(r.stdout + r.stderr).not.toMatch(/ReferenceError|\bat .*\(|node:internal/);
    }
  });

  it("T-RDY-01 (C-F1): a file the parser accepts but the converter refuses, or a file that is not UTF-8, gives a fixed text too", () => {
    const good = file(rule('    terms: ["alpha"]\n'));
    write(work, "bomb.yaml", `a: &a [${PRIVATE_WORD}]\nrules: [{id: X, terms: *a, note: *a}]\nb: !!binary ${PRIVATE_WORD}\n`);
    const r = run(good, join(work, "bomb.yaml"));
    expect(r.code).toBe(3);
    expect(r.stdout + r.stderr).not.toContain(PRIVATE_WORD);
    expect(r.stderr).toBe("");
    // The neighbouring case: a file with an anchor and an alias that resolve is read.
    write(work, "ok.yaml", "rules:\n  - id: AA-001\n    terms: &t [omega]\n  - id: AA-002\n    terms: *t\n");
    expect(run(good, join(work, "ok.yaml")).code).toBe(0);
  });

  it("T-RDY-11 (C-F11): an explicit YAML 1.1 directive does not turn `yes` into a boolean: the shared term is found", () => {
    const a = file(rule('    terms: ["yes"]\n'));
    write(work, "v11.yaml", "%YAML 1.1\n---\nrules:\n  - id: ZZ-001\n    terms: [yes]\n");
    const r = run(a, join(work, "v11.yaml"));
    expect([r.code, r.last]).toEqual([1, 'FAIL term-overlap: 1 term also in the second file (first: AA-001: term "yes" is also in the second file)']);
    // Neighbour: another word in the same file is no overlap.
    write(work, "v11b.yaml", "%YAML 1.1\n---\nrules:\n  - id: ZZ-001\n    terms: [no]\n");
    expect(run(a, join(work, "v11b.yaml")).code).toBe(0);
  });

  it("T-RDY-11 (C-F11): a term that is a boolean or a number is refused, not turned into text", () => {
    const a = file(rule('    terms: ["yes"]\n'));
    for (const t of ["true", "12", "null"]) {
      write(work, "t.yaml", `rules:\n  - id: ZZ-001\n    terms: [${t}]\n`);
      const r = run(a, join(work, "t.yaml"));
      expect([t, r.code, r.last]).toEqual([t, 3, "ERROR term-overlap: the second file has a term that is not text"]);
    }
  });

  it("T-RDY-11 (C-F11): a file that the loader refuses (a key twice, a character that YAML forbids) is an ERROR with the same fixed text", () => {
    const a = file(rule('    terms: ["alpha"]\n'));
    write(work, "c.yaml", "rules:\n  - id: ZZ-001\n    terms: [\u0001]\n");
    expect(run(a, join(work, "c.yaml")).last).toBe("ERROR term-overlap: the second file does not parse as YAML");
  });
});

describe("P5 term-overlap.js: a slow reader", () => {
  it("gets the whole output, the result line included", () => {
    const many = file(rule(`    terms: [${Array.from({ length: 3000 }, (_, i) => `"Larkspur Analytics ${i}"`).join(", ")}]\n`));
    const r = readSlowly(work, "term-overlap.js", [many, many]);
    expect(r.lines).toHaveLength(3001);
    expect(r.last).toMatch(/^FAIL term-overlap: 3000 terms also in the second file /);
  });
});
