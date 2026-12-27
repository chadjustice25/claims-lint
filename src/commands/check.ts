import { fstatSync, lstatSync, readFileSync, readlinkSync, readSync, realpathSync, statSync, writeFileSync } from "node:fs";
import type { Stats } from "node:fs";
import { dirname, extname, isAbsolute, join, sep } from "node:path";

import { jsonReport } from "../report/json.js";
import { summarize } from "../report/summary.js";
import { textLines } from "../report/text.js";
import type { FileReport, RunModel } from "../report/types.js";
import { reasonFor } from "../rules/load.js";
import type { Format, Rule, RulesFile } from "../rules/schema.js";
import type { ScopeMode } from "../text/scope.js";
import { flagValue, loadValidRules, oneError, selectOnly } from "./args.js";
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
// Found when the second of the two flags is read (DESIGN.md 5.1).
const CONFLICT = "--require-markers cannot be used with --scope whole";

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
        if (requireMarkers && scope === "whole") return fail(CONFLICT);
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
        if (scope === "whole") return fail(CONFLICT);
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

// Where a path leads, also when the file at its end does not exist yet. It is walked one name
// at a time, as the system does: every symbolic link on the way is followed, one that dangles
// included, and `..` is taken from the folder a link led to, not from the written path.
function resolveLoose(p: string, depth = 0): string {
  let cur = isAbsolute(p) ? sep : realpathSync(process.cwd());
  const todo = p.split(sep).filter((x) => x !== "" && x !== ".");
  while (todo.length > 0) {
    const name = todo.shift() as string;
    if (name === "..") {
      cur = dirname(cur);
      continue;
    }
    const next = join(cur, name);
    let link: string | undefined;
    try {
      if (lstatSync(next).isSymbolicLink()) link = readlinkSync(next);
    } catch {
      return join(next, ...todo); // nothing there: the rest is taken as written
    }
    if (link === undefined) {
      cur = next;
    } else if (depth >= 40) {
      return join(next, ...todo);
    } else {
      return resolveLoose([isAbsolute(link) ? "" : cur, link, ...todo].join(sep), depth + 1);
    }
  }
  return cur;
}

function sameIdentity(x: Stats, y: Stats): boolean {
  return x.ino !== 0 && x.ino === y.ino && x.dev === y.dev;
}

function statOf(p: string): Stats | undefined {
  try {
    return statSync(p);
  } catch {
    return undefined;
  }
}

// Does the path name the same file, through `./`, a symbolic link or a hard link? By device and
// inode where both exist, otherwise by where the path leads.
function sameFile(a: string, b: string): boolean {
  const x = statOf(a);
  const y = statOf(b);
  if (x !== undefined && y !== undefined) return sameIdentity(x, y);
  return resolveLoose(a) === resolveLoose(b);
}

// A file or pipe that a standard stream is open on; a terminal or /dev/null is not one.
function streamFile(fd: number): Stats | undefined {
  try {
    const s = fstatSync(fd);
    return s.isCharacterDevice() ? undefined : s;
  } catch {
    return undefined;
  }
}

/** The ERROR of a `--json` path that would damage a file of this run, or undefined (DESIGN.md 5.4). */
function jsonRefusal(a: CheckArgs, json: string): string | undefined {
  const overwrite = `--json would overwrite "${json}"`;
  if (sameFile(json, a.rules) || a.files.some((f) => f !== "-" && sameFile(json, f))) return overwrite;
  const target = statOf(json);
  if (target !== undefined) {
    const stdin = a.files.includes("-") ? streamFile(0) : undefined;
    if (stdin !== undefined && sameIdentity(stdin, target)) return overwrite;
    const stdout = streamFile(1);
    if (stdout !== undefined && sameIdentity(stdout, target)) {
      return `--json and standard output are the same file "${json}"`;
    }
  }
  return undefined;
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

export const checkCommand: Handler = (argv) => {
  const parsed = parseArgs(argv);
  if (!parsed.ok) return oneError(parsed.message);
  const a = parsed.args;

  // `--json` never overwrites what the run reads, and is refused before anything is read.
  if (a.json !== undefined) {
    const refused = jsonRefusal(a, a.json);
    if (refused !== undefined) return oneError(refused);
  }

  // The rules file.
  const loaded = loadValidRules(a.rules);
  if (!loaded.ok) return loaded.result;
  const rulesFile: RulesFile = loaded.rulesFile;
  const counts = loaded.counts;

  const model: RunModel = {
    version: readVersion(),
    rulesFile: a.rules,
    rulesRun: 0,
    rulesSelected: 0,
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
    const picked = selectOnly(run, a.only);
    if (!picked.ok) model.errors.push(picked.message);
    else run = picked.rules;
    if (model.errors.length === 0) {
      model.rulesSelected = run.length;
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
        // The rules that judged some text: none when no file could be judged.
        if (model.files.some((f) => f.judged)) model.rulesRun = run.length;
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
