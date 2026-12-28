import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadRulesFile } from "../../../src/rules/load.js";
import { validateRules } from "../../../src/rules/validate.js";

// T-VAL for V18 (DESIGN.md 1.7, 3.3): an allow entry none of whose matches in its own
// fixture covers an occurrence of one of the rule's terms.

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "claims-lint-v18-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** [code, line, message] of each error; an empty list when the file is valid. */
function errs(yaml: string): [string, number, string][] {
  const path = join(dir, "rules.yaml");
  writeFileSync(path, yaml);
  const loaded = loadRulesFile(path);
  if (!loaded.ok) throw new Error(`loader failed: ${JSON.stringify(loaded.errors)}`);
  const r = validateRules(loaded);
  return r.ok ? [] : r.errors.map((e) => [e.code, e.line, e.message]);
}

const HEAD = (id: string, extra = ""): string => `  - id: ${id}
    severity: error
    status: candidate
    message: "m"
    source: { kind: external, ref: "r" }
${extra}`;

const FIXTURES = (id: string): string => `    fixtures:
      must_fail:
        - text: "x"
          reason: "${id} x"
      must_pass:
        - text: "y"
`;

/** One forbid rule JD-001 (terms: single-handedly) with one allow entry on line 13. */
function forbidFile(entryTerms: string, fixture: string, over: { head?: string; top?: string } = {}): string {
  return (
    `schema: claims-lint/v1\n${over.top ?? ""}rules:\n` +
    HEAD("JD-001", over.head ?? "    type: forbid\n") +
    `    terms: ["single-handedly"]\n    allow:\n      - id: JD-001-A1\n        terms: ${entryTerms}\n` +
    `        reason: "r"\n        fixture: ${JSON.stringify(fixture)}\n` +
    FIXTURES("JD-001")
  );
}

/** The V18 error for an entry: at the line of the entry's `- id:`, counted in the file itself. */
const V18 = (yaml: string, id = "JD-001", allow = "JD-001-A1"): [string, number, string] => {
  const line = yaml.split("\n").findIndex((l) => l.includes(`- id: ${allow}`)) + 1;
  if (line === 0) throw new Error(`no entry ${allow}`);
  return ["V18", line, `${id}: allow "${allow}" masks nothing in its fixture`];
};

describe("T-VAL V18: an entry that permits nothing in its own fixture", () => {
  it("is valid when the match covers an anchor term", () => {
    expect(errs(forbidFile('["single-handedly rebuilt"]', "I single-handedly rebuilt the stack."))).toEqual([]);
  });

  it("is V18, at the entry's line, when the fixture holds no term of the rule", () => {
    const yaml = forbidFile('["single-handedly rebuilt"]', "I rebuilt the reporting stack.");
    expect(errs(yaml)).toEqual([V18(yaml)]);
    expect(V18(yaml)[1]).toBe(11);
  });

  it("is V18 when the entry fits the text but covers no term of the rule", () => {
    const text = "I single-handedly rebuilt it. We rebuilt the stack.";
    const yaml = forbidFile('["rebuilt the stack"]', text);
    expect(errs(yaml)).toEqual([V18(yaml)]);
  });

  it("is V18 when the match overlaps a term only in part (T-ALLOW-03)", () => {
    for (const entry of ['["handedly rebuilt"]', '["I single-handed"]', '["I single-"]']) {
      const yaml = forbidFile(entry, "I single-handedly rebuilt it.");
      expect(errs(yaml)).toEqual([V18(yaml)]);
    }
  });

  it("is valid when the match covers the term exactly, or a term among several matches", () => {
    expect(errs(forbidFile('["single-handedly"]', "I single-handedly rebuilt it."))).toEqual([]);
    expect(errs(forbidFile('["nothing here", "world single-handedly"]', "A world single-handedly done."))).toEqual([]);
  });

  it("is valid when the match covers a near term", () => {
    const yaml =
      "schema: claims-lint/v1\nrules:\n" +
      HEAD("JD-004", "    type: forbid\n") +
      '    terms: ["fluent"]\n    near: { terms: ["Spanish"], words: 6 }\n    allow:\n' +
      '      - id: JD-004-A1\n        terms: ["conversational Spanish"]\n        reason: "r"\n' +
      '        fixture: "Conversational Spanish only."\n' +
      FIXTURES("JD-004");
    expect(errs(yaml)).toEqual([]);
    // Neither the anchor nor the near term is inside the match.
    const dead = yaml.replace("Conversational Spanish only.", "Spanish is conversational.");
    expect(errs(dead)).toEqual([V18(dead, "JD-004", "JD-004-A1")]);
    // A near term that `against` leaves out is never masked by the entry (DESIGN.md 3.2).
    const other = (against: string): string =>
      yaml.replace('["Spanish"], words', '["Spanish", "French"], words').replace('        reason: "r"\n        fixture: "Conv', `        against: ["${against}"]\n        reason: "r"\n        fixture: "Conv`);
    expect(errs(other("Spanish"))).toEqual([]);
    expect(errs(other("French"))).toEqual([V18(other("French"), "JD-004", "JD-004-A1")]);
  });

  it("is valid when the match covers a noun of a ceiling rule, and V18 when it does not", () => {
    const yaml = (fixture: string): string =>
      "schema: claims-lint/v1\nrules:\n" +
      HEAD("JD-003", "    type: ceiling\n") +
      '    nouns: ["engineers"]\n    max: 5\n    allow:\n' +
      '      - id: JD-003-A1\n        terms: ["engineers in training"]\n        reason: "r"\n' +
      `        fixture: ${JSON.stringify(fixture)}\n` +
      FIXTURES("JD-003");
    expect(errs(yaml("Mentored engineers in training."))).toEqual([]);
    expect(errs(yaml("Mentored engineers."))).toEqual([V18(yaml("Mentored engineers."), "JD-003", "JD-003-A1")]);
  });

  it("follows the rule's case setting, and the file's when the rule has none", () => {
    const sens = forbidFile('["single-handedly rebuilt"]', "I Single-Handedly rebuilt it.", { head: "    type: forbid\n    case: sensitive\n" });
    expect(errs(sens)).toEqual([V18(sens)]);
    expect(errs(forbidFile('["single-handedly rebuilt"]', "I Single-Handedly rebuilt it."))).toEqual([]);
    const top = forbidFile('["single-handedly rebuilt"]', "I Single-Handedly rebuilt it.", { top: "defaults: { case: sensitive }\n" });
    expect(errs(top)).toEqual([V18(top)]);
    // The rule's own case wins.
    const own = forbidFile('["single-handedly rebuilt"]', "I Single-Handedly rebuilt it.", {
      head: "    type: forbid\n    case: insensitive\n",
      top: "defaults: { case: sensitive }\n",
    });
    expect(errs(own)).toEqual([]);
  });

  it("looks at the fixture as `check` reads it: normalised, with the hyphen and line-break flex of a term", () => {
    // A soft hyphen is deleted, so the term is no longer there.
    const soft = forbidFile('["single-handedly rebuilt"]', "I single\u00adhandedly rebuilt it.");
    expect(errs(soft)).toEqual([V18(soft)]);
    // NFKC folds the full-width letters; a hyphen followed by a line break still matches a hyphen.
    expect(errs(forbidFile('["single-handedly rebuilt"]', "I \uff53ingle-handedly rebuilt it."))).toEqual([]);
    expect(errs(forbidFile('["single-handedly rebuilt"]', "I single-\nhandedly rebuilt it."))).toEqual([]);
  });

  it("reports each dead entry and no live one", () => {
    const yaml =
      "schema: claims-lint/v1\nrules:\n" +
      HEAD("JD-001", "    type: forbid\n") +
      '    terms: ["single-handedly"]\n    allow:\n' +
      '      - id: JD-001-A1\n        terms: ["single-handedly"]\n        reason: "r"\n        fixture: "A single-handedly job."\n' +
      '      - id: JD-001-A2\n        terms: ["rebuilt"]\n        reason: "r"\n        fixture: "I rebuilt it."\n' +
      '      - id: JD-001-A3\n        terms: ["a"]\n        reason: "r"\n        fixture: "a b c"\n' +
      FIXTURES("JD-001");
    expect(errs(yaml)).toEqual([V18(yaml, "JD-001", "JD-001-A2"), V18(yaml, "JD-001", "JD-001-A3")]);
  });

  it("an entry whose fixture an earlier entry also covers is not V18 (the selftest judges it)", () => {
    const yaml =
      "schema: claims-lint/v1\nrules:\n" +
      HEAD("JD-001", "    type: forbid\n") +
      '    terms: ["single-handedly"]\n    allow:\n' +
      '      - id: JD-001-A1\n        terms: ["single-handedly"]\n        reason: "r"\n        fixture: "A single-handedly job."\n' +
      '      - id: JD-001-A2\n        terms: ["single-handedly"]\n        reason: "r"\n        fixture: "A single-handedly job."\n' +
      FIXTURES("JD-001");
    expect(errs(yaml)).toEqual([]);
  });
});

describe("T-VAL V18: a retired rule is validated like any other", () => {
  it("reports its dead entry", () => {
    const yaml = forbidFile('["rebuilt"]', "I rebuilt it.").replace("status: candidate", "status: retired");
    expect(yaml).toContain("status: retired");
    expect(errs(yaml)).toEqual([V18(yaml)]);
  });
});

describe("T-VAL V18: where it is not looked for", () => {
  it("not in a rule with another error: only the other error is reported", () => {
    // `message` is missing: V03; the dead entry is not reported.
    const yaml = forbidFile('["rebuilt"]', "I rebuilt it.").replace('    message: "m"\n', "");
    expect(errs(yaml)).toEqual([["V03", 3, 'JD-001: invalid message ""']]);
  });

  it("not in a rule whose fixtures are wrong, or whose own allow entry is wrong", () => {
    expect(errs(forbidFile('["rebuilt"]', "I rebuilt it.").replace('      must_pass:\n        - text: "y"\n', ""))).toEqual([
      ["V08", 16, "JD-001: needs at least one must_fail and one must_pass fixture"],
    ]);
    expect(errs(forbidFile('["rebuilt"]', "I rebuilt it.").replace('        reason: "r"\n', ""))).toEqual([
      ["V13", 11, 'JD-001: invalid allow entry 1: missing "reason"'],
    ]);
  });

  it("not anywhere when `defaults` has an error", () => {
    const yaml = forbidFile('["rebuilt"]', "I rebuilt it.", { top: "defaults: { near_words: 0 }\n" });
    expect(errs(yaml)).toEqual([["V14", 2, "top level: near_words out of range"]]);
  });

  it("still in a clean rule when another rule has an error, and the errors are sorted by line", () => {
    const second = HEAD("JD-002", "    type: forbid\n").replace('    message: "m"\n', "") + '    terms: ["x"]\n' + FIXTURES("JD-002");
    const yaml = forbidFile('["rebuilt"]', "I rebuilt it.") + second;
    expect(errs(yaml).map((e) => e[0])).toEqual(["V18", "V03"]);
  });
});
