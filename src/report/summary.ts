import type { Summary, RunModel, Counts } from "./types.js";

// One place decides the result, the exit code and the result line (DESIGN.md
// 5.5, 5.6), so that they cannot disagree.

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The result line of an ERROR: the first message, and how many more there are. */
export function errorLine(errors: string[]): string {
  const more = errors.length - 1;
  return `ERROR claims-lint: ${errors[0]}${more > 0 ? ` (+${plural(more, "more error", "more errors")})` : ""}`;
}

export function summarize(m: RunModel): Summary {
  const errors: string[] = [];
  let errorFindings = 0;
  let advisories = 0;
  let allowed = 0;
  let failed = 0;
  for (const f of m.files) {
    errors.push(...f.errors);
    let bad = f.errors.length > 0;
    for (const x of f.findings) {
      if (x.severity === "error") {
        errorFindings += 1;
        bad = true;
      } else {
        advisories += 1;
        if (m.strict) bad = true;
      }
    }
    allowed += f.allowed.length;
    if (bad) failed += 1;
  }
  errors.push(...m.errors);
  const counts: Counts = {
    errors: errorFindings,
    advisories,
    allowed,
    files: m.fileArgs,
    files_failed: failed,
  };
  // Precedence: ERROR over FAIL over PASS.
  if (errors.length > 0) {
    return { result: "ERROR", code: 3, counts, errors, line: errorLine(errors) };
  }
  const fail = errorFindings > 0 || (m.strict && advisories > 0);
  const word = fail ? "FAIL" : "PASS";
  const files = fail ? `${failed} of ${m.fileArgs} files` : plural(m.fileArgs, "file", "files");
  const line =
    `${word} claims-lint: ${plural(errorFindings, "error", "errors")}, ${advisories} advisory in ${files} ` +
    `(${plural(m.rulesRun, "rule", "rules")}, ${allowed} allowed)`;
  return { result: word, code: fail ? 1 : 0, counts, errors, line };
}
