import { loadRulesFile } from "../rules/load.js";
import { formatError, validateRules } from "../rules/validate.js";

// Exit codes (DESIGN.md 5.5): 0 PASS, 1 FAIL, 3 ERROR. Nothing else.
export type ExitCode = 0 | 1 | 3;

export interface CommandResult {
  /** Lines printed before the result line. */
  lines?: string[];
  /** The result line: always the last line printed. */
  line: string;
  code: ExitCode;
}

export type Handler = (args: string[]) => CommandResult;

const NEEDS_RULES: CommandResult = {
  line: "ERROR claims-lint: validate needs --rules FILE",
  code: 3,
};

// `claims-lint validate --rules FILE` (DESIGN.md 5.1, 1.7).
export const validateCommand: Handler = (args) => {
  // Left to right; the first problem wins. `--rules` takes the next word as
  // the file, whatever it starts with.
  let path: string | undefined;
  let sawRules = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] as string;
    if (arg === "--rules") {
      if (sawRules) {
        return { line: "ERROR claims-lint: validate takes one --rules FILE", code: 3 };
      }
      const value = args[i + 1];
      if (value === undefined || value === "") return NEEDS_RULES;
      sawRules = true;
      path = value;
      i += 1;
    } else if (arg.startsWith("-")) {
      return { line: `ERROR claims-lint: unknown flag "${arg}"`, code: 3 };
    } else {
      return { line: `ERROR claims-lint: unexpected argument "${arg}"`, code: 3 };
    }
  }
  if (!sawRules || path === undefined) return NEEDS_RULES;

  const loaded = loadRulesFile(path);
  let messages: string[];
  if (!loaded.ok) {
    messages = loaded.errors.map((e) =>
      e.line === null ? e.message : formatError(path, { code: e.code, line: e.line, message: e.message }),
    );
  } else {
    const result = validateRules(loaded);
    if (result.ok) {
      const { approved, candidate, retired } = result.counts;
      const n = approved + candidate + retired;
      return {
        line: `PASS claims-lint validate: ${n} rules (${approved} approved, ${candidate} candidate, ${retired} retired)`,
        code: 0,
      };
    }
    messages = result.errors.map((e) => formatError(path, e));
  }

  const first = messages[0] ?? "invalid rules file";
  const more = messages.length - 1;
  const suffix = more === 0 ? "" : more === 1 ? " (+1 more error)" : ` (+${more} more errors)`;
  return {
    lines: messages,
    line: `ERROR claims-lint: ${first}${suffix}`,
    code: 3,
  };
};
