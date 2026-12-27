import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadRulesFile } from "../../../src/rules/load.js";
import { validateRules } from "../../../src/rules/validate.js";
import type { ValidateResult } from "../../../src/rules/validate.js";

// Fixes from the review of work orders 001 to 003: duplicate allow ids (V13),
// V08 reported once per rule, and "against" following the rule's case setting.

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "claims-lint-validate-fixes-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function run(yaml: string): ValidateResult {
  const path = join(dir, "rules.yaml");
  writeFileSync(path, yaml);
  const loaded = loadRulesFile(path);
  if (!loaded.ok) throw new Error(`loader failed: ${JSON.stringify(loaded.errors)}`);
  return validateRules(loaded);
}

function errs(yaml: string): [string, number, string][] {
  const r = run(yaml);
  if (r.ok) throw new Error("expected validation errors");
  return r.errors.map((e) => [e.code, e.line, e.message]);
}

const BASE = `schema: claims-lint/v1
rules:
  - id: JD-001
    type: forbid
    severity: error
    status: candidate
    message: "m"
    source:
      kind: external
      ref: "r"
    terms: ["a"]
    fixtures:
      must_fail:
        - text: "a"
          reason: 'JD-001 x'
      must_pass:
        - text: "b"
`;

function mutate(...pairs: [string, string][]): string {
  let s = BASE;
  for (const [from, to] of pairs) {
    if (!s.includes(from)) throw new Error(`BASE lacks ${JSON.stringify(from)}`);
    s = s.replace(from, to);
  }
  return s;
}

const DUP = (second: string): string => `schema: claims-lint/v1
rules:
  - id: JD-004
    type: forbid
    severity: error
    status: candidate
    message: "Spanish is conversational."
    source:
      kind: external
      ref: "LEDGER.md"
    terms: ["fluent"]
    allow:
      - id: JD-004-A1
        terms: ["fluent English speaker"]
        reason: "Permitted phrase."
        fixture: "A fluent English speaker with conversational Spanish."
      - id: ${second}
        terms: ["fluent in Python"]
        reason: "Permitted phrase."
        fixture: "I am fluent in Python. My Spanish is conversational."
    fixtures:
      must_fail:
        - text: "Fluent in Spanish."
          reason: "JD-004 x"
      must_pass:
        - text: "Conversational Spanish."
`;

describe("duplicate allow id", () => {
  it("is V13 at the later entry's id", () => {
    expect(errs(DUP("JD-004-A1"))).toEqual([
      ["V13", 17, 'JD-004: invalid allow entry 2: duplicate allow id "JD-004-A1"'],
    ]);
  });

  it("accepts the same file with distinct ids", () => {
    expect(run(DUP("JD-004-A2")).ok).toBe(true);
  });

  it("reports entry 3 when the first and third share an id", () => {
    const yaml = DUP("JD-004-A2").replace(
      `    fixtures:`,
      `      - id: JD-004-A1
        terms: ["fluent in Rust"]
        reason: "Permitted phrase."
        fixture: "I am fluent in Rust. My Spanish is conversational."
    fixtures:`,
    );
    expect(errs(yaml)).toEqual([
      ["V13", 21, 'JD-004: invalid allow entry 3: duplicate allow id "JD-004-A1"'],
    ]);
  });

  it("does not also report a duplicate that fails the prefix check", () => {
    const e = errs(DUP("JD-004-A1").replace(/id: JD-004-A1/g, "id: JD-009-A1"));
    expect(e).toEqual([
      ["V13", 13, 'JD-004: invalid allow entry 1: id must start with "JD-004-"'],
      ["V13", 17, 'JD-004: invalid allow entry 2: id must start with "JD-004-"'],
    ]);
  });
});

describe("duplicate and prefix errors sit at the id's own line", () => {
  // The second entry puts "id" last, so its id is on a later line than the
  // entry's "- " line.
  const IDLAST = (id: string): string => `schema: claims-lint/v1
rules:
  - id: JD-004
    type: forbid
    severity: error
    status: candidate
    message: "m"
    source:
      kind: external
      ref: "r"
    terms: ["fluent"]
    allow:
      - id: JD-004-A1
        terms: ["a"]
        reason: "r"
        fixture: "f"
      - terms: ["b"]
        reason: "r"
        fixture: "f"
        id: ${id}
    fixtures:
      must_fail:
        - text: "Fluent."
          reason: "JD-004 x"
      must_pass:
        - text: "Other."
`;

  it("duplicate id is reported at the id's line", () => {
    expect(errs(IDLAST("JD-004-A1"))).toEqual([
      ["V13", 20, 'JD-004: invalid allow entry 2: duplicate allow id "JD-004-A1"'],
    ]);
  });

  it("wrong prefix is reported at the id's line", () => {
    expect(errs(IDLAST("JD-009-A1"))).toEqual([
      ["V13", 20, 'JD-004: invalid allow entry 2: id must start with "JD-004-"'],
    ]);
  });
});

describe("an allow id on the line after its key", () => {
  // The key `id:` is on line 20, its value on line 21.
  const SPLIT = (id: string): string => `schema: claims-lint/v1
rules:
  - id: JD-004
    type: forbid
    severity: error
    status: candidate
    message: "m"
    source:
      kind: external
      ref: "r"
    terms: ["fluent"]
    allow:
      - id: JD-004-A1
        terms: ["a"]
        reason: "r"
        fixture: "f"
      - terms: ["b"]
        reason: "r"
        fixture: "f"
        id:
          ${id}
    fixtures:
      must_fail:
        - text: "Fluent."
          reason: "JD-004 x"
      must_pass:
        - text: "Other."
`;

  it("reports a duplicate id at the value's line", () => {
    expect(errs(SPLIT("JD-004-A1"))).toEqual([
      ["V13", 21, 'JD-004: invalid allow entry 2: duplicate allow id "JD-004-A1"'],
    ]);
  });

  it("reports a wrong prefix at the value's line", () => {
    expect(errs(SPLIT("JD-009-A1"))).toEqual([
      ["V13", 21, 'JD-004: invalid allow entry 2: id must start with "JD-004-"'],
    ]);
  });
});

describe("V08 once per rule", () => {
  const V08 = "JD-001: needs at least one must_fail and one must_pass fixture";

  it("empty fixtures mapping gives one error", () => {
    const yaml = BASE.replace(
      /    fixtures:\n[\s\S]*$/,
      "    fixtures: {}\n",
    );
    expect(errs(yaml)).toEqual([["V08", 12, V08]]);
  });

  it("two empty lists give one error at the first list", () => {
    const yaml = BASE.replace(
      /      must_fail:\n[\s\S]*$/,
      "      must_fail: []\n      must_pass: []\n",
    );
    expect(errs(yaml)).toEqual([["V08", 13, V08]]);
  });

  it("an empty must_fail with no must_pass key reports at must_fail", () => {
    const yaml = BASE.replace(
      /      must_fail:\n[\s\S]*$/,
      "      must_fail: []\n",
    );
    expect(errs(yaml)).toEqual([["V08", 13, V08]]);
  });

  it("two rules with empty fixtures give one error each, at their own lines", () => {
    const rule = (id: string): string => `  - id: ${id}
    type: forbid
    severity: error
    status: candidate
    message: "m"
    source: { kind: external, ref: "r" }
    terms: ["a"]
    fixtures: {}
`;
    const yaml = "schema: claims-lint/v1\nrules:\n" + rule("JD-001") + rule("JD-002");
    expect(errs(yaml)).toEqual([
      ["V08", 10, "JD-001: needs at least one must_fail and one must_pass fixture"],
      ["V08", 18, "JD-002: needs at least one must_fail and one must_pass fixture"],
    ]);
  });

  it("one empty list is still one error", () => {
    const yaml = mutate(["      must_pass:\n        - text: \"b\"\n", "      must_pass: []\n"]);
    expect(errs(yaml)).toEqual([["V08", 16, V08]]);
  });
});

describe("against follows the case setting", () => {
  const rule = (against: string, caseLine: string, near = "Spanish"): string =>
    mutate(
      [
        `    terms: ["a"]\n`,
        `    terms: ["a"]\n${caseLine}    near: { terms: [${near}], words: 6 }\n` +
          `    allow:\n      - { id: JD-001-A1, terms: ["a"], against: ["${against}"], reason: "r", fixture: "a" }\n`,
      ],
    );
  const withDefaults = (yaml: string, c: string): string =>
    yaml.replace("rules:\n", `defaults: { case: ${c} }\nrules:\n`);
  const V13 = (a: string, line: number): [string, number, string][] => [
    ["V13", line, `JD-001: invalid allow entry 1: against names "${a}", which is not a near term`],
  ];

  it("insensitive by default; the entry is kept as written", () => {
    const r = run(rule("spanish", ""));
    expect(r.ok).toBe(true);
    if (r.ok) {
      const rl = r.rules.rules[0];
      if (rl?.type !== "forbid") throw new Error("expected a forbid rule");
      expect(rl.allow[0]?.against).toEqual(["spanish"]);
    }
  });

  it("a prefix of a near term is not a match, in either direction", () => {
    expect(errs(rule("ab", "", "a"))).toEqual(V13("ab", 14));
    expect(errs(rule("a", "", "ab"))).toEqual(V13("a", 14));
  });

  it("a sensitive rule needs the exact spelling", () => {
    expect(errs(rule("spanish", "    case: sensitive\n"))).toEqual(V13("spanish", 15));
    expect(run(rule("Spanish", "    case: sensitive\n")).ok).toBe(true);
  });

  it("defaults.case sensitive applies when the rule has no case", () => {
    const e = errs(withDefaults(rule("spanish", ""), "sensitive"));
    expect(e).toEqual(V13("spanish", 15));
  });

  it("the rule's own case wins over defaults.case", () => {
    expect(run(withDefaults(rule("spanish", "    case: insensitive\n"), "sensitive")).ok).toBe(true);
  });

  it("uses simple folding, not lowercasing", () => {
    expect(run(rule("ς", "", "σ")).ok).toBe(true);
  });

  it("folds astral characters as whole code points", () => {
    expect(run(rule("\u{10428}", "", '"\u{10400}"')).ok).toBe(true);
  });

  it("a near term of . does not match any character", () => {
    expect(errs(rule("a", "", '"."'))).toEqual(V13("a", 14));
  });

  it("a near term of [ does not break the pattern", () => {
    expect(errs(rule("]", "", '"["'))).toEqual(V13("]", 14));
  });

  it("uses simple folding, not full folding", () => {
    expect(errs(rule("STRASSE", "", "Straße"))).toEqual(V13("STRASSE", 14));
  });
});

const HASHED = (ledger: string, hashes: string): string => `schema: claims-lint/v1
${ledger}
rules:
  - id: JD-901
    type: forbid
    severity: error
    status: candidate
    message: x
    source: {kind: ledger_row, row: x${hashes}}
    terms: [x]
    fixtures: {must_fail: [{text: x, reason: 'JD-901 forbidden term "x"'}], must_pass: [{text: y}]}
`;

describe("a bad ledger setting does not change the hash columns", () => {
  it("an invalid key_column gives only its own error", () => {
    expect(
      errs(HASHED("ledger: {key_column: [], hash_columns: [x]}", ', hashes: {x: "sha256:<...>"}')),
    ).toEqual([["V03", 2, 'top level: invalid key_column "[]"']]);
  });

  it("an invalid path gives only its own error", () => {
    expect(
      errs(HASHED("ledger: {path: 5, hash_columns: [x]}", ', hashes: {x: "sha256:<...>"}')),
    ).toEqual([["V03", 2, 'top level: invalid path "5"']]);
  });

  it("an invalid hash_columns gives only its own error, and no V10", () => {
    expect(errs(HASHED("ledger: {hash_columns: []}", ""))).toEqual([
      ["V03", 2, 'top level: invalid hash_columns "[]"'],
    ]);
  });

  it("with no ledger the default columns still apply", () => {
    expect(
      errs(HASHED("", ', hashes: {Permitted: "sha256:<...>", Forbidden: "sha256:<...>"}')),
    ).toEqual([["V10", 9, 'JD-901: ledger source lacks a hash for "Status"']]);
  });
});

describe("a key that is a collection", () => {
  it("at the top level is reported at its own line", () => {
    const src = BASE + "? [a, b]\n: x\n";
    const line = src.split("\n").length - 2;
    expect(errs(src)).toEqual([["V02", line, 'unknown key "[ a, b ]" in top level']]);
  });

  it("inside a rule is reported at its own line and names the rule", () => {
    const src = mutate(['    message: "m"\n', '    message: "m"\n    ? {a: 1}\n    : x\n']);
    const line = src.split("\n").findIndex((l) => l.includes("? {a: 1}")) + 1;
    expect(errs(src)).toEqual([["V02", line, 'unknown key "{ a: 1 }" in JD-001']]);
  });
});

// Keys that are not strings (DESIGN.md 1.1) are decided from the YAML pair.
function lineOfText(src: string, needle: string, nth = 1): number {
  let seen = 0;
  const lines = src.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if ((lines[i] ?? "").includes(needle) && ++seen === nth) return i + 1;
  }
  throw new Error(`no line has ${needle}`);
}

describe("a key that is not a string", () => {
  it("every kind at the top level is a V02 at its own line, named as written", () => {
    const src =
      BASE +
      "? [0x10]\n: x\n? {2: a, 1: b}\n: x\n? [TRUE]\n: x\n? [~]\n: x\n? [1.00]\n: x\n? [&x a, *x]\n: x\nnull: x\n";
    const first = BASE.split("\n").length;
    const names = ["[ 0x10 ]", "{ 2: a, 1: b }", "[ TRUE ]", "[ ~ ]", "[ 1.00 ]", "[ &x a, *x ]"];
    expect(errs(src)).toEqual([
      ...names.map((n, i): [string, number, string] => ["V02", first + 2 * i, `unknown key "${n}" in top level`]),
      ["V02", first + 12, 'unknown key "null" in top level'],
    ]);
  });

  it("scalar keys inside a rule are named as written", () => {
    const src = mutate(['    message: "m"\n', '    message: "m"\n    TRUE: x\n    0x10: x\n    1.0: x\n    ~: x\n']);
    const l = lineOfText(src, "TRUE: x");
    expect(errs(src)).toEqual([
      ["V02", l, 'unknown key "TRUE" in JD-001'],
      ["V02", l + 1, 'unknown key "0x10" in JD-001'],
      ["V02", l + 2, 'unknown key "1.0" in JD-001'],
      ["V02", l + 3, 'unknown key "~" in JD-001'],
    ]);
  });

  it('a quoted "1.0" is the column and a plain 1.0 is a V02', () => {
    const ledger = 'ledger: {hash_columns: ["1.0"]}';
    expect(run(HASHED(ledger, ', hashes: {"1.0": "sha256:<...>"}')).ok).toBe(true);
    const src = HASHED(ledger, ', hashes: {1.0: "sha256:<...>"}');
    const l = lineOfText(src, "source:");
    expect(errs(src)).toEqual([
      ["V02", l, 'unknown key "1.0" in JD-901'],
      ["V10", l, 'JD-901: ledger source lacks a hash for "1.0"'],
    ]);
  });

  it("a list key never satisfies a column named like it, and two of them are two V02s", () => {
    const src = HASHED('ledger: {hash_columns: ["[ a ]"]}', ", hashes: {? [a] : x, ? [a] : y}");
    const l = lineOfText(src, "source:");
    expect(errs(src)).toEqual([
      ["V02", l, 'unknown key "[ a ]" in JD-901'],
      ["V02", l, 'unknown key "[ a ]" in JD-901'],
      ["V10", l, 'JD-901: ledger source lacks a hash for "[ a ]"'],
    ]);
  });

  it("a string key and a list key that print alike are two V02s", () => {
    const src = BASE + '"[ a ]": x\n? [a]\n: y\n';
    const l = BASE.split("\n").length;
    expect(errs(src)).toEqual([
      ["V02", l, 'unknown key "[ a ]" in top level'],
      ["V02", l + 1, 'unknown key "[ a ]" in top level'],
    ]);
  });

  it("a list key inside a mapping key is one V02", () => {
    const src = BASE + "? {? [a]: b}\n: x\n";
    expect(errs(src)).toEqual([
      ["V02", BASE.split("\n").length, 'unknown key "{ ? [ a ] : b }" in top level'],
    ]);
  });

  it("a list holding a quoted string with a space is named as written", () => {
    const src = BASE + '? [1, "x y"]\n: x\n';
    expect(errs(src)).toEqual([
      ["V02", BASE.split("\n").length, 'unknown key "[ 1, "x y" ]" in top level'],
    ]);
  });
});

describe("an anchor under a key that is not a string", () => {
  it("in the key still resolves, so every other error is reported", () => {
    const src = BASE + "? [&x a]\n: 1\nzz: *x\n";
    const l = BASE.split("\n").length;
    expect(errs(src)).toEqual([
      ["V02", l, 'unknown key "[ &x a ]" in top level'],
      ["V02", l + 2, 'unknown key "zz" in top level'],
    ]);
  });

  it("in the value still resolves, so every other error is reported", () => {
    const src = BASE + "? [a]\n: &y {k: v}\nqq: *y\n";
    const l = BASE.split("\n").length;
    expect(errs(src)).toEqual([
      ["V02", l, 'unknown key "[ a ]" in top level'],
      ["V02", l + 2, 'unknown key "qq" in top level'],
    ]);
  });
});

describe("an alias used as a key", () => {
  const top = BASE.split("\n").length;
  const cases: [string, string, string][] = [
    ["x-n: &n 5\n*n : x\n", "x-n", "*n"],
    ["x-t: &t [a]\n? *t\n: x\n", "x-t", "*t"],
    ["x-s: &s foo\n*s : x\n", "x-s", "*s"],
  ];
  for (const [add, plain, alias] of cases) {
    it(`${alias} is an unknown key whatever it names`, () => {
      expect(errs(BASE + add)).toEqual([
        ["V02", top, `unknown key "${plain}" in top level`],
        ["V02", top + 1, `unknown key "${alias}" in top level`],
      ]);
    });
  }
});

describe("printing a list or mapping key", () => {
  const top = BASE.split("\n").length;

  it("an alias inside prints as *name", () => {
    expect(errs(BASE + "x-n: &x a\n? [*x]\n: y\n")).toEqual([
      ["V02", top, 'unknown key "x-n" in top level'],
      ["V02", top + 1, 'unknown key "[ *x ]" in top level'],
    ]);
  });

  it("comments on or inside the key are not printed", () => {
    expect(errs(BASE + "? [a, b] # c\n: x\n? # d\n  [a, b]\n: x\n? [a, # e\n  b]\n: x\n")).toEqual([
      ["V02", top, 'unknown key "[ a, b ]" in top level'],
      ["V02", top + 3, 'unknown key "[ a, b ]" in top level'],
      ["V02", top + 5, 'unknown key "[ a, b ]" in top level'],
    ]);
  });

  it("a quoted string keeps its # and its spaces", () => {
    expect(errs(BASE + '? ["a  # b", c]\n: x\n')).toEqual([
      ["V02", top, 'unknown key "[ "a  # b", c ]" in top level'],
    ]);
  });
});

describe("hash_columns listing a name twice", () => {
  it("is one V03 at the list's line and no V10", () => {
    expect(errs(HASHED("ledger: {hash_columns: [x, x]}", ""))).toEqual([
      ["V03", 2, 'top level: invalid hash_columns "["x","x"]"'],
    ]);
  });

  it("names that differ only in case are two columns", () => {
    const src = HASHED(
      "ledger: {hash_columns: [Status, status]}",
      ', hashes: {Status: "sha256:<...>", status: "sha256:<...>"}',
    );
    expect(run(src).ok).toBe(true);
  });
});

describe("a hash column called __proto__", () => {
  it("keeps its hash as an own property", () => {
    const r = run(
      HASHED("ledger: {hash_columns: [__proto__]}", ', hashes: {__proto__: "sha256:<...>"}'),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const source = r.rules.rules[0]?.source;
    if (source?.kind !== "ledger_row") throw new Error("expected a ledger_row source");
    expect(Object.getOwnPropertyNames(source.hashes)).toEqual(["__proto__"]);
    expect(Object.getOwnPropertyDescriptor(source.hashes, "__proto__")?.value).toBe("sha256:<...>");
  });
});
