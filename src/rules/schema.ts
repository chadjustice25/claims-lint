// Types and key lists for a valid rules file (DESIGN.md 1.2 to 1.7).
// The key lists are the single source of names for validate.ts and for
// schema/rules.v1.json; a test keeps the JSON file in step with them.

export const SCHEMA_ID = "claims-lint/v1";

export const RULE_TYPES = ["forbid", "require_with", "ceiling"] as const;
export const SEVERITIES = ["error", "advisory"] as const;
export const STATUSES = ["candidate", "approved", "retired"] as const;
export const CASE_MODES = ["insensitive", "sensitive"] as const;
export const WINDOWS = ["line", "segment", "paragraph"] as const;
export const SOURCE_KINDS = ["ledger_row", "external"] as const;
export const FORMATS = ["txt", "md"] as const;
export const BARE_UPPER_BOUNDS = ["ignore", "advisory"] as const;
export const EXPECTS = ["pass", "fail"] as const;
export const SELECTOR_WORDS = ["dated", "top_block"] as const;

export const RULE_ID_PATTERN = /^[A-Z]{2,4}-\d{3}[a-z]?$/;
export const LIMIT_PATTERN = /^L[1-9]$/;
export const HASH_PREFIX = "sha256:";

export const DEFAULT_HASH_COLUMNS = ["Status", "Permitted", "Forbidden"] as const;
export const DEFAULT_KEY_COLUMN = "Claim";

export type RuleType = (typeof RULE_TYPES)[number];
export type Severity = (typeof SEVERITIES)[number];
export type Status = (typeof STATUSES)[number];
export type CaseMode = (typeof CASE_MODES)[number];
export type Window = (typeof WINDOWS)[number];
export type Format = (typeof FORMATS)[number];
export type BareUpperBound = (typeof BARE_UPPER_BOUNDS)[number];
export type Expect = (typeof EXPECTS)[number];

// Allowed keys per level. The names are the $defs names of rules.v1.json.
const RULE_COMMON = [
  "id", "type", "severity", "status", "message", "source", "approved",
  "case", "lines", "allow", "fixtures", "known_limits",
] as const;

export const ALLOWED_KEYS = {
  top: ["schema", "ledger", "defaults", "rules"],
  ledger: ["path", "key_column", "hash_columns"],
  defaults: ["case", "near_words", "require_window", "newline_is_boundary", "abbreviations"],
  forbid_rule: [...RULE_COMMON, "terms", "near"],
  require_with_rule: [...RULE_COMMON, "when", "with", "window"],
  ceiling_rule: [...RULE_COMMON, "nouns", "max", "gap_words", "near", "bare_upper_bound"],
  ledger_row_source: ["kind", "row", "hashes"],
  external_source: ["kind", "ref"],
  near: ["terms", "words"],
  approved: ["by", "date"],
  lines: ["only", "skip"],
  lines_section_selector: ["section"],
  allow_entry: ["id", "terms", "against", "reason", "fixture"],
  fixtures: ["must_fail", "must_pass"],
  must_fail_fixture: ["text", "reason", "count", "severity", "format"],
  must_pass_fixture: ["text", "format"],
  known_limit: ["limit", "text", "expect", "format"],
} as const satisfies Record<string, readonly string[]>;

export type KeyLevel = keyof typeof ALLOWED_KEYS;

export interface Near {
  terms: string[];
  words: number;
}

export type Source =
  | { kind: "ledger_row"; row: string; hashes: Record<string, string> }
  | { kind: "external"; ref: string };

export interface Approved {
  by: string;
  date: string;
}

export type LineSelector = "dated" | "top_block" | { section: string };
export type LinesFilter = { only: LineSelector[] } | { skip: LineSelector[] };

export interface AllowEntry {
  id: string;
  terms: string[];
  against?: string[];
  reason: string;
  fixture: string;
  line: number;
}

export interface MustFailFixture {
  text: string;
  reason: string;
  count: number;
  severity: Severity;
  format: Format;
}

export interface MustPassFixture {
  text: string;
  format: Format;
}

export interface Fixtures {
  must_fail: MustFailFixture[];
  must_pass: MustPassFixture[];
}

export interface KnownLimit {
  limit: string;
  text: string;
  expect: Expect;
  format: Format;
  line: number;
}

export interface Ledger {
  path?: string;
  key_column: string;
  hash_columns: string[];
}

export interface Defaults {
  case: CaseMode;
  near_words: number;
  require_window: Window;
  newline_is_boundary: boolean;
  abbreviations: string[];
}

interface RuleBase {
  id: string;
  /** Line of the rule's `- id:` item, for later error messages. */
  line: number;
  severity: Severity;
  status: Status;
  message: string;
  source: Source;
  approved?: Approved;
  /** Only when the rule sets it; otherwise `defaults.case` applies. */
  case?: CaseMode;
  lines?: LinesFilter;
  fixtures: Fixtures;
  known_limits: KnownLimit[];
}

export interface ForbidRule extends RuleBase {
  type: "forbid";
  terms: string[];
  near?: Near;
  allow: AllowEntry[];
}

export interface RequireWithRule extends RuleBase {
  type: "require_with";
  when: string[];
  with: string[][];
  window: Window;
}

export interface CeilingRule extends RuleBase {
  type: "ceiling";
  nouns: string[];
  max: number;
  gap_words: number;
  near?: Near;
  bare_upper_bound: BareUpperBound;
  allow: AllowEntry[];
}

export type Rule = ForbidRule | RequireWithRule | CeilingRule;

export interface RulesFile {
  schema: typeof SCHEMA_ID;
  ledger: Ledger;
  defaults: Defaults;
  rules: Rule[];
}
