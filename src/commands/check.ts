import { readFileSync, readSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { extname, resolve } from "node:path";

import { jsonReport } from "../report/json.js";
import { summarize } from "../report/summary.js";
import { textLines } from "../report/text.js";
import type { FileReport, RunModel } from "../report/types.js";
import { loadRulesFile, reasonFor } from "../rules/load.js";
import type { Format, Rule, RulesFile } from "../rules/schema.js";
import { formatError, validateRules } from "../rules/validate.js";
import type { ScopeMode } from "../text/scope.js";
import { flagValue } from "./args.js";
import { checkFile } from "./check-file.js";
import type { CheckConfig } from "./check-file.js";
import type { CommandResult, Handler } from "./validate.js";
import { readVersion } from "./version.js";

// `claims-lint check FILE... --rules RULES [...]` (DESIGN.md 5.1 to 5.7).

interface CheckArgs {
  rules: string;
  scope: ScopeMode;
  requireMarkers: boolean;
  splitLines: boolean;
  stdinFormat: Format;
  only: string[] | undefined;
  strict: boolean;
  showAllowed: boolean;
  json: string | undefined;
  /** In the order given; `-` is standard input. */
  files: string[];
}

type Parsed = { ok: true; args: CheckArgs } | { ok: false; message: string };

const SCOPES: readonly string[] = ["auto", "markers", "whole"];
const STDIN_FORMATS: readonly string[] = ["txt", "md"];

// Arguments are read left to right and the first problem is the one reported.
function parseArgs(argv: string[]): Parsed {
  let rules: string | undefined;
  let scope: ScopeMode | undefined;
  let stdinFormat: Format | undefined;
  let only: string[] | undefined;
  let json: string | undefined;
  let requireMarkers = false;
  let splitLines = false;
  let strict = false;
  let showAllowed = false;
  let sawStdin = false;
  const files: string[] = [];
  const fail = (message: string): Parsed => ({ ok: false, message });

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] as string;
    switch (arg) {
      case "--rules": {
        const v = flagValue("check", "--rules", "FILE", argv[i + 1], rules !== undefined);
        if (!v.ok) return fail(v.message);
        rules = v.value;
        i += 1;
        break;
      }
      case "--scope": {
        const v = flagValue("check", "--scope", "auto|markers|whole", argv[i + 1], scope !== undefined);
        if (!v.ok) return fail(v.message);
        if (!SCOPES.includes(v.value)) return fail("--scope must be auto, markers or whole");
        scope = v.value as ScopeMode;
        i += 1;
        break;
      }
      case "--stdin-format": {
        const v = flagValue("check", "--stdin-format", "txt|md", argv[i + 1], stdinFormat !== undefined);
        if (!v.ok) return fail(v.message);
        if (!STDIN_FORMATS.includes(v.value)) return fail("--stdin-format must be txt or md");
        stdinFormat = v.value as Format;
        i += 1;
        break;
      }
      case "--only": {
        const v = flagValue("check", "--only", "ID,...", argv[i + 1], only !== undefined);
        if (!v.ok) return fail(v.message);
        only = v.value.split(",");
        i += 1;
        break;
      }
      case "--json": {
        const v = flagValue("check", "--json", "PATH", argv[i + 1], json !== undefined);
        if (!v.ok) return fail(v.message);
        json = v.value;
        i += 1;
        break;
      }
      case "--require-markers":
        requireMarkers = true;
        break;
      case "--split-lines":
        splitLines = true;
        break;
      case "--strict":
        strict = true;
        break;
      case "--show-allowed":
        showAllowed = true;
        break;
      case "-":
        if (sawStdin) return fail("check takes one -");
        sawStdin = true;
        files.push(arg);
        break;
      default:
        if (arg.startsWith("-")) return fail(`unknown flag "${arg}"`);
        files.push(arg);
    }
  }
  if (rules === undefined) return fail("check needs --rules FILE");
  if (requireMarkers && scope === "whole") return fail("--require-markers cannot be used with --scope whole");
  return {
    ok: true,
    args: {
      rules,
      scope: scope ?? "auto",
      requireMarkers,
      splitLines,
      stdinFormat: stdinFormat ?? "txt",
      only,
      strict,
      showAllowed,
      json,
      files,
    },
  };
}

function canonical(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
}

// Does the path name the same file, through `./`, a symbolic link or a hard link?
function sameFile(a: string, b: string): boolean {
  try {
    const x = statSync(a);
    const y = statSync(b);
    if (x.ino !== 0 && x.ino === y.ino && x.dev === y.dev) return true;
  } catch {
    // One of them does not exist: compare the names.
  }
  return canonical(a) === canonical(b);
}

function readStdin(): Buffer {
  const chunks: Buffer[] = [];
  const buf = Buffer.alloc(65536);
  for (;;) {
    let n: number;
    try {
      n = readSync(0, buf, 0, buf.length, null);
    } catch (e) {
      const code = (e as { code?: unknown }).code;
      if (code === "EAGAIN") {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
        continue;
      }
      if (code === "EOF") break;
      throw e;
    }
    if (n === 0) break;
    chunks.push(Buffer.from(buf.subarray(0, n)));
  }
  return Buffer.concat(chunks);
}

const FORMATS: Record<string, Format> = { ".txt": "txt", ".md": "md", ".markdown": "md" };

function formatOf(path: string): Format | undefined {
  const ext = extname(path).toLowerCase();
  return Object.hasOwn(FORMATS, ext) ? FORMATS[ext] : undefined;
}

function failedFile(path: string, message: string): FileReport {
  return {
    path,
    errors: [message],
    judged: false,
    scope: null,
    segments: 0,
    words: 0,
    filters: [],
    findings: [],
    allowed: [],
    allowedCounts: [],
    index: null,
  };
}

// What `validate` prints for an invalid rules file: every message, then the result line.
function rulesProblem(messages: string[]): CommandResult {
  const first = messages[0] ?? "invalid rules file";
  const more = messages.length - 1;
  const suffix = more === 0 ? "" : more === 1 ? " (+1 more error)" : ` (+${more} more errors)`;
  return { lines: messages, line: `ERROR claims-lint: ${first}${suffix}`, code: 3 };
}

function oneError(message: string): CommandResult {
  return { line: `ERROR claims-lint: ${message}`, code: 3 };
}

export const checkCommand: Handler = (argv) => {
  const parsed = parseArgs(argv);
  if (!parsed.ok) return oneError(parsed.message);
  const a = parsed.args;

  // `--json` never overwrites what the run reads, and is refused before anything is read.
  if (a.json !== undefined) {
    const json = a.json;
    if (sameFile(json, a.rules) || a.files.some((f) => f !== "-" && sameFile(json, f))) {
      return oneError(`--json would overwrite "${json}"`);
    }
  }

  // The rules file.
  const loaded = loadRulesFile(a.rules);
  let rulesFile: RulesFile;
  let counts: { approved: number; candidate: number; retired: number };
  if (!loaded.ok) {
    return rulesProblem(loaded.errors.map((e) => (e.line === null ? e.message : formatError(a.rules, { code: e.code, line: e.line, message: e.message }))));
  } else {
    const v = validateRules(loaded);
    if (!v.ok) return rulesProblem(v.errors.map((e) => formatError(a.rules, e)));
    rulesFile = v.rules;
    counts = v.counts;
  }

  const model: RunModel = {
    version: readVersion(),
    rulesFile: a.rules,
    rulesRun: 0,
    rulesApproved: counts.approved,
    rulesCandidate: counts.candidate,
    rulesRetired: counts.retired,
    onlyGiven: a.only !== undefined,
    files: [],
    fileArgs: a.files.length,
    errors: [],
    strict: a.strict,
    showAllowed: a.showAllowed,
  };

  // `--only`, then the files. An error before the files stops the run.
  let run: Rule[] = rulesFile.rules.filter((r) => r.status === "approved");
  let header = false;
  if (counts.approved === 0) {
    model.errors.push(`no approved rules in "${a.rules}" (${counts.candidate} candidate)`);
  } else {
    if (a.only !== undefined) {
      const ids = new Set(run.map((r) => r.id));
      const hit = a.only.filter((id) => ids.has(id));
      const miss = a.only.find((id) => !ids.has(id));
      if (hit.length === 0) model.errors.push("--only matched no rules");
      else if (miss !== undefined) model.errors.push(`--only matched no rule "${miss}"`);
      else run = run.filter((r) => a.only?.includes(r.id) === true);
    }
    if (model.errors.length === 0) {
      model.rulesRun = run.length;
      if (a.files.length === 0) model.errors.push("no input files");
      else {
        header = true;
        const cfg: CheckConfig = {
          rules: run,
          defaults: rulesFile.defaults,
          scope: a.scope,
          requireMarkers: a.requireMarkers,
          splitLines: a.splitLines,
        };
        for (const path of a.files) model.files.push(oneFile(path, a, cfg));
      }
    }
  }

  let summary = summarize(model);
  if (a.json !== undefined) {
    // Written for every run whose arguments and rules file are valid, ERROR runs included.
    try {
      writeFileSync(a.json, jsonReport(model, summary));
    } catch (e) {
      model.errors.push(`cannot write "${a.json}": ${reasonFor(e)}`);
      summary = summarize(model);
    }
  }
  return { lines: textLines(model, header), line: summary.line, code: summary.code };
};

function oneFile(path: string, a: CheckArgs, cfg: CheckConfig): FileReport {
  const stdin = path === "-";
  const format = stdin ? a.stdinFormat : formatOf(path);
  if (format === undefined) {
    const ext = extname(path);
    return failedFile(path, `"${path}": unsupported format "${ext}"; convert to .txt or .md first`);
  }
  let bytes: Buffer;
  try {
    bytes = stdin ? readStdin() : readFileSync(path);
  } catch (e) {
    return failedFile(path, `cannot read "${path}": ${reasonFor(e)}`);
  }
  return checkFile({ path, format, source: bytes, stdin }, cfg);
}
