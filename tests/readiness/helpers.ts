import { afterAll, beforeAll, vi } from "vitest";
// Shared by the readiness tests. Every repository here is a throwaway one under
// the temporary folder; nothing in this repository is changed, and no git
// config is touched (identity comes from environment variables, and the global
// and system config are switched off for every git call).
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";

vi.setConfig({ testTimeout: 120000 });

export const REPO = resolve(__dirname, "..", "..");
export const IDENTITY = "74884342+chadjustice25@users.noreply.github.com";

export interface Result {
  code: number | null;
  stdout: string;
  stderr: string;
  lines: string[];
  last: string;
}

export function result(r: { status: number | null; stdout: string; stderr: string }): Result {
  const lines = r.stdout.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, lines, last: lines[lines.length - 1] ?? "" };
}

const nodeDir = dirname(process.execPath);

/** The directory that holds gitleaks, found on the PATH of the test run. */
export function gitleaksDir(): string {
  for (const d of (process.env.PATH ?? "").split(delimiter)) {
    if (d && existsSync(join(d, "gitleaks"))) return d;
  }
  throw new Error("gitleaks is not on PATH: these tests need it (CI installs it before the tests)");
}

export const BASE_PATH = [nodeDir, gitleaksDir(), "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(delimiter);
/** A PATH with every tool the scripts use, and no gitleaks. */
export const NO_GITLEAKS_PATH = [nodeDir, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(delimiter);

export const GIT_ENV: Record<string, string> = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Chad Justice",
  GIT_AUTHOR_EMAIL: IDENTITY,
  GIT_COMMITTER_NAME: "Chad Justice",
  GIT_COMMITTER_EMAIL: IDENTITY,
};

function cleanEnv(extra: Record<string, string | undefined>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: BASE_PATH,
    HOME: tmpdir(),
    TMPDIR: process.env.TMPDIR ?? tmpdir(),
    ...GIT_ENV,
  };
  for (const [k, v] of Object.entries(extra)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return env;
}

export function git(dir: string, args: string[], env: Record<string, string | undefined> = {}): string {
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8", env: cleanEnv(env) });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout;
}

export function commit(dir: string, message: string, env: Record<string, string | undefined> = {}): string {
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "--allow-empty", "-m", message], env);
  return git(dir, ["rev-parse", "HEAD"]).trim();
}

export function tempDir(prefix = "readiness-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function remove(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

export function write(dir: string, path: string, text: string): void {
  const full = join(dir, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

export function copyScripts(dir: string, names: string[]): void {
  mkdirSync(join(dir, "scripts"), { recursive: true });
  // Every .js script ends through finish.js.
  for (const n of names.some((x) => x.endsWith(".js")) ? [...names, "finish.js"] : names) {
    copyFileSync(join(REPO, "scripts", n), join(dir, "scripts", n));
    chmodSync(join(dir, "scripts", n), 0o755);
  }
}

/** node_modules and dist of this repository, linked in, so the copied scripts can import them. */
export function linkBuild(dir: string): void {
  symlinkSync(join(REPO, "node_modules"), join(dir, "node_modules"));
  symlinkSync(join(REPO, "dist"), join(dir, "dist"));
}

export function runNode(dir: string, script: string, args: string[], env: Record<string, string | undefined> = {}): Result {
  return result(
    spawnSync("node", [join(dir, "scripts", script), ...args], {
      cwd: tmpdir(),
      encoding: "utf8",
      env: cleanEnv(env),
      timeout: 60000,
    }),
  );
}

/** The output of a script as a reader gets it that starts to read only after a second. */
export function readSlowly(dir: string, script: string, args: string[]): Result {
  return result(
    spawnSync("sh", ["-c", 'node "$0" "$@" | (sleep 1; cat)', join(dir, "scripts", script), ...args], {
      cwd: tmpdir(),
      encoding: "utf8",
      env: cleanEnv({}),
      timeout: 60000,
      maxBuffer: 16 * 1024 * 1024,
    }),
  );
}

export function ready(
  dir: string,
  mode: "--ci" | "--local" | string,
  env: Record<string, string | undefined> = {},
  cwd: string = tmpdir(),
): Result {
  return result(
    spawnSync("bash", [join(dir, "scripts", "public-readiness.sh"), ...(mode === "" ? [] : [mode])], {
      cwd,
      encoding: "utf8",
      env: cleanEnv(env),
      timeout: 120000,
    }),
  );
}

// Test IDs are built from parts, so this file and the tests that use it never
// hold the literal ID that P1 looks for in this repository's own tests.
export const ID_NSZ = "T-NSZ-";
export const ID_NET = "T-NET-";

/** A test file that declares the tests P1 looks for (L6 and L7), with their IDs built from parts. */
export function testFile(nsz = `${ID_NSZ}04, 05, 06, 07`, net = `${ID_NET}01`): string {
  return `import { it } from "vitest";\nit(${JSON.stringify(`${nsz}: x`)}, () => {});\nit(${JSON.stringify(`${net}: y`)}, () => {});\n`;
}

export const README = `# fixture

## What this does not do

- **L1.** one
- **L2.** two
- **L3.** three
- **L4.** four
- **L5.** five
- **L6.** six
- **L7.** seven
- **L8.** eight
- **L9.** nine

## How this was built

| Order | What | Attempts | Tokens |
|---|---|---|---|
| [001](docs/tasks/001-first.md) | First | 1 | 100 |
| [002](docs/tasks/002-second.md) | Second | 2 | 250 |
| **Total** | | **3** | **350** |

## Licence

MIT
`;

export const LICENSE = `MIT License

Copyright (c) 2026 Chad Justice

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

export const WORKFLOW = `name: ci
on:
  pull_request:
jobs:
  check:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
      - run: npm ci
`;

export const LOG =
  [
    { record_type: "attempt", task_id: "001-first", usage: { total_tokens: 100 } },
    { record_type: "attempt", task_id: "002-second", usage: { total_tokens: 150 } },
    { record_type: "note", task_id: "002-second" },
    { record_type: "attempt", task_id: "002-second", usage: { total_tokens: 100 } },
    { record_type: "attempt", task_id: "003-not-merged", usage: { total_tokens: 999 } },
  ]
    .map((r) => JSON.stringify(r))
    .join("\n") + "\n";

export function taskFile(status: string): string {
  return `# task\n**Status:** ${status} · **Branch:** \`task/x\`\n`;
}

/** A private rules file that is valid and forbids one invented word. */
export function privateRules(term: string): string {
  return `schema: claims-lint/v1
rules:
  - id: XX-001
    type: forbid
    severity: error
    status: approved
    message: "Invented."
    source:
      kind: external
      ref: "invented"
    approved: { by: "Nobody", date: "2026-01-01" }
    terms: ["${term}"]
    fixtures:
      must_fail:
        - text: "We ${term} it."
          reason: 'XX-001 forbidden term "${term}"'
      must_pass:
        - text: "We did it."
`;
}

/** A throwaway repository that passes `--ci`, with the scripts copied in. */
export function makeRepo(dir: string): void {
  mkdirSync(dir, { recursive: true });
  copyScripts(dir, ["public-readiness.sh", "check-deps.js", "check-provenance.js", "term-overlap.js"]);
  linkBuild(dir);
  for (const f of ["package.json", "package-lock.json", "examples/jane-doe/rules.yaml", "examples/wrenfield-aq/rules.yaml"]) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    copyFileSync(join(REPO, f), join(dir, f));
  }
  write(dir, "README.md", README);
  write(dir, "LICENSE", LICENSE);
  write(dir, ".gitignore", "node_modules\ndist\n");
  write(dir, "src/main.ts", "export const x = 1;\n");
  write(dir, "tests/unit.test.ts", testFile());
  write(dir, ".github/workflows/ci.yml", WORKFLOW);
  write(dir, "docs/DESIGN.md", "# design\n\nPlain text.\n");
  write(dir, "docs/tasks/001-first.md", taskFile("merged"));
  write(dir, "docs/tasks/002-second.md", taskFile("merged"));
  write(dir, "docs/tasks/003-not-merged.md", taskFile("open"));
  git(dir, ["init", "-q", "-b", "main"]);
  commit(dir, "first");
}

export function readText(dir: string, path: string): string {
  return readFileSync(join(dir, path), "utf8");
}

/** A copy of a throwaway repository, symbolic links kept as links. */
export function cloneRepo(base: string, dest: string): void {
  const r = spawnSync("cp", ["-R", base, dest], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`cp failed: ${r.stderr}`);
}

/** One shared throwaway repository per test file, and `variant` to clone it with a change and a commit. */
export function useRepo(): { s: { work: string; base: string; n: number }; variant: (change: (dir: string) => void, message?: string) => string } {
  const s = { work: "", base: "", n: 0 };
  beforeAll(() => {
    s.work = tempDir("readiness-");
    s.base = join(s.work, "base");
    makeRepo(s.base);
  });
  afterAll(() => remove(s.work));
  const variant = (change: (dir: string) => void, message = "change"): string => {
    const dir = join(s.work, `v${++s.n}`);
    cloneRepo(s.base, dir);
    change(dir);
    commit(dir, message);
    return dir;
  };
  return { s, variant };
}

export const WORD = "zorblax"; // an invented word standing for a private one

export interface Private {
  DENYLIST: string;
  PRIVATE_PATTERNS: string;
  PRIVATE_RULES: string;
  HARNESS_LOG: string;
}

/** The four private inputs, as valid files in a folder outside the repository. */
export function makePrivate(dir: string, over: Partial<Record<keyof Private, string>> = {}): Private {
  mkdirSync(dir, { recursive: true });
  const files = {
    DENYLIST: over.DENYLIST ?? `${WORD}\nquux berry\n`,
    PRIVATE_PATTERNS: over.PRIVATE_PATTERNS ?? "qx[0-9]+path\n",
    PRIVATE_RULES: over.PRIVATE_RULES ?? privateRules("frobnicate"),
    HARNESS_LOG: over.HARNESS_LOG ?? LOG,
  };
  const out = {} as Private;
  for (const [k, v] of Object.entries(files)) {
    const path = join(dir, k.toLowerCase());
    writeFileSync(path, v);
    out[k as keyof Private] = path;
  }
  return out;
}

/** Wrappers for grep and git that log every argument of every call, then run the real tool. */
export function argvSpy(dir: string, logFile: string): string {
  mkdirSync(dir, { recursive: true });
  for (const tool of ["grep", "git", "node", "tr", "sort", "gitleaks"]) {
    let real = "";
    for (const d of BASE_PATH.split(delimiter)) {
      if (existsSync(join(d, tool))) {
        real = join(d, tool);
        break;
      }
    }
    if (real === "") continue;
    writeFileSync(join(dir, tool), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${logFile}'\nexec '${real}' "$@"\n`);
    chmodSync(join(dir, tool), 0o755);
  }
  return [dir, BASE_PATH].join(delimiter);
}
