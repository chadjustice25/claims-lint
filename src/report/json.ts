import type { FileReport, RunModel, Summary } from "./types.js";

// The JSON report (DESIGN.md 5.4), described by schema/report.v1.json. Keys are
// written in a fixed order, so two runs give the same bytes.

function fileJson(f: FileReport): object {
  return {
    path: f.path,
    scope: f.scope,
    segments: f.segments,
    words: f.words,
    filters: f.filters.map((x) => ({ rule: x.rule, filter: x.text, lines: x.lines })),
    findings: f.findings.map((x) => ({
      rule: x.rule,
      severity: x.severity,
      line: x.line,
      col: x.col,
      end_line: x.end_line,
      end_col: x.end_col,
      reason: x.reason,
      message: x.message,
      source: x.source,
    })),
    allowed: f.allowed.map((a) => ({ allow_id: a.allow_id, rule: a.rule, line: a.line, col: a.col })),
  };
}

export function jsonReport(m: RunModel, s: Summary): string {
  const report = {
    tool: "claims-lint",
    version: m.version,
    rules_file: m.rulesFile,
    result: s.result,
    exit_code: s.code,
    counts: {
      errors: s.counts.errors,
      advisories: s.counts.advisories,
      allowed: s.counts.allowed,
      files: s.counts.files,
      files_failed: s.counts.files_failed,
      rules_run: m.rulesRun,
      rules_candidate_skipped: m.rulesCandidate,
      rules_retired_skipped: m.rulesRetired,
    },
    // A file that was not judged at all has no entry here; its ERROR is in `errors`.
    files: m.files.filter((f) => f.judged && f.scope !== null).map(fileJson),
    errors: s.errors,
  };
  return JSON.stringify(report, null, 2) + "\n";
}
