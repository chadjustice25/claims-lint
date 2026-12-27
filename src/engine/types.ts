import type { CaseMode, Severity } from "../rules/schema.js";
import type { Apart, Paragraph, Span } from "../text/types.js";

// Types of the rule engine (DESIGN.md 4.8 to 4.12). Pure: no file access, no output.

/** One region, ready to be judged. Every Span is a range of `text`. */
export interface Checked {
  text: string; // normalised (DESIGN.md 4.2)
  paragraphs: Paragraph[];
  words: Span[];
  /** The blocks of `text` that stand apart from the sentences (a link's address and title, an
   *  image's title; DESIGN.md 4.3), in order of `start`. Absent when there are none. */
  apart?: Apart[];
  /** The 1-based source line of text[i]. Never decreases, except inside the blocks of `apart`
   *  and from the last of the sentences into the first of them. */
  lineOf(i: number): number;
}

export interface Finding extends Span {
  rule: string;
  severity: Severity;
  reason: string;
}

export interface Allowed extends Span {
  rule: string;
  allow: string;
}

export interface RuleResult {
  findings: Finding[];
  allowed: Allowed[];
}

export interface RuleOptions {
  /** defaults.case; a rule's own `case` wins. */
  case: CaseMode;
  /** Does the rule's `lines` filter let this source line count? Always true without a filter. */
  counts(line: number): boolean;
}
