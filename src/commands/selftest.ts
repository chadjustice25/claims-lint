import { errorLine, plural } from "../report/summary.js";
import type { Rule } from "../rules/schema.js";
import { flagValue, loadValidRules, oneError, selectOnly } from "./args.js";
import { selftestRule } from "./selftest-rule.js";
import type { FixtureResult } from "./selftest-rule.js";
import type { CommandResult, Handler } from "./validate.js";
import { readVersion } from "./version.js";

// `claims-lint selftest --rules RULES [--only ID,...]` (DESIGN.md 5.1, 6.1, 6.2, 6.4).

interface SelftestArgs {
  rules: string;
  only: string[] | undefined;
}

type Parsed = { ok: true; args: SelftestArgs } | { ok: false; message: string };

// Arguments are read left to right and the first problem is the one reported.
// `--mutate` is not built yet: it is an unknown flag.
function parseArgs(argv: string[]): Parsed {
  let rules: string | undefined;
  let only: string[] | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] as string;
    if (arg === "--rules") {
      const v = flagValue("selftest", "--rules", "FILE", argv[i + 1], rules !== undefined);
      if (!v.ok) return { ok: false, message: v.message };
      rules = v.value;
      i += 1;
    } else if (arg === "--only") {
      const v = flagValue("selftest", "--only", "ID,...", argv[i + 1], only !== undefined);
      if (!v.ok) return { ok: false, message: v.message };
      only = v.value.split(",");
      i += 1;
    } else if (arg.startsWith("-")) {
      return { ok: false, message: `unknown flag "${arg}"` };
    } else {
      return { ok: false, message: `unexpected argument "${arg}"` };
    }
  }
  if (rules === undefined) return { ok: false, message: "selftest needs --rules FILE" };
  return { ok: true, args: { rules, only } };
}

/** The lines, the counts, the result line and the exit code, all from one list of results. */
export function summarizeSelftest(rulesRun: number, results: FixtureResult[]): CommandResult {
  const lines = results.flatMap((r) => r.lines);
  const errors = results.flatMap((r) => r.errors);
  const failed = results.filter((r) => r.outcome === "fail");
  const counts = [
    plural(rulesRun, "rule", "rules"),
    plural(results.length, "fixture", "fixtures"),
    plural(failed.length, "failure", "failures"),
  ].join(", ");
  // An ERROR about a fixture ends with the counts too, after a `;` (DESIGN.md 5.6, 6.4).
  if (errors.length > 0) {
    return { lines, line: `${errorLine(errors)}; ${counts}`, code: 3 };
  }
  const head = `claims-lint selftest: ${counts}`;
  const first = failed[0];
  if (first === undefined) return { lines, line: `PASS ${head}`, code: 0 };
  return { lines, line: `FAIL ${head} (first: ${first.rule} ${first.name})`, code: 1 };
}

export const selftestCommand: Handler = (argv) => {
  const parsed = parseArgs(argv);
  if (!parsed.ok) return oneError(parsed.message);
  const a = parsed.args;

  const loaded = loadValidRules(a.rules);
  if (!loaded.ok) return loaded.result;
  const { rulesFile, counts } = loaded;

  // `selftest` runs candidate and approved rules; a retired rule is validated and never run.
  const testable: Rule[] = rulesFile.rules.filter((r) => r.status !== "retired");
  if (testable.length === 0) return oneError(`no rules to test in "${a.rules}" (${counts.retired} retired)`);
  const picked = selectOnly(testable, a.only);
  if (!picked.ok) return oneError(picked.message);

  const n = picked.rules.length;
  const run = a.only === undefined ? plural(n, "rule", "rules") : `${n} of ${plural(testable.length, "rule", "rules")}`;
  const header = `claims-lint ${readVersion()}  rules: ${a.rules}  (${run} run, ${counts.retired} retired skipped)`;
  const results = picked.rules.flatMap((rule) => selftestRule(rule, rulesFile.defaults));
  const done = summarizeSelftest(picked.rules.length, results);
  return { lines: [header, ...(done.lines ?? [])], line: done.line, code: done.code };
};
