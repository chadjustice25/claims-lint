import type { Severity } from "../rules/schema.js";
import type { LineIndex } from "./source.js";

// What one run of `check` found, as data (DESIGN.md 5.2 to 5.6). The text report
// and the JSON report are both written from these, and so are the counts, the
// result line and the exit code.

export type SourceRef = { kind: "ledger_row"; row: string } | { kind: "external"; ref: string };

export interface FoundFinding {
  rule: string;
  severity: Severity;
  line: number;
  col: number;
  end_line: number;
  end_col: number;
  reason: string;
  message: string;
  source: SourceRef;
  /** Offset of the first character in the source text, for the `text:` line. */
  offset: number;
}

export interface FoundAllowed {
  allow_id: string;
  rule: string;
  line: number;
  col: number;
  /** The matched text as a reason quotes it. */
  text: string;
}

export type ScopeKind = "whole_no_markers" | "whole" | "whole_markers_ignored" | "markers";

export interface LineRange {
  first_line: number;
  last_line: number;
}

export interface ScopeInfo {
  mode: ScopeKind;
  /** The regions that were checked. */
  ranges: LineRange[];
  front_matter: LineRange | null;
}

export interface FilterCount {
  rule: string;
  /** `only dated`, `skip top_block, section "References"`. */
  text: string;
  lines: number;
}

export interface FileReport {
  path: string;
  /** Messages of the ERROR conditions of this file, after `ERROR claims-lint: `. */
  errors: string[];
  /** Was at least one region judged? */
  judged: boolean;
  scope: ScopeInfo | null;
  segments: number;
  words: number;
  filters: FilterCount[];
  findings: FoundFinding[];
  allowed: FoundAllowed[];
  /** Masked occurrences per allow entry, in the order of the rules file; none with zero. */
  allowedCounts: { allow_id: string; count: number }[];
  /** For the `text:` lines; null when no text was read. */
  index: LineIndex | null;
}

export type ResultWord = "PASS" | "FAIL" | "ERROR";

export interface RunModel {
  version: string;
  rulesFile: string;
  /** Approved rules that judged some text: 0 when no file could be judged (`rules_run`). */
  rulesRun: number;
  /** Approved rules chosen to run, after `--only`; what the header says. */
  rulesSelected: number;
  /** All approved rules, before `--only`. */
  rulesApproved: number;
  rulesCandidate: number;
  rulesRetired: number;
  /** Was `--only` given? */
  onlyGiven: boolean;
  /** Every file argument, in order; the files that were not read have no findings. */
  files: FileReport[];
  /** How many file arguments there were (the files of a run that stopped early have no report). */
  fileArgs: number;
  /** Errors that belong to no file: `--only`, no input files, the JSON report. */
  errors: string[];
  strict: boolean;
  showAllowed: boolean;
}

export interface Counts {
  errors: number;
  advisories: number;
  allowed: number;
  files: number;
  files_failed: number;
}

export interface Summary {
  result: ResultWord;
  code: 0 | 1 | 3;
  counts: Counts;
  /** Every ERROR message of the run, in order of appearance. */
  errors: string[];
  line: string;
}
