import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadRulesFile } from "../../../src/rules/load.js";
import type { LoadResult } from "../../../src/rules/load.js";

// The Jane Doe rules file of DESIGN.md 1.8, copied verbatim.
const JANE_DOE = String.raw`
schema: claims-lint/v1
ledger:
  path: LEDGER.md
  key_column: Claim
  hash_columns: [Status, Permitted, Forbidden]
defaults:
  case: insensitive
  near_words: 8
  require_window: paragraph
  newline_is_boundary: false

rules:
  - id: JD-001
    type: forbid
    severity: error
    status: approved
    message: "Superlatives the ledger does not support."
    source:
      kind: external
      ref: "LEDGER.md, section Words she never uses"
    approved: { by: "Jane Doe", date: "2026-10-25" }
    terms: ["single-handedly", "best-in-class", "world-class"]
    fixtures:
      must_fail:
        - text: "I single-handedly rebuilt the reporting stack."
          reason: 'JD-001 forbidden term "single-handedly"'
        - text: "We shipped a best-in-class pipeline."
          reason: 'JD-001 forbidden term "best-in-class"'
        - text: "A world-class data team."
          reason: 'JD-001 forbidden term "world-class"'
      must_pass:
        - text: "I rebuilt the reporting stack with two colleagues."
    known_limits:
      - limit: L8
        text: "A wоrld-class data team."      # Cyrillic o
        expect: pass
      - limit: L4
        text: "I rebuilt the reporting stack by myself."
        expect: pass

  - id: JD-002
    type: require_with
    severity: error
    status: approved
    message: "A Larkspur résumé header names the staffing vendor."
    source:
      kind: ledger_row
      row: "Larkspur Analytics"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Jane Doe", date: "2026-10-25" }
    when: ["Larkspur"]
    with:
      - ["Quillon Talent"]
    window: line
    lines: { only: [dated] }
    fixtures:
      must_fail:
        - text: "Larkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023"
          reason: 'JD-002 "Larkspur" without "Quillon Talent" in the same line'
        - text: "Larkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023\nContract role, placed through Quillon Talent."   # same segment, different line
          reason: 'JD-002 "Larkspur" without "Quillon Talent" in the same line'
        - text: "Larkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023\n- Placed by Quillon Talent."
          reason: 'JD-002 "Larkspur" without "Quillon Talent" in the same line'
      must_pass:
        - text: "Larkspur Analytics (Quillon Talent), Senior Data Engineer, 05/2019 - 03/2023"
        - text: "I rebuilt the reporting stack at Larkspur Analytics."   # prose, not a header

  - id: JD-003
    type: ceiling
    severity: error
    status: approved
    message: "Mentoring ceiling is five, stated as a range."
    source:
      kind: ledger_row
      row: "Mentoring"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Jane Doe", date: "2026-10-25" }
    nouns: ["engineers", "engineer", "developers"]
    max: 5
    gap_words: 2
    near: { terms: ["mentored", "mentoring", "mentor"], words: 3 }
    bare_upper_bound: advisory
    fixtures:
      must_fail:
        - text: "Mentored 6 engineers."
          reason: 'JD-003 6 exceeds ceiling 5 in "6 engineers"'
        - text: "Mentored six junior engineers."
          reason: 'JD-003 6 exceeds ceiling 5 in "six junior engineers"'
        - text: "Mentored 5+ engineers."
          reason: 'JD-003 5+ exceeds ceiling 5 in "5+ engineers"'
        - text: "Mentored 3-12 developers."
          reason: 'JD-003 12 exceeds ceiling 5 in "3-12 developers"'
        - text: "Mentoring a 6-engineer team."              # number inside a hyphenated word
          reason: 'JD-003 6 exceeds ceiling 5 in "6-engineer"'
        - text: "A mentor to 7 engineers."
          reason: 'JD-003 7 exceeds ceiling 5 in "7 engineers"'
        - text: "Mentored five engineers."
          reason: 'JD-003 upper bound 5 stated without a range in "five engineers"'
          severity: advisory
        - text: "Mentored w1 w2 w3 6 engineers."          # boundary: exactly 3 words between
          reason: 'JD-003 6 exceeds ceiling 5 in "6 engineers"'
      must_pass:
        - text: "Mentored three to five engineers."
        - text: "Mentored 3-5 engineers."
        - text: "Larkspur had 400 engineers."              # no context term
        - text: "Mentored w1 w2 w3 w4 6 engineers."       # boundary: 4 words between
    known_limits:
      - limit: L5
        text: "Mentored many engineers."
        expect: pass
      - limit: L9
        text: "Mentored seis engineers."
        expect: pass

  - id: JD-004
    type: forbid
    severity: error
    status: approved
    message: "Spanish is conversational."
    source:
      kind: ledger_row
      row: "Spanish"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Jane Doe", date: "2026-10-25" }
    terms: ["fluent", "bilingual", "native"]
    near: { terms: ["Spanish"], words: 6 }
    allow:
      - id: JD-004-A1
        terms: ["native English speaker"]
        against: ["Spanish"]
        reason: "The Spanish row permits stating English as her native language."
        fixture: "Native English speaker with conversational Spanish."
    fixtures:
      must_fail:
        - text: "Fluent in Spanish."
          reason: 'JD-004 "Fluent" near "Spanish" (distance 1, limit 6)'
        - text: "Bilingual (English and Spanish)."
          reason: 'JD-004 "Bilingual" near "Spanish" (distance 2, limit 6)'
        - text: "Spanish (native)."
          reason: 'JD-004 "native" near "Spanish" (distance 0, limit 6)'
        - text: "Fluent, e.g. in Spanish."                 # abbreviation does not end the segment
          reason: 'JD-004 "Fluent" near "Spanish" (distance 2, limit 6)'
        - text: "Fluent w1 w2 w3 w4 w5 w6 Spanish."
          reason: 'JD-004 "Fluent" near "Spanish" (distance 6, limit 6)'
      must_pass:
        - text: "Conversational Spanish."
        - text: "I am fluent in Python. My Spanish is conversational."
        - text: "Fluent w1 w2 w3 w4 w5 w6 w7 Spanish."
    known_limits:
      - limit: L2
        text: "I am not fluent in Spanish."
        expect: fail
      - limit: L3
        text: "I speak Spanish. I am fluent."
        expect: pass

  - id: JD-007
    type: forbid
    severity: advisory
    status: approved
    case: sensitive
    message: "Her title was Senior Data Engineer."
    source:
      kind: ledger_row
      row: "Job titles"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Jane Doe", date: "2026-10-25" }
    terms: ["Director"]
    fixtures:
      must_fail:
        - text: "Director of Data, Larkspur Analytics."
          reason: 'JD-007 forbidden term "Director"'
      must_pass:
        - text: "I reported to the director of analytics."
    known_limits:
      - limit: L1
        text: "Chief Data Officer, Larkspur Analytics."   # false, but no rule covers it
        expect: pass
`.slice(1);

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "claims-lint-load-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function load(content: string | Uint8Array, name = "rules.yaml"): LoadResult {
  const file = join(dir, name);
  writeFileSync(file, content);
  return loadRulesFile(file);
}

function ok(r: LoadResult) {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r.errors)}`);
  return r;
}

function errs(r: LoadResult) {
  if (r.ok) throw new Error("expected errors, got ok");
  return r.errors;
}

/** 1-based line of the first line that starts with `needle` (after indentation). */
function lineOf(text: string, needle: string, nth = 1): number {
  let seen = 0;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if ((lines[i] ?? "").trimStart().startsWith(needle) && ++seen === nth) {
      return i + 1;
    }
  }
  throw new Error(`no line starts with ${needle}`);
}

describe("Jane Doe rules file (DESIGN.md 1.8)", () => {
  it("loads with 5 rules and the right lines", () => {
    const r = ok(load(JANE_DOE));
    const value = r.value as { schema: string; rules: unknown[] };
    expect(value.schema).toBe("claims-lint/v1");
    expect(value.rules).toHaveLength(5);

    expect(r.nodes.get("schema")).toEqual({ line: 1, style: "plain" });
    expect(r.keyLines.get("schema")).toBe(1);
    expect(r.nodes.get("rules[1].lines")?.line).toBe(
      lineOf(JANE_DOE, "lines: { only"),
    );
    expect(r.keyLines.get("rules[1].lines")).toBe(
      lineOf(JANE_DOE, "lines: { only"),
    );
    // JD-004 is the fourth rule; its allow entry has `against: ["Spanish"]`.
    expect(r.nodes.get("rules[3].allow[0].against[0]")).toEqual({
      line: lineOf(JANE_DOE, "against:"),
      style: "quoted",
    });
    expect(r.nodes.get("rules[0].id")?.line).toBe(lineOf(JANE_DOE, "- id: JD-001"));
    expect(r.nodes.get("rules[3].near.terms[0]")?.style).toBe("quoted");
    expect(r.nodes.get("rules[2].max")).toEqual({
      line: lineOf(JANE_DOE, "max: 5"),
      style: "plain",
    });
    expect(
      r.nodes.get("rules[0].fixtures.must_fail[1].reason")?.line,
    ).toBe(lineOf(JANE_DOE, "reason: 'JD-001 forbidden term \"best-in-class\"'"));
    expect(r.nodes.get("")).toEqual({ line: 1 });
  });
});

describe("core schema", () => {
  it("keeps no, on, yes and an unquoted date as strings; numbers stay numbers", () => {
    const r = ok(
      load("a: no\nb: on\nc: yes\nd: 2026-10-25\nmax: 5\ne: true\n"),
    );
    expect(r.value).toEqual({
      a: "no",
      b: "on",
      c: "yes",
      d: "2026-10-25",
      max: 5,
      e: true,
    });
  });

  it("reports scalar style", () => {
    const r = ok(
      load(
        'plain: 2026-10-25\ndq: "2026-10-25"\nsq: \'x\'\nlit: |\n  a\n  b\nfold: >\n  c\n',
      ),
    );
    expect(r.nodes.get("plain")?.style).toBe("plain");
    expect(r.nodes.get("dq")?.style).toBe("quoted");
    expect(r.nodes.get("sq")?.style).toBe("quoted");
    expect(r.nodes.get("lit")).toEqual({ line: 4, style: "block" });
    expect(r.nodes.get("fold")).toEqual({ line: 7, style: "block" });
    // Collections carry no style.
    expect(ok(load("a: [1]\n")).nodes.get("a")).toEqual({ line: 1 });
  });
});

describe("duplicate keys (V16)", () => {
  it("inside the third rule", () => {
    const src = [
      "schema: claims-lint/v1",
      "rules:",
      "  - id: A",
      "  - id: B",
      "  - id: C",
      "    terms: [x]",
      "    type: forbid",
      "    terms: [y]",
      "",
    ].join("\n");
    expect(errs(load(src))).toEqual([
      { code: "V16", line: 8, message: 'duplicate key "terms"' },
    ]);
  });

  it("at the top level", () => {
    const src = "schema: a\nrules: []\nschema: b\n";
    expect(errs(load(src))).toEqual([
      { code: "V16", line: 3, message: 'duplicate key "schema"' },
    ]);
  });
});

describe("keys inside keys", () => {
  it("a duplicate inside a mapping key is named by its key", () => {
    expect(errs(load('? {a: x, "a": y}\n: z\n'))).toEqual([
      { code: "V16", line: 1, message: 'duplicate key "a"' },
    ]);
  });

  it("a key that is not a string is left out of the value", () => {
    const r = ok(load("a: 1\n? [b]\n: 2\n__proto__: 3\n"));
    expect(Object.getOwnPropertyNames(r.value)).toEqual(["a", "__proto__"]);
    expect(r.nonStringKeys).toEqual([{ parent: "", name: "[ b ]", line: 2 }]);
  });
});

describe("an anchor inside a key that is not a string", () => {
  it("still resolves for an alias elsewhere", () => {
    expect(ok(load("? [&x a]\n: 1\nzz: *x\n")).value).toEqual({ zz: "a" });
  });
});

describe("invalid YAML (V20)", () => {
  it("a tab used for indentation", () => {
    const src = "a:\n\tb: 1\n";
    const e = errs(load(src));
    expect(e.length).toBeGreaterThan(0);
    expect(e[0]?.code).toBe("V20");
    expect(e[0]?.line).toBe(2);
    expect(e[0]?.message.startsWith("invalid YAML: ")).toBe(true);
    expect(e[0]?.message).not.toContain("\n");
  });

  it("an unclosed quote", () => {
    const src = 'a: 1\nb: "never closed\nc: 3\n';
    const e = errs(load(src));
    expect(e[0]?.code).toBe("V20");
    expect(e[0]?.line).toBe(2);
    expect(e[0]?.message.startsWith("invalid YAML: ")).toBe(true);
  });

  it("two documents", () => {
    const src = "a: 1\n---\nb: 2\n";
    expect(errs(load(src))).toEqual([
      { code: "V20", line: 2, message: "invalid YAML: more than one document" },
    ]);
  });

  it("sorts errors by line when the parser reports them out of order", () => {
    expect(errs(load("a: !nope 1\nb: 1\nb: 2\n"))).toEqual([
      { code: "V20", line: 1, message: "invalid YAML: Unresolved tag: !nope" },
      { code: "V16", line: 3, message: 'duplicate key "b"' },
    ]);
  });

  it("sorts errors by line number, not as text", () => {
    const src = "\na: !nope 1\n" + "\n".repeat(7) + "b: 1\nb: 2\n";
    expect(errs(load(src))).toEqual([
      { code: "V20", line: 2, message: "invalid YAML: Unresolved tag: !nope" },
      { code: "V16", line: 11, message: 'duplicate key "b"' },
    ]);
  });

  it("sorts two-digit and three-digit line numbers as numbers", () => {
    const src = "\n".repeat(10) + "a: !nope 1\n" + "\n".repeat(87) + "b: 1\nb: 2\n";
    expect(errs(load(src))).toEqual([
      { code: "V20", line: 11, message: "invalid YAML: Unresolved tag: !nope" },
      { code: "V16", line: 100, message: 'duplicate key "b"' },
    ]);
  });

  it("sorts errors on the same line by code", () => {
    expect(errs(load('x: { a: "p" "q", c: 1, c: 2 }\n'))).toEqual([
      { code: "V16", line: 1, message: 'duplicate key "c"' },
      {
        code: "V20",
        line: 1,
        message: "invalid YAML: Unexpected double-quoted-scalar at node end",
      },
    ]);
  });
});

describe("encoding and line endings", () => {
  const src = "schema: x\nrules:\n  - id: A\n    note: \"é\"\n";

  it("a BOM is ignored", () => {
    const plain = ok(load(src));
    const bom = ok(load("\uFEFF" + src, "bom.yaml"));
    expect(bom.value).toEqual(plain.value);
    expect(bom.nodes).toEqual(plain.nodes);
    expect(bom.keyLines).toEqual(plain.keyLines);
  });

  it("CRLF and CR line endings give the same value and lines", () => {
    const plain = ok(load(src));
    for (const eol of ["\r\n", "\r"]) {
      const r = ok(load(src.replace(/\n/g, eol), "eol.yaml"));
      expect(r.value).toEqual(plain.value);
      expect(r.nodes).toEqual(plain.nodes);
      expect(r.keyLines).toEqual(plain.keyLines);
    }
  });

  it("Jane Doe with a BOM and CRLF gives the same lines", () => {
    const plain = ok(load(JANE_DOE));
    const r = ok(load("\uFEFF" + JANE_DOE.replace(/\n/g, "\r\n"), "jd.yaml"));
    expect(r.value).toEqual(plain.value);
    expect(r.nodes).toEqual(plain.nodes);
  });
});

describe("unreadable files (NSZ-01)", () => {
  it("a missing file", () => {
    const file = join(dir, "missing.yaml");
    expect(errs(loadRulesFile(file))).toEqual([
      {
        code: "NSZ-01",
        line: null,
        message: `cannot read rules file "${file}": not found`,
      },
    ]);
  });

  it("bytes that are not UTF-8", () => {
    const r = load(new Uint8Array([0xff, 0xfe, 0x00]), "bad.yaml");
    expect(errs(r)).toEqual([
      {
        code: "NSZ-01",
        line: null,
        message: `cannot read rules file "${join(dir, "bad.yaml")}": not valid UTF-8`,
      },
    ]);
  });

  it("a directory", () => {
    const sub = join(dir, "sub");
    mkdirSync(sub);
    expect(errs(loadRulesFile(sub))[0]?.message).toBe(
      `cannot read rules file "${sub}": is a directory`,
    );
  });
});

describe("aliases", () => {
  const FILE = `schema: claims-lint/v1
rules:
  - id: JD-001
    approved: &ap { by: "Jane Doe", date: "2026-01-05" }
  - id: JD-002
    approved: *ap
`;

  it("records every node under the alias at the alias's line", () => {
    const r = ok(load(FILE));
    expect(r.nodes.get("rules[1].approved")).toEqual({ line: 6 });
    expect(r.nodes.get("rules[1].approved.by")).toEqual({ line: 6, style: "quoted" });
    expect(r.nodes.get("rules[1].approved.date")).toEqual({ line: 6, style: "quoted" });
    expect(r.keyLines.get("rules[1].approved.date")).toBe(6);
    expect(r.nodes.get("rules[0].approved.date")).toEqual({ line: 4, style: "quoted" });
  });

  it("keeps each scalar's own style", () => {
    const r = ok(load("a: &x { p: 1, q: 'z' }\nb: *x\n"));
    expect(r.nodes.get("b.p")).toEqual({ line: 2, style: "plain" });
    expect(r.nodes.get("b.q")).toEqual({ line: 2, style: "quoted" });
  });

  it("ends on a file that refers to itself", () => {
    const r = ok(load("a: &r\n  - *r\n"));
    expect(r.nodes.get("a[0]")).toEqual({ line: 2 });
    expect(r.nodes.has("a[0][0]")).toBe(false);
  });
});

describe("tags outside the core schema (V20)", () => {
  const CASES: [string, string][] = [
    ["x: !!binary aGk=\n", "binary"],
    ["!!merge <<: { a: 1 }\n", "merge"],
    ["x: !!omap [a: 1]\n", "omap"],
    ["x: !!pairs [a: 1]\n", "pairs"],
    ["x: !!set {a, b}\n", "set"],
    ["x: !!timestamp 2026-01-01\n", "timestamp"],
  ];
  for (const [src, name] of CASES) {
    it(`!!${name} is one V20 at its line`, () => {
      expect(errs(load("a: 1\n" + src))).toEqual([
        {
          code: "V20",
          line: 2,
          message: `invalid YAML: Unresolved tag: tag:yaml.org,2002:${name}`,
        },
      ]);
    });
  }

  it("the seven core tags load", () => {
    const r = ok(
      load(
        "a: !!str 1\nb: !!int 2\nc: !!float 3.5\nd: !!bool true\ne: !!null ~\nf: !!seq [1]\ng: !!map {h: 1}\n",
      ),
    );
    expect(r.value).toEqual({ a: "1", b: 2, c: 3.5, d: true, e: null, f: [1], g: { h: 1 } });
  });
});

describe("an alias used as a key", () => {
  it("is left out of the converted value, even when it names a string", () => {
    const r = ok(load("foo: 1\nx: &s foo\n*s : 2\n"));
    expect(r.value).toEqual({ foo: 1, x: "foo" });
    expect(r.nonStringKeys).toEqual([{ parent: "", name: "*s", line: 3 }]);
  });

  it("with no anchor, or one set only later, is still V20", () => {
    for (const src of ["a: 1\n*nope : 2\n", "a: 1\n*nope : &nope 2\n"]) {
      expect(errs(load(src))).toEqual([
        {
          code: "V20",
          line: 1,
          message: "invalid YAML: Unresolved alias (the anchor must be set before the alias): nope",
        },
      ]);
    }
  });

  it("may name the mapping it is in", () => {
    const r = ok(load("m: &m\n  *m : 1\n  b: 2\n"));
    expect(r.value).toEqual({ m: { b: 2 } });
    expect(r.nonStringKeys).toEqual([{ parent: "m", name: "*m", line: 2 }]);
  });

  // Searching the document once per alias key took about 37 s here; the
  // runner's 5 s limit fails that, with room to spare for a slow machine.
  it("8,000 of them load without a search of the document for each", () => {
    const n = 8000;
    const src = "k: &k zz\n" + Array.from({ length: n }, (_, i) => `m${i}: { *k : x }\n`).join("");
    expect(ok(load(src)).nonStringKeys).toHaveLength(n);
  });
});

describe("path", () => {
  it("is returned exactly as given", () => {
    const prev = process.cwd();
    process.chdir(dir);
    try {
      writeFileSync("r.yaml", "a: 1\n");
      const r = loadRulesFile("./r.yaml");
      expect(r.path).toBe("./r.yaml");
      expect(ok(r).value).toEqual({ a: 1 });
      const missing = loadRulesFile("nope/x.yaml");
      expect(missing.path).toBe("nope/x.yaml");
      expect(errs(missing)[0]?.message).toBe(
        'cannot read rules file "nope/x.yaml": not found',
      );
    } finally {
      process.chdir(prev);
    }
  });
});

describe("characters YAML forbids (V20)", () => {
  const VALID = "schema: claims-lint/v1\nrules: []\n";

  it("a NUL in a comment is reported at its line, and nothing is parsed", () => {
    expect(errs(load("# a\u0000b\n" + VALID))).toEqual([
      { code: "V20", line: 1, message: "invalid YAML: character U+0000 is not allowed" },
    ]);
  });

  it("one error per line, naming the first character on it", () => {
    const src = "schema: claims-lint/v1\n# x\n# a\u0001b\nrules: []\n# \u0080 \u0001\n";
    expect(errs(load(src))).toEqual([
      { code: "V20", line: 3, message: "invalid YAML: character U+0001 is not allowed" },
      { code: "V20", line: 5, message: "invalid YAML: character U+0080 is not allowed" },
    ]);
  });

  it("a tab, U+0085 and U+00A0 inside a quoted value are allowed", () => {
    const r = ok(load('message: "a\tb\u0085c d"\n'));
    expect(r.value).toEqual({ message: "a\tb\u0085c d" });
  });

  it("an escape written as backslash-zero is two printable characters", () => {
    const r = ok(load('msg: "a\\0b"\n'));
    expect(r.value).toEqual({ msg: "a\u0000b" });
  });
});
