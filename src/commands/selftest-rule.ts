import type { Defaults, Format, Rule } from "../rules/schema.js";
import { checkFile } from "./check-file.js";
import type { CheckConfig } from "./check-file.js";
import type { FileReport } from "../report/types.js";

// The fixtures of one rule, each run through `checkFile`, the code `check` uses
// (DESIGN.md 6.1, 6.2). Data in, data out: nothing is printed here.

export type FixtureKind = "must_fail" | "must_pass" | "allow" | "known_limits";

export type Outcome = "ok" | "fail" | "error";

export interface FixtureResult {
  rule: string;
  kind: FixtureKind;
  /** What a result line names: `must_fail[0]`, `allow JD-004-A1`, `known_limits[1]`. */
  name: string;
  outcome: Outcome;
  /** The lines printed for the fixture: one for `ok` and `fail`, one per message for `error`. */
  lines: string[];
  /** The messages of the ERROR conditions, after `ERROR claims-lint: `; empty unless `error`. */
  errors: string[];
}

function configFor(rule: Rule, defaults: Defaults): CheckConfig {
  return { rules: [rule], defaults, scope: "whole", requireMarkers: false, splitLines: false };
}

function judge(rule: Rule, defaults: Defaults, name: string, format: Format, text: string): FileReport {
  // The path is the fixture's name, so that an ERROR says which fixture it is about.
  return checkFile({ path: `${rule.id} ${name}`, format, source: text }, configFor(rule, defaults));
}

function result(rule: Rule, kind: FixtureKind, name: string, rep: FileReport, judged: () => string | undefined, ok: string): FixtureResult {
  if (rep.errors.length > 0) {
    return { rule: rule.id, kind, name, outcome: "error", lines: [...rep.errors], errors: [...rep.errors] };
  }
  // A fixture that checked nothing and says no why is still not a pass.
  if (!rep.judged) {
    const message = `"${rule.id} ${name}": nothing was checked`;
    return { rule: rule.id, kind, name, outcome: "error", lines: [message], errors: [message] };
  }
  const failure = judged();
  if (failure === undefined) return { rule: rule.id, kind, name, outcome: "ok", lines: [ok], errors: [] };
  return { rule: rule.id, kind, name, outcome: "fail", lines: [`FAIL ${rule.id} ${name}: ${failure}`], errors: [] };
}

/** One result per fixture, in the order of the file: must_fail, must_pass, allow, known_limits. */
export function selftestRule(rule: Rule, defaults: Defaults): FixtureResult[] {
  const out: FixtureResult[] = [];

  rule.fixtures.must_fail.forEach((f, i) => {
    const name = `must_fail[${i}]`;
    const rep = judge(rule, defaults, name, f.format, f.text);
    out.push(
      result(rule, "must_fail", name, rep, () => {
        const got = rep.findings;
        if (got.length !== f.count) return `expected ${f.count} finding(s), got ${got.length}`;
        const badReason = got.find((x) => x.reason !== f.reason);
        if (badReason !== undefined) return `reason mismatch: expected '${f.reason}', got '${badReason.reason}'`;
        const badSeverity = got.find((x) => x.severity !== f.severity);
        if (badSeverity !== undefined) return `severity mismatch: expected ${f.severity}, got ${badSeverity.severity}`;
        return undefined;
      }, `ok ${rule.id} ${name}`),
    );
  });

  rule.fixtures.must_pass.forEach((f, i) => {
    const name = `must_pass[${i}]`;
    const rep = judge(rule, defaults, name, f.format, f.text);
    out.push(
      result(rule, "must_pass", name, rep, () => {
        const first = rep.findings[0];
        return first === undefined ? undefined : `expected 0 findings, got ${rep.findings.length}: '${first.reason}'`;
      }, `ok ${rule.id} ${name}`),
    );
  });

  if (rule.type !== "require_with") {
    for (const a of rule.allow) {
      const name = `allow ${a.id}`;
      const rep = judge(rule, defaults, name, "txt", a.fixture);
      out.push(
        result(rule, "allow", name, rep, () => {
          const first = rep.findings[0];
          if (first !== undefined) return `fixture gives ${rep.findings.length} finding(s): '${first.reason}'`;
          // Counted for this entry, not for another one (3.3).
          const counted = rep.allowedCounts.find((c) => c.allow_id === a.id)?.count ?? 0;
          return counted > 0 ? undefined : "fixture counts no permitted occurrence";
        }, `ok ${rule.id} ${name}`),
      );
    }
  }

  rule.known_limits.forEach((k, i) => {
    const name = `known_limits[${i}]`;
    const rep = judge(rule, defaults, name, k.format, k.text);
    out.push(
      result(rule, "known_limits", name, rep, () => {
        const fires = rep.findings.length > 0;
        return fires === (k.expect === "fail") ? undefined : `outcome changed; update README limit ${k.limit}`;
      }, `ok ${rule.id} ${name} ${k.limit}`),
    );
  });

  return out;
}
