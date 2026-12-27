import { textLine } from "./source.js";
import type { FileReport, RunModel, ScopeInfo, Summary } from "./types.js";

// The `check` text output (DESIGN.md 5.2). Lines only: the caller prints them,
// and writes the result line last.

function ranges(s: ScopeInfo): string {
  return `lines ${s.ranges.map((r) => `${r.first_line}-${r.last_line}`).join(", ")}`;
}

function scopeText(s: ScopeInfo): string {
  if (s.mode === "markers") return ranges(s);
  const base =
    s.mode === "whole_no_markers"
      ? "whole file (no markers found)"
      : s.mode === "whole_markers_ignored"
        ? "whole file (markers ignored)"
        : "whole file";
  const fm = s.front_matter;
  return fm === null ? base : `${base}, front matter lines ${fm.first_line}-${fm.last_line} excluded`;
}

function allowedLine(f: FileReport): string {
  if (f.allowed.length === 0) return "allowed: 0";
  const parts = f.allowedCounts.map((c) => `${c.allow_id} x${c.count}`);
  return `allowed: ${f.allowed.length} (${parts.join(", ")})`;
}

function fileLines(f: FileReport, showAllowed: boolean, out: string[]): void {
  out.push(...f.errors);
  if (!f.judged || f.scope === null || f.index === null) return;
  out.push(`file: ${f.path}  scope: ${scopeText(f.scope)}  segments: ${f.segments}  words: ${f.words}`);
  for (const x of f.filters) out.push(`  lines: ${x.rule} ${x.text}: ${x.lines} ${x.lines === 1 ? "line" : "lines"}`);
  for (const x of f.findings) {
    out.push(`${f.path}:${x.line}:${x.col}: ${x.severity} ${x.reason}`);
    out.push(`  message: ${x.message}`);
    out.push(`  source:  ${x.source.kind === "ledger_row" ? `ledger row "${x.source.row}"` : `external "${x.source.ref}"`}`);
    out.push(`  text:    ${textLine(f.index, x.line, x.offset)}`);
  }
  if (showAllowed) {
    for (const a of f.allowed) out.push(`${f.path}:${a.line}:${a.col}: allowed ${a.allow_id} "${a.text}"`);
  }
  out.push(allowedLine(f));
}

/** Every line before the result line. `header` is false for a run that stopped before reading files. */
export function textLines(m: RunModel, header: boolean): string[] {
  const out: string[] = [];
  if (header) {
    const run = m.onlyGiven ? `${m.rulesSelected} of ${m.rulesApproved}` : `${m.rulesApproved}`;
    const retired = m.rulesRetired > 0 ? `, ${m.rulesRetired} retired skipped` : "";
    out.push(
      `claims-lint ${m.version}  rules: ${m.rulesFile}  (${run} approved run, ${m.rulesCandidate} candidate skipped${retired})`,
    );
  }
  for (const f of m.files) fileLines(f, m.showAllowed, out);
  // Each error that is not about a file has a line of its own after the files, so that
  // nothing stands behind `(+1 more error)` unexplained. A single error is the result line.
  const total = m.files.reduce((n, f) => n + f.errors.length, 0) + m.errors.length;
  if (total > 1) out.push(...m.errors);
  return out;
}

/** All lines of the run, the result line last. */
export function textReport(m: RunModel, s: Summary, header: boolean): string[] {
  return [...textLines(m, header), s.line];
}
