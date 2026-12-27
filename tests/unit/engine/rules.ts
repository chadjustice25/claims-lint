import { runRule } from "../../../src/engine/run.js";
import type { Checked, RuleOptions, RuleResult } from "../../../src/engine/types.js";
import type {
  AllowEntry,
  BareUpperBound,
  CaseMode,
  CeilingRule,
  ForbidRule,
  Format,
  LinesFilter,
  Near,
  RequireWithRule,
  Rule,
  Severity,
  Window,
} from "../../../src/rules/schema.js";
import { checkedOf } from "./pipeline.js";

// Builders for typed rules, so a test states only what it is about.

const common = {
  line: 1,
  status: "approved" as const,
  message: "m",
  source: { kind: "external" as const, ref: "r" },
  fixtures: { must_fail: [], must_pass: [] },
  known_limits: [],
};

export function allowEntry(id: string, terms: string[], against?: string[]): AllowEntry {
  const e: AllowEntry = { id, terms, reason: "r", fixture: "f", line: 1 };
  if (against !== undefined) e.against = against;
  return e;
}

export interface ForbidSpec {
  id?: string;
  severity?: Severity;
  terms: string[];
  near?: Near;
  allow?: AllowEntry[];
  case?: CaseMode;
  lines?: LinesFilter;
}

export function forbid(s: ForbidSpec): ForbidRule {
  const r: ForbidRule = {
    ...common,
    id: s.id ?? "XX-001",
    type: "forbid",
    severity: s.severity ?? "error",
    terms: s.terms,
    allow: s.allow ?? [],
  };
  if (s.near !== undefined) r.near = s.near;
  if (s.case !== undefined) r.case = s.case;
  if (s.lines !== undefined) r.lines = s.lines;
  return r;
}

export interface RequireSpec {
  id?: string;
  severity?: Severity;
  when: string[];
  with: string[][];
  window?: Window;
  case?: CaseMode;
  lines?: LinesFilter;
}

export function requireWith(s: RequireSpec): RequireWithRule {
  const r: RequireWithRule = {
    ...common,
    id: s.id ?? "XX-002",
    type: "require_with",
    severity: s.severity ?? "error",
    when: s.when,
    with: s.with,
    window: s.window ?? "paragraph",
  };
  if (s.case !== undefined) r.case = s.case;
  if (s.lines !== undefined) r.lines = s.lines;
  return r;
}

export interface CeilingSpec {
  id?: string;
  severity?: Severity;
  nouns: string[];
  max: number;
  gap?: number;
  near?: Near;
  bare?: BareUpperBound;
  allow?: AllowEntry[];
  case?: CaseMode;
  lines?: LinesFilter;
}

export function ceiling(s: CeilingSpec): CeilingRule {
  const r: CeilingRule = {
    ...common,
    id: s.id ?? "XX-003",
    type: "ceiling",
    severity: s.severity ?? "error",
    nouns: s.nouns,
    max: s.max,
    gap_words: s.gap ?? 2,
    bare_upper_bound: s.bare ?? "ignore",
    allow: s.allow ?? [],
  };
  if (s.near !== undefined) r.near = s.near;
  if (s.case !== undefined) r.case = s.case;
  if (s.lines !== undefined) r.lines = s.lines;
  return r;
}

export const ALL: RuleOptions = { case: "insensitive", counts: () => true };

/** Run a rule over one text, every line counting. */
export function run(
  rule: Rule,
  text: string,
  format: Format = "txt",
  opts: Partial<RuleOptions> = {},
): RuleResult {
  return runRule(rule, checkedOf(text, format), { ...ALL, ...opts });
}

export function runChecked(rule: Rule, t: Checked, opts: Partial<RuleOptions> = {}): RuleResult {
  return runRule(rule, t, { ...ALL, ...opts });
}

/** [reason, start, end] of each finding, to keep expectations short but exact. */
export function brief(r: RuleResult): [string, number, number][] {
  return r.findings.map((f) => [f.reason, f.start, f.end]);
}

/** The span of the nth (from 0) occurrence of `sub` in `text`. */
export function at(text: string, sub: string, nth = 0): { start: number; end: number } {
  let i = -1;
  for (let k = 0; k <= nth; k++) {
    i = text.indexOf(sub, i + 1);
    if (i === -1) throw new Error(`no occurrence ${nth} of ${JSON.stringify(sub)}`);
  }
  return { start: i, end: i + sub.length };
}

/** A rules file around some rules, with the defaults of the examples, for `judge`. */
export function fileOf(...rules: Rule[]): import("../../../src/rules/schema.js").RulesFile {
  return {
    schema: "claims-lint/v1",
    ledger: { key_column: "Claim", hash_columns: ["Status", "Permitted", "Forbidden"] },
    defaults: { case: "insensitive", near_words: 8, require_window: "paragraph", newline_is_boundary: false, abbreviations: [] },
    rules,
  };
}
