import { describe, expect, it } from "vitest";
import { selftestRule } from "../../../src/commands/selftest-rule.js";
import type { FixtureResult } from "../../../src/commands/selftest-rule.js";
import type {
  Defaults,
  Format,
  KnownLimit,
  MustFailFixture,
  MustPassFixture,
  Rule,
  Severity,
} from "../../../src/rules/schema.js";
import { allowEntry, ceiling, forbid, requireWith } from "../engine/rules.js";

// The fixtures of one rule, run through `checkFile` (DESIGN.md 6.1, 6.2): each result
// and its line, and that every setting of a fixture and of the rules file reaches the run.

const DEFAULTS: Defaults = {
  case: "insensitive",
  near_words: 8,
  require_window: "paragraph",
  newline_is_boundary: false,
  abbreviations: [],
};

const mf = (text: string, reason: string, o: Partial<MustFailFixture> = {}): MustFailFixture => ({
  text,
  reason,
  count: 1,
  severity: "error",
  format: "txt",
  ...o,
});
const mp = (text: string, format: Format = "txt"): MustPassFixture => ({ text, format });
const kl = (text: string, expect_: "pass" | "fail", limit = "L4", format: Format = "txt"): KnownLimit => ({
  limit,
  text,
  expect: expect_,
  format,
  line: 1,
});

function withFixtures(
  rule: Rule,
  f: { must_fail?: MustFailFixture[]; must_pass?: MustPassFixture[]; known_limits?: KnownLimit[] },
): Rule {
  return {
    ...rule,
    fixtures: { must_fail: f.must_fail ?? [], must_pass: f.must_pass ?? [] },
    known_limits: f.known_limits ?? [],
  };
}

const alpha = forbid({ terms: ["alpha"] });
const ALPHA = 'XX-001 forbidden term "alpha"';

/** The lines of every result, in order. */
const linesOf = (rs: FixtureResult[]): string[] => rs.flatMap((r) => r.lines);

describe("T-SELF-02: a must_fail fixture", () => {
  it("passes with the stated count, reason and severity", () => {
    const rs = selftestRule(withFixtures(alpha, { must_fail: [mf("An alpha.", ALPHA)] }), DEFAULTS);
    expect(rs).toEqual([
      { rule: "XX-001", kind: "must_fail", name: "must_fail[0]", outcome: "ok", lines: ["ok XX-001 must_fail[0]"], errors: [] },
    ]);
  });

  it("fails on the count: expected 1 finding(s), got 0", () => {
    const rs = selftestRule(withFixtures(alpha, { must_fail: [mf("An beta.", ALPHA)] }), DEFAULTS);
    expect(linesOf(rs)).toEqual(["FAIL XX-001 must_fail[0]: expected 1 finding(s), got 0"]);
    expect(rs[0]?.outcome).toBe("fail");
  });

  it("fails on the count when there are more findings than stated", () => {
    const rs = selftestRule(withFixtures(alpha, { must_fail: [mf("alpha and alpha.", ALPHA)] }), DEFAULTS);
    expect(linesOf(rs)).toEqual(["FAIL XX-001 must_fail[0]: expected 1 finding(s), got 2"]);
  });

  it("a count of 2 passes with two findings and fails with one", () => {
    const f = (text: string) => selftestRule(withFixtures(alpha, { must_fail: [mf(text, ALPHA, { count: 2 })] }), DEFAULTS);
    expect(linesOf(f("alpha and alpha."))).toEqual(["ok XX-001 must_fail[0]"]);
    expect(linesOf(f("alpha only."))).toEqual(["FAIL XX-001 must_fail[0]: expected 2 finding(s), got 1"]);
  });

  it("fails on the reason, with both strings quoted", () => {
    const rs = selftestRule(withFixtures(alpha, { must_fail: [mf("An alpha.", 'XX-001 forbidden word "alpha"')] }), DEFAULTS);
    expect(linesOf(rs)).toEqual([
      `FAIL XX-001 must_fail[0]: reason mismatch: expected 'XX-001 forbidden word "alpha"', got '${ALPHA}'`,
    ]);
  });

  it("fails on the severity", () => {
    const rs = selftestRule(withFixtures(alpha, { must_fail: [mf("An alpha.", ALPHA, { severity: "advisory" })] }), DEFAULTS);
    expect(linesOf(rs)).toEqual(["FAIL XX-001 must_fail[0]: severity mismatch: expected advisory, got error"]);
  });

  it("the advisory finding of an error rule passes when the fixture says advisory, and fails when it does not", () => {
    const eng = ceiling({ nouns: ["engineers"], max: 5, bare: "advisory", near: { terms: ["mentored"], words: 3 } });
    const reason = 'XX-003 upper bound 5 stated without a range in "five engineers"';
    const f = (severity: Severity) =>
      linesOf(selftestRule(withFixtures(eng, { must_fail: [mf("Mentored five engineers.", reason, { severity })] }), DEFAULTS));
    expect(f("advisory")).toEqual(["ok XX-003 must_fail[0]"]);
    expect(f("error")).toEqual(["FAIL XX-003 must_fail[0]: severity mismatch: expected error, got advisory"]);
  });

  it("the first line that applies wins: count, then reason, then severity", () => {
    const wrongAll = mf("An beta.", "other", { severity: "advisory" });
    expect(linesOf(selftestRule(withFixtures(alpha, { must_fail: [wrongAll] }), DEFAULTS))).toEqual([
      "FAIL XX-001 must_fail[0]: expected 1 finding(s), got 0",
    ]);
    const reasonAndSeverity = mf("An alpha.", "other", { severity: "advisory" });
    expect(linesOf(selftestRule(withFixtures(alpha, { must_fail: [reasonAndSeverity] }), DEFAULTS))[0]).toMatch(/reason mismatch/);
    const countAndReason = mf("alpha alpha.", "other");
    expect(linesOf(selftestRule(withFixtures(alpha, { must_fail: [countAndReason] }), DEFAULTS))).toEqual([
      "FAIL XX-001 must_fail[0]: expected 1 finding(s), got 2",
    ]);
  });

  it("with a count of 2 and the second finding wrong, names the second finding's reason", () => {
    const two = forbid({ terms: ["alpha", "beta"] });
    const rs = selftestRule(
      withFixtures(two, { must_fail: [mf("alpha beta.", 'XX-001 forbidden term "alpha"', { count: 2 })] }),
      DEFAULTS,
    );
    expect(linesOf(rs)).toEqual([
      `FAIL XX-001 must_fail[0]: reason mismatch: expected 'XX-001 forbidden term "alpha"', got 'XX-001 forbidden term "beta"'`,
    ]);
  });

  it("with a count of 2, a wrong first finding is reported too (findings are in order of place)", () => {
    const two = forbid({ terms: ["alpha", "beta"] });
    const rs = selftestRule(
      withFixtures(two, { must_fail: [mf("alpha beta.", 'XX-001 forbidden term "beta"', { count: 2 })] }),
      DEFAULTS,
    );
    expect(linesOf(rs)).toEqual([
      `FAIL XX-001 must_fail[0]: reason mismatch: expected 'XX-001 forbidden term "beta"', got 'XX-001 forbidden term "alpha"'`,
    ]);
  });

  it("numbers the fixtures from 0 in the order of the file", () => {
    const rs = selftestRule(
      withFixtures(alpha, { must_fail: [mf("An alpha.", ALPHA), mf("no", ALPHA), mf("An alpha.", ALPHA)] }),
      DEFAULTS,
    );
    expect(rs.map((r) => r.name)).toEqual(["must_fail[0]", "must_fail[1]", "must_fail[2]"]);
    expect(rs.map((r) => r.outcome)).toEqual(["ok", "fail", "ok"]);
  });
});

describe("T-SELF-03: a must_pass fixture", () => {
  it("passes with no finding", () => {
    expect(linesOf(selftestRule(withFixtures(alpha, { must_pass: [mp("Nothing.")] }), DEFAULTS))).toEqual(["ok XX-001 must_pass[0]"]);
  });

  it("fails with the count and the first reason", () => {
    const rs = selftestRule(withFixtures(alpha, { must_pass: [mp("alpha alpha.")] }), DEFAULTS);
    expect(linesOf(rs)).toEqual([`FAIL XX-001 must_pass[0]: expected 0 findings, got 2: '${ALPHA}'`]);
  });

  it("an advisory finding is a finding", () => {
    const adv = forbid({ terms: ["alpha"], severity: "advisory" });
    expect(linesOf(selftestRule(withFixtures(adv, { must_pass: [mp("alpha.")] }), DEFAULTS))).toEqual([
      `FAIL XX-001 must_pass[0]: expected 0 findings, got 1: '${ALPHA}'`,
    ]);
  });
});

describe("T-SELF-04: an allow fixture", () => {
  const native = (extra: ReturnType<typeof allowEntry>[] = []): Rule =>
    withFixtures(
      forbid({
        id: "XX-004",
        terms: ["native"],
        near: { terms: ["Spanish"], words: 6 },
        allow: [allowEntry("XX-004-A1", ["native English speaker"], ["Spanish"]), ...extra],
      }),
      {},
    );
  const withFixture = (rule: Rule, id: string, fixture: string): Rule => {
    if (rule.type === "require_with") throw new Error("no allow");
    return { ...rule, allow: rule.allow.map((a) => (a.id === id ? { ...a, fixture } : a)) } as Rule;
  };

  it("passes when it gives no finding and counts an occurrence for its own entry", () => {
    const r = withFixture(native(), "XX-004-A1", "Native English speaker with conversational Spanish.");
    expect(linesOf(selftestRule(r, DEFAULTS))).toEqual(["ok XX-004 allow XX-004-A1"]);
  });

  it("fails with the number of findings and the first reason", () => {
    const r = withFixture(native(), "XX-004-A1", "Native English speaker, native in Spanish.");
    expect(linesOf(selftestRule(r, DEFAULTS))).toEqual([
      `FAIL XX-004 allow XX-004-A1: fixture gives 1 finding(s): 'XX-004 "native" near "Spanish" (distance 1, limit 6)'`,
    ]);
  });

  it("fails when no occurrence is counted", () => {
    const r = withFixture(native(), "XX-004-A1", "Conversational Spanish.");
    expect(linesOf(selftestRule(r, DEFAULTS))).toEqual(["FAIL XX-004 allow XX-004-A1: fixture counts no permitted occurrence"]);
  });

  it("an entry whose fixture an earlier entry permits counts nothing and fails", () => {
    const second = { ...allowEntry("XX-004-A2", ["native English"], ["Spanish"]), fixture: "Native English speaker, and Spanish." };
    const r = withFixture(native([second]), "XX-004-A1", "Native English speaker with conversational Spanish.");
    const lines = linesOf(selftestRule(r, DEFAULTS));
    expect(lines).toEqual(["ok XX-004 allow XX-004-A1", "FAIL XX-004 allow XX-004-A2: fixture counts no permitted occurrence"]);
  });

  it("counts for the entry that covers the occurrence, not for any entry", () => {
    // A1 is listed first but only A2's match covers "native" in A2's fixture.
    const a2 = { ...allowEntry("XX-004-A2", ["native in Spanish class"]), fixture: "A native in Spanish class." };
    const r = withFixture(native([a2]), "XX-004-A1", "Native English speaker with conversational Spanish.");
    expect(linesOf(selftestRule(r, DEFAULTS))).toEqual(["ok XX-004 allow XX-004-A1", "ok XX-004 allow XX-004-A2"]);
  });

  it("is always read as txt", () => {
    const dash = forbid({ id: "XX-005", terms: ["best-in-class"], allow: [allowEntry("XX-005-A1", ["best-in-class"])] });
    const r = withFixture(dash, "XX-005-A1", "best-in-**class**");
    expect(linesOf(selftestRule(r, DEFAULTS))).toEqual(["FAIL XX-005 allow XX-005-A1: fixture counts no permitted occurrence"]);
  });

  it("says how many findings the fixture gives, and shows the first", () => {
    const text = "Native Spanish. Native English speaker, native in Spanish.";
    const r = withFixtures(native(), {});
    if (r.type !== "forbid") throw new Error("not a forbid rule");
    const two = { ...r, allow: r.allow.map((a) => ({ ...a, fixture: text })) };
    expect(linesOf(selftestRule(two, DEFAULTS))).toEqual([
      `FAIL XX-004 allow XX-004-A1: fixture gives 2 finding(s): 'XX-004 "Native" near "Spanish" (distance 0, limit 6)'`,
    ]);
  });

  it("a rule type without allow entries has none to run", () => {
    expect(selftestRule(withFixtures(requireWith({ when: ["a"], with: [["b"]] }), {}), DEFAULTS)).toEqual([]);
  });
});

describe("T-SELF-05: a known_limits fixture", () => {
  it("passes when the outcome is the stated one, and the line names the limit", () => {
    const rs = selftestRule(
      withFixtures(alpha, { known_limits: [kl("Nothing here.", "pass", "L4"), kl("An alpha.", "fail", "L2")] }),
      DEFAULTS,
    );
    expect(linesOf(rs)).toEqual(["ok XX-001 known_limits[0] L4", "ok XX-001 known_limits[1] L2"]);
  });

  it("fails when a miss now fires", () => {
    const rs = selftestRule(withFixtures(alpha, { known_limits: [kl("An alpha.", "pass", "L4")] }), DEFAULTS);
    expect(linesOf(rs)).toEqual(["FAIL XX-001 known_limits[0]: outcome changed; update README limit L4"]);
  });

  it("fails when a false positive no longer fires", () => {
    const rs = selftestRule(withFixtures(alpha, { known_limits: [kl("Nothing here.", "fail", "L2")] }), DEFAULTS);
    expect(linesOf(rs)).toEqual(["FAIL XX-001 known_limits[0]: outcome changed; update README limit L2"]);
  });

  it("a finding of any severity is a finding", () => {
    const adv = forbid({ terms: ["alpha"], severity: "advisory" });
    expect(linesOf(selftestRule(withFixtures(adv, { known_limits: [kl("alpha", "fail", "L2")] }), DEFAULTS))).toEqual([
      "ok XX-001 known_limits[0] L2",
    ]);
    expect(linesOf(selftestRule(withFixtures(adv, { known_limits: [kl("alpha", "pass", "L4")] }), DEFAULTS))).toEqual([
      "FAIL XX-001 known_limits[0]: outcome changed; update README limit L4",
    ]);
  });
});

describe("T-SELF-06 and T-NSZ: a fixture that cannot be judged is an ERROR, never a pass", () => {
  it("each kind of fixture names itself in the message", () => {
    const empty = "---\ntitle: x\n---\n";
    const r = withFixtures(
      { ...alpha, allow: [{ ...allowEntry("XX-001-A1", ["alpha"]), fixture: "alpha" }] } as Rule,
      { must_fail: [mf(empty, ALPHA, { format: "md" })], must_pass: [mp(empty, "md")], known_limits: [kl(empty, "pass", "L4", "md")] },
    );
    const rs = selftestRule(r, DEFAULTS);
    expect(rs.map((x) => x.outcome)).toEqual(["error", "error", "ok", "error"]);
    expect(rs.flatMap((x) => x.errors)).toEqual([
      '"XX-001 must_fail[0]": checked region is empty (lines 1-3)',
      '"XX-001 must_pass[0]": checked region is empty (lines 1-3)',
      '"XX-001 known_limits[0]": checked region is empty (lines 1-3)',
    ]);
    expect(rs[0]?.lines).toEqual(rs[0]?.errors);
  });

  it("a broken marker is an ERROR even in a fixture that would otherwise fail or pass", () => {
    const rs = selftestRule(withFixtures(alpha, { must_fail: [mf("<!-- claims-lint: begin -->\nalpha", ALPHA)], must_pass: [mp("x <!-- claims-lint: end --> y")] }), DEFAULTS);
    expect(rs.map((x) => x.outcome)).toEqual(["error", "error"]);
    expect(rs.flatMap((x) => x.errors)).toEqual([
      '"XX-001 must_fail[0]":1: begin without end',
      '"XX-001 must_pass[0]":1: marker must be alone on its line',
    ]);
  });

  it("the other fixtures of the rule still run", () => {
    const empty = "---\nt: x\n---\n";
    const rs = selftestRule(withFixtures(alpha, { must_fail: [mf(empty, ALPHA, { format: "md" }), mf("An alpha.", ALPHA), mf("no", ALPHA)] }), DEFAULTS);
    expect(rs.map((x) => x.outcome)).toEqual(["error", "ok", "fail"]);
  });
});

describe("T-SELF: every setting of the fixture and of the file reaches the run", () => {
  const dash = forbid({ id: "XX-006", terms: ["best-in-class"] });
  const DASH = 'XX-006 forbidden term "best-in-class"';

  it("the fixture's format: md joins the emphasis, txt does not (must_fail, must_pass, known_limits)", () => {
    const text = "We are best-in-**class** here.";
    const run = (format: Format) =>
      selftestRule(
        withFixtures(dash, { must_fail: [mf(text, DASH, { format })], must_pass: [mp(text, format)], known_limits: [kl(text, "pass", "L4", format)] }),
        DEFAULTS,
      ).map((r) => r.outcome);
    expect(run("md")).toEqual(["ok", "fail", "fail"]);
    expect(run("txt")).toEqual(["fail", "ok", "ok"]);
  });

  it("the fixture's count", () => {
    const f = (count: number) => linesOf(selftestRule(withFixtures(alpha, { must_fail: [mf("alpha alpha", ALPHA, { count })] }), DEFAULTS));
    expect(f(2)).toEqual(["ok XX-001 must_fail[0]"]);
    expect(f(1)).toEqual(["FAIL XX-001 must_fail[0]: expected 1 finding(s), got 2"]);
    expect(f(3)).toEqual(["FAIL XX-001 must_fail[0]: expected 3 finding(s), got 2"]);
  });

  it("the fixture's severity", () => {
    const f = (severity: Severity) => linesOf(selftestRule(withFixtures(alpha, { must_fail: [mf("alpha", ALPHA, { severity })] }), DEFAULTS));
    expect(f("error")).toEqual(["ok XX-001 must_fail[0]"]);
    expect(f("advisory")).toEqual(["FAIL XX-001 must_fail[0]: severity mismatch: expected advisory, got error"]);
  });

  it("defaults.case, and the rule's own case over it", () => {
    const rule = (own?: "sensitive" | "insensitive"): Rule =>
      withFixtures(forbid({ terms: ["alpha"], ...(own === undefined ? {} : { case: own }) }), { must_pass: [mp("ALPHA")] });
    const run = (r: Rule, c: "sensitive" | "insensitive") => selftestRule(r, { ...DEFAULTS, case: c })[0]?.outcome;
    expect(run(rule(), "insensitive")).toBe("fail");
    expect(run(rule(), "sensitive")).toBe("ok");
    expect(run(rule("insensitive"), "sensitive")).toBe("fail");
    expect(run(rule("sensitive"), "insensitive")).toBe("ok");
  });

  it("defaults.abbreviations and defaults.newline_is_boundary", () => {
    const near = forbid({ terms: ["fluent"], near: { terms: ["Spanish"], words: 6 } });
    const NEAR = 'XX-001 "Fluent" near "Spanish" (distance 1, limit 6)';
    const abbr = withFixtures(near, { must_fail: [mf("Fluent, esp. Spanish.", NEAR)] });
    expect(selftestRule(abbr, DEFAULTS)[0]?.outcome).toBe("fail");
    expect(selftestRule(abbr, { ...DEFAULTS, abbreviations: ["esp."] })[0]?.outcome).toBe("ok");
    const nl = withFixtures(near, { must_pass: [mp("I have long been fluent in reading and\nSpanish is the language that I speak at home.")] });
    expect(selftestRule(nl, DEFAULTS)[0]?.outcome).toBe("fail");
    expect(selftestRule(nl, { ...DEFAULTS, newline_is_boundary: true })[0]?.outcome).toBe("ok");
  });

  it("the rule's own line filter", () => {
    const larkspur = (lines?: { only: ["dated"] }): Rule =>
      withFixtures(requireWith({ id: "XX-002", when: ["Larkspur"], with: [["Quillon"]], window: "line", ...(lines && { lines }) }), {
        must_pass: [mp("Larkspur was a good place to work.")],
      });
    expect(selftestRule(larkspur(), DEFAULTS)[0]?.outcome).toBe("fail");
    expect(selftestRule(larkspur({ only: ["dated"] }), DEFAULTS)[0]?.outcome).toBe("ok");
  });

  it("scope whole: text outside a marked region is checked", () => {
    const text = "alpha\n<!-- claims-lint: begin -->\nclean\n<!-- claims-lint: end -->";
    expect(linesOf(selftestRule(withFixtures(alpha, { must_fail: [mf(text, ALPHA)] }), DEFAULTS))).toEqual(["ok XX-001 must_fail[0]"]);
  });

  it("only the rule under test is loaded: another rule's term is no finding", () => {
    // The result list of one rule never holds a finding of another; the rule is the only one given to `checkFile`.
    expect(linesOf(selftestRule(withFixtures(alpha, { must_pass: [mp("A beta.")] }), DEFAULTS))).toEqual(["ok XX-001 must_pass[0]"]);
  });
});
