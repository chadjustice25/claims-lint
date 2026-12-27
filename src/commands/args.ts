// The three rules every flag that takes a value follows (DESIGN.md 5.1, T-EXIT-05):
// the word after the flag is its value, whatever it starts with; a missing or
// empty value, and a second use of the flag, are errors.

export type FlagValue = { ok: true; value: string } | { ok: false; message: string };

/** `name` is the value's name in the usage line (`FILE`, `PATH`, `ID,...`). */
export function flagValue(
  command: string,
  flag: string,
  name: string,
  value: string | undefined,
  seen: boolean,
): FlagValue {
  if (seen) return { ok: false, message: `${command} takes one ${flag} ${name}` };
  if (value === undefined || value === "") return { ok: false, message: `${command} needs ${flag} ${name}` };
  return { ok: true, value };
}

// What `check` and `selftest` share: the rules file, `--only`, and the two kinds of
// ERROR line (DESIGN.md 5.1, 5.5, 5.7).

import { loadRulesFile } from "../rules/load.js";
import type { Rule, RulesFile } from "../rules/schema.js";
import { formatError, validateRules } from "../rules/validate.js";
import type { CommandResult } from "./validate.js";

export function oneError(message: string): CommandResult {
  return { line: `ERROR claims-lint: ${message}`, code: 3 };
}

/** What `validate` prints for an invalid rules file: every message, then the result line. */
export function rulesProblem(messages: string[]): CommandResult {
  const first = messages[0] ?? "invalid rules file";
  const more = messages.length - 1;
  const suffix = more === 0 ? "" : more === 1 ? " (+1 more error)" : ` (+${more} more errors)`;
  return { lines: messages, line: `ERROR claims-lint: ${first}${suffix}`, code: 3 };
}

export type LoadedRules =
  | { ok: true; rulesFile: RulesFile; counts: { approved: number; candidate: number; retired: number } }
  | { ok: false; result: CommandResult };

/** Read and validate the rules file; an invalid one gives the ERROR result of NSZ-01 or NSZ-02. */
export function loadValidRules(path: string): LoadedRules {
  const loaded = loadRulesFile(path);
  if (!loaded.ok) {
    return {
      ok: false,
      result: rulesProblem(
        loaded.errors.map((e) =>
          e.line === null ? e.message : formatError(path, { code: e.code, line: e.line, message: e.message }),
        ),
      ),
    };
  }
  const v = validateRules(loaded);
  if (!v.ok) return { ok: false, result: rulesProblem(v.errors.map((e) => formatError(path, e))) };
  return { ok: true, rulesFile: v.rules, counts: v.counts };
}

/** `--only` against the rules the command runs (NSZ-10): the rules it names, or the message of the ERROR. */
export function selectOnly(
  run: Rule[],
  only: string[] | undefined,
): { ok: true; rules: Rule[] } | { ok: false; message: string } {
  if (only === undefined) return { ok: true, rules: run };
  const ids = new Set(run.map((r) => r.id));
  const hit = only.filter((id) => ids.has(id));
  const miss = only.find((id) => !ids.has(id));
  if (hit.length === 0) return { ok: false, message: "--only matched no rules" };
  if (miss !== undefined) return { ok: false, message: `--only matched no rule "${miss}"` };
  return { ok: true, rules: run.filter((r) => only.includes(r.id)) };
}
