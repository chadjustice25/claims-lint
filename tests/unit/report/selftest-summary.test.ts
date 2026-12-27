import { describe, expect, it } from "vitest";
import { summarizeSelftest } from "../../../src/commands/selftest.js";
import type { FixtureResult, Outcome } from "../../../src/commands/selftest-rule.js";

// The lines, the counts, the result line and the exit code of `selftest` come from one list
// of results (DESIGN.md 5.5, 5.6, 6.1): ERROR over FAIL over PASS, every line printed.

const r = (outcome: Outcome, name: string, rule = "XX-001"): FixtureResult => ({
  rule,
  kind: "must_fail",
  name,
  outcome,
  lines: outcome === "ok" ? [`ok ${rule} ${name}`] : outcome === "fail" ? [`FAIL ${rule} ${name}: x`] : [`"${rule} ${name}": e`],
  errors: outcome === "error" ? [`"${rule} ${name}": e`] : [],
});

describe("T-SELF-06 the result line counts every fixture of the list", () => {
  it("PASS: the number of fixtures is the length of the list", () => {
    const rs = [r("ok", "must_fail[0]"), r("ok", "must_pass[0]"), r("ok", "allow A", "XX-002")];
    expect(summarizeSelftest(2, rs)).toEqual({
      lines: ["ok XX-001 must_fail[0]", "ok XX-001 must_pass[0]", "ok XX-002 allow A"],
      line: "PASS claims-lint selftest: 2 rules, 3 fixtures, 0 failures",
      code: 0,
    });
  });

  it("FAIL: counts the failures and names the first, in the order of the list", () => {
    const rs = [r("ok", "a"), r("fail", "must_pass[0]"), r("ok", "b"), r("fail", "known_limits[1]", "XX-002")];
    const s = summarizeSelftest(2, rs);
    expect(s.line).toBe("FAIL claims-lint selftest: 2 rules, 4 fixtures, 2 failures (first: XX-001 must_pass[0])");
    expect(s.code).toBe(1);
    expect(s.lines).toHaveLength(4);
  });

  it("a count of one is singular", () => {
    expect(summarizeSelftest(1, [r("fail", "a")]).line).toBe(
      "FAIL claims-lint selftest: 1 rule, 1 fixture, 1 failure (first: XX-001 a)",
    );
  });

  it("ERROR outranks FAIL: the first error, the others counted, every line printed", () => {
    const rs = [r("fail", "a"), r("error", "b"), r("ok", "c"), r("error", "d")];
    const s = summarizeSelftest(1, rs);
    expect(s.line).toBe('ERROR claims-lint: "XX-001 b": e (+1 more error); 1 rule, 4 fixtures, 1 failure');
    expect(s.code).toBe(3);
    expect(s.lines).toEqual(['FAIL XX-001 a: x', '"XX-001 b": e', "ok XX-001 c", '"XX-001 d": e']);
    const three = summarizeSelftest(1, [r("error", "a"), r("error", "b"), r("error", "c")]);
    expect(three.line).toBe('ERROR claims-lint: "XX-001 a": e (+2 more errors); 1 rule, 3 fixtures, 0 failures');
  });

  it("an error among passes is exit 3, never 0", () => {
    expect(summarizeSelftest(1, [r("ok", "a"), r("error", "b")]).code).toBe(3);
  });
});
