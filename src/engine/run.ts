import type { Rule } from "../rules/schema.js";
import { runCeiling } from "./ceiling.js";
import { runForbid } from "./forbid.js";
import { runRequireWith } from "./require-with.js";
import type { Checked, RuleOptions, RuleResult } from "./types.js";

/** Judge one rule against one region (DESIGN.md 4.8 to 4.10, 4.12). Findings and
 *  allowed occurrences come back in order of start. */
export function runRule(rule: Rule, t: Checked, opts: RuleOptions): RuleResult {
  switch (rule.type) {
    case "forbid":
      return runForbid(rule, t, opts);
    case "require_with":
      return runRequireWith(rule, t, opts);
    case "ceiling":
      return runCeiling(rule, t, opts);
  }
}
