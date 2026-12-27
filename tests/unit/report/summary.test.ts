import { describe, expect, it } from "vitest";
import { summarize } from "../../../src/report/summary.js";
import { LineIndex } from "../../../src/report/source.js";
import { textLines } from "../../../src/report/text.js";
import type { FileReport, FoundFinding, RunModel } from "../../../src/report/types.js";

function finding(severity: "error" | "advisory"): FoundFinding {
  return {
    rule: "TT-001",
    severity,
    line: 1,
    col: 1,
    end_line: 1,
    end_col: 2,
    reason: "TT-001 r",
    message: "m",
    source: { kind: "external", ref: "x" },
    offset: 0,
  };
}

function file(path: string, o: Partial<FileReport> = {}): FileReport {
  return {
    path,
    errors: [],
    judged: true,
    scope: { mode: "whole_no_markers", ranges: [{ first_line: 1, last_line: 1 }], front_matter: null },
    segments: 1,
    words: 1,
    filters: [],
    findings: [],
    allowed: [],
    allowedCounts: [],
    index: null,
    ...o,
  };
}

function model(files: FileReport[], o: Partial<RunModel> = {}): RunModel {
  return {
    version: "1.1.0",
    rulesFile: "r.yaml",
    rulesRun: 5,
    rulesSelected: 5,
    rulesApproved: 5,
    rulesCandidate: 0,
    rulesRetired: 0,
    onlyGiven: false,
    files,
    fileArgs: files.length,
    errors: [],
    strict: false,
    showAllowed: false,
    ...o,
  };
}

describe("the result line and the exit code come from one place", () => {
  const A = (n: number): FoundFinding[] => Array.from({ length: n }, () => finding("advisory"));
  const E = (n: number): FoundFinding[] => Array.from({ length: n }, () => finding("error"));
  // [files, strict, expected word, code]
  const table: [string, RunModel, "PASS" | "FAIL" | "ERROR", 0 | 1 | 3][] = [
    ["T-EXIT-01 clean", model([file("a")]), "PASS", 0],
    ["T-EXIT-08 advisory only", model([file("a", { findings: A(2) })]), "PASS", 0],
    ["T-EXIT-02 error finding", model([file("a", { findings: E(1) })]), "FAIL", 1],
    ["T-EXIT-07 strict advisory", model([file("a", { findings: A(1) })], { strict: true }), "FAIL", 1],
    ["T-EXIT-03 file error", model([file("a", { judged: false, errors: ["e"] })]), "ERROR", 3],
    ["T-EXIT-04 error and finding", model([file("a", { findings: E(1) }), file("b", { judged: false, errors: ["e"] })]), "ERROR", 3],
    ["T-EXIT-04 error first", model([file("b", { judged: false, errors: ["e"] }), file("a", { findings: E(1) })]), "ERROR", 3],
    ["run error with clean files", model([file("a")], { errors: ["cannot write"] }), "ERROR", 3],
    ["strict with error", model([file("a", { judged: false, errors: ["e"] })], { strict: true }), "ERROR", 3],
    ["region error beside a judged region", model([file("a", { errors: ["e"], findings: A(1) })]), "ERROR", 3],
  ];
  it.each(table)("%s", (_name, m, word, code) => {
    const s = summarize(m);
    expect(s.result).toBe(word);
    expect(s.code).toBe(code);
    expect(s.line.startsWith(`${word} claims-lint: `)).toBe(true);
    // Every error of the run reaches the result line's count.
    const errs = m.files.reduce((n, f) => n + f.errors.length, 0) + m.errors.length;
    expect(s.errors.length).toBe(errs);
    if (errs > 1) expect(s.line).toMatch(/\(\+\d+ more errors?\)$/);
  });

  it("counts singular and plural as 5.2 says", () => {
    expect(summarize(model([file("a")], { rulesRun: 1 })).line).toBe(
      "PASS claims-lint: 0 errors, 0 advisory in 1 file (1 rule, 0 allowed)",
    );
    expect(summarize(model([file("a", { findings: E(1) }), file("b")])).line).toBe(
      "FAIL claims-lint: 1 error, 0 advisory in 1 of 2 files (5 rules, 0 allowed)",
    );
    expect(summarize(model([file("a"), file("b"), file("c")])).line).toBe(
      "PASS claims-lint: 0 errors, 0 advisory in 3 files (5 rules, 0 allowed)",
    );
  });

  it("counts every allowed occurrence", () => {
    const allowed = [
      { allow_id: "TT-001-A1", rule: "TT-001", line: 1, col: 1, text: "x" },
      { allow_id: "TT-001-A1", rule: "TT-001", line: 2, col: 1, text: "x" },
    ];
    const s = summarize(model([file("a", { allowed }), file("b", { allowed })]));
    expect(s.counts.allowed).toBe(4);
    expect(s.line).toBe("PASS claims-lint: 0 errors, 0 advisory in 2 files (5 rules, 4 allowed)");
  });

  it("files that failed are counted by file, not by finding", () => {
    const s = summarize(model([file("a", { findings: E(3) }), file("b", { findings: E(1) }), file("c")]));
    expect(s.counts).toEqual({ errors: 4, advisories: 0, allowed: 0, files: 3, files_failed: 2 });
    expect(s.line).toContain("in 2 of 3 files");
  });
});

describe("the text report", () => {
  it("closes each file with `allowed: n (id xk, ...)` in the order of the rules file", () => {
    const f = file("a", {
      index: new LineIndex("x"),
      allowed: [
        { allow_id: "TT-002-A1", rule: "TT-002", line: 1, col: 1, text: "x" },
        { allow_id: "TT-001-A1", rule: "TT-001", line: 2, col: 1, text: "y" },
        { allow_id: "TT-001-A1", rule: "TT-001", line: 3, col: 1, text: "y" },
      ],
      allowedCounts: [
        { allow_id: "TT-001-A1", count: 2 },
        { allow_id: "TT-002-A1", count: 1 },
      ],
    });
    const lines = textLines(model([f], { showAllowed: true }), true);
    expect(lines.slice(2)).toEqual([
      'a:1:1: allowed TT-002-A1 "x"',
      'a:2:1: allowed TT-001-A1 "y"',
      'a:3:1: allowed TT-001-A1 "y"',
      "allowed: 3 (TT-001-A1 x2, TT-002-A1 x1)",
    ]);
  });

  it("prints the error lines of a file that was not judged, and no header for it", () => {
    const lines = textLines(model([file("a", { judged: false, errors: ['"a": no text to check'] })]), true);
    expect(lines).toEqual([
      "claims-lint 1.1.0  rules: r.yaml  (5 approved run, 0 candidate skipped)",
      '"a": no text to check',
    ]);
  });
});
