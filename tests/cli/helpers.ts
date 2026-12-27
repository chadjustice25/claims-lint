import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect } from "vitest";
import { loadSchema, validate } from "../unit/report/schema.js";

export const ROOT = resolve(".");
export const CLI = join(ROOT, "dist", "cli.js");
export const JANE = "examples/jane-doe/rules.yaml";
export const RESULT = /^(PASS|FAIL|ERROR) claims-lint( [a-z]+)?: /;

export interface Run {
  code: number | null;
  stdout: string;
  stderr: string;
  lines: string[];
  last: string;
  /** The JSON report the run wrote, when it wrote one. */
  json?: Record<string, unknown>;
}

export interface Options {
  /** Folder to run in; paths in `args` are relative to it. */
  dir?: string;
  input?: string | Buffer;
  env?: Record<string, string>;
  /** Add `--json` to every `check` run and check the report (default true). */
  json?: boolean;
}

let counter = 0;
const schema = loadSchema();

/** A fresh folder holding a copy of Jane Doe's rules as `rules.yaml`. */
export function workDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "claims-lint-check-"));
  copyFileSync(join(ROOT, JANE), join(dir, "rules.yaml"));
  return dir;
}

export function write(dir: string, name: string, content: string | Buffer): string {
  writeFileSync(join(dir, name), content);
  return name;
}

/** Run the built command. Every `check` run also writes its JSON report, which must
 *  match the schema, and whose result and exit code must match the process (T-OUT-06). */
export function claims(args: string[], o: Options = {}): Run {
  const dir = o.dir ?? ROOT;
  let argv = args;
  let auto: string | undefined;
  if (args[0] === "check" && o.json !== false && !args.includes("--json")) {
    auto = join(dir === ROOT ? tmpdir() : dir, `.auto-report-${process.pid}-${counter++}.json`);
    argv = [...args, "--json", auto];
  }
  const r = spawnSync("node", [CLI, ...argv], {
    cwd: dir,
    encoding: "utf8",
    input: o.input,
    env: { ...process.env, ...o.env },
    maxBuffer: 256 * 1024 * 1024,
  });
  const lines = r.stdout.trimEnd().split("\n");
  const run: Run = { code: r.status, stdout: r.stdout, stderr: r.stderr, lines, last: lines[lines.length - 1] ?? "" };
  if (auto !== undefined && existsSync(auto)) {
    run.json = checkReport(auto, run);
  }
  return run;
}

/** Validate a JSON report file against the schema and against the run it came from. */
export function checkReport(path: string, run: Run): Record<string, unknown> {
  const doc = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  expect(validate(schema, doc)).toEqual([]);
  expect(doc["exit_code"]).toBe(run.code);
  expect(run.last.startsWith(`${doc["result"] as string} claims-lint`)).toBe(true);
  return doc;
}

/** A rules file with one forbid rule, as the validator wants it (fixtures included). */
export function forbidRules(id: string, term: string, extra = ""): string {
  return [
    "schema: claims-lint/v1",
    "defaults: { case: insensitive, near_words: 8, require_window: paragraph, newline_is_boundary: false }",
    "rules:",
    `  - id: ${id}`,
    "    type: forbid",
    "    severity: error",
    "    status: approved",
    '    message: "A test rule."',
    "    source: { kind: external, ref: test }",
    '    approved: { by: "Test", date: "2026-10-25" }',
    `    terms: ["${term}"]`,
    extra,
    "    fixtures:",
    "      must_fail:",
    `        - { text: "has ${term} in it", reason: '${id} forbidden term "${term}"' }`,
    "      must_pass:",
    '        - { text: "nothing here" }',
    "",
  ].join("\n");
}
