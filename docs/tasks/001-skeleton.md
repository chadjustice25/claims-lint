# 001-skeleton (milestone M0)
**Status:** merged · **Branch:** `task/001-skeleton`

```harness-spec
{
 "spec_version": 1,
 "id": "001-skeleton",
 "family": "code",
 "task_type": "scaffold",
 "status": "merged",
 "assignee": {"person": "Chad", "agent": "claude-code", "model": "claude-sonnet-5-5"},
 "branch": "task/001-skeleton",
 "owns": [
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  ".nvmrc",
  "vitest.config.ts",
  "LICENSE",
  "src/cli.ts",
  "tests/setup/",
  "tests/cli/skeleton.test.ts"
 ],
 "forbids": [
  "checks/",
  "docs/",
  ".harness/",
  ".gitignore"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "checks/npm-check.sh",
  ".gitignore"
 ],
 "gate": {
  "argv": [
   "checks/npm-check.sh"
  ],
  "timeout_s": 600
 },
 "review_tier": "P2",
 "parallel_safe": false,
 "budget": {
  "max_attempts": 2,
  "max_tokens": null,
  "max_budget_usd": null
 },
 "checkpoint_every_n_tool_calls": 25
}
```

## Goal
Create the claims-lint project skeleton: a TypeScript CLI on Node 24 that builds, type-checks and runs a vitest suite with `npm run check`. Every later work order's gate is `npm run check`, so after this task it must exist and pass. The CLI does one real thing at this stage: `--version`. It also has the exit-code handler that every later command relies on: exit 0 PASS, 1 FAIL, 3 ERROR, nothing else, and the result line as the last line of stdout.

## Read first
- `docs/DESIGN.md`: the only design document. For this task, read §9.1 (layout, npm scripts, dependencies), §5.1 (commands, all output to stdout), §5.5 (exit codes and the top-level handler), §5.6 (result line), §9.5 (licence placeholder) and the M0 part of §10. The rest is context for later tasks.
- `checks/npm-check.sh`: the gate. It runs `npm run check` and judges by its exit code and vitest's summary.
- `.gitignore`: already written; `dist/` and `node_modules/` are ignored.

## You may change
- `package.json` (new)
- `package-lock.json` (new, written by npm)
- `tsconfig.json` (new)
- `.nvmrc` (new)
- `vitest.config.ts` (new)
- `LICENSE` (new)
- `src/cli.ts` (new)
- `tests/setup/` (new folder)
- `tests/cli/skeleton.test.ts` (new)

Nothing else. The harness's run of the gate fails on any other changed or added path.

## Build
1. Write `.nvmrc` containing exactly `24.22.3`, then run `nvm use` (or put Node 24 first on your PATH) before any npm command. `node -v` must print `v24.22.3`.
2. Write `package.json`: `"name": "claims-lint"`, `"version": "1.1.0"`, `"private": true`, `"type": "module"`, `"bin": {"claims-lint": "dist/cli.js"}`, `"engines": {"node": ">=24"}`, `"files": ["dist", "schema"]`, and the four scripts of DESIGN.md §9.1 exactly: `build` is `tsc -p tsconfig.json`, `typecheck` is `tsc -p tsconfig.json --noEmit`, `test` is `vitest run`, `check` is `npm run typecheck && npm run test`. Install with exact versions (`npm install --save-exact`): runtime dependencies `yaml@2.9.1`, `mdast-util-from-markdown@2.1.0`, `micromark-extension-gfm-table@2.1.2`, `mdast-util-gfm-table@2.0.1` and nothing else; dev dependencies `typescript@7.0.2`, `vitest@5.1.0`, `@types/node@24` (latest 24.x). Commit the resulting `package-lock.json`.
3. Write `tsconfig.json`: `strict: true`, `module` and `moduleResolution` `NodeNext`, `target` `ES2023`, `rootDir` `src`, `outDir` `dist`, `include` `["src"]`, `declaration: false`, `sourceMap: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`.
4. Write `vitest.config.ts`: tests are `tests/**/*.test.ts`, the environment is `node`, and a `globalSetup` file in `tests/setup/` runs `npm run build` once before the suite, so every CLI test spawns a freshly built `dist/cli.js` (DESIGN.md §8: CLI tests spawn the built binary). A failed build fails the run with tsc's output.
5. Write `src/cli.ts` with a `#!/usr/bin/env node` first line:
   - `--version` prints exactly one line, `PASS claims-lint version: <version>`, where `<version>` is read from `package.json` at run time (resolve it relative to the module with `import.meta.url`), and exits 0.
   - No arguments prints `ERROR claims-lint: no command given` and exits 3. An unknown command `x` prints `ERROR claims-lint: unknown command "x"`, and an unknown flag `--x` prints `ERROR claims-lint: unknown flag "--x"`; both exit 3, never 2 (§5.5).
   - A top-level handler catches every exception and unhandled rejection, prints `ERROR claims-lint: internal error: <message>` and exits 3. When the environment variable `CLAIMS_LINT_TEST_FAULT` is `1`, the CLI throws `Error("test fault")` before doing anything else, so the handler can be tested (T-EXIT-06).
   - All output goes to stdout, and the result line is always the last line of stdout (§5.1). Set `process.exitCode` and let the process end; never call `process.exit()` while output may still be buffered.
   - Structure it so later tasks add commands (`validate`, `check`, `selftest`, `explain`, `drift`) as one entry each: a table from command name to handler, where a handler returns its result line and exit code.
6. Write the licence file `LICENSE` (no extension) containing exactly the placeholder line in DESIGN.md §9.5 and a final newline.
7. Write `tests/cli/skeleton.test.ts`, spawning `node dist/cli.js` with `child_process.spawnSync`. Assert, for each case, the exit code, the exact last line of stdout, and that it matches the regex of §5.6, `^(PASS|FAIL|ERROR) claims-lint( [a-z]+)?: `:
   - `--version`: exit 0, `PASS claims-lint version: 1.1.0`, and the version equals `package.json`'s.
   - no arguments: exit 3.
   - `frobnicate`: exit 3, `ERROR claims-lint: unknown command "frobnicate"`.
   - `--bogus`: exit 3, `ERROR claims-lint: unknown flag "--bogus"`.
   - `--version` with `CLAIMS_LINT_TEST_FAULT=1`: exit 3, `ERROR claims-lint: internal error: test fault`.
   - stderr is empty in every case.
8. Commit on branch `task/001-skeleton`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Known gaps
- DESIGN.md §9.1 shows the full layout. Create only the files this order owns; empty folders for later tasks are not needed.
- TypeScript 7 is the native compiler. If `tsc -p tsconfig.json` from `typescript@7.0.2` rejects an option above, drop that option, say which one and why in your report, and keep `strict`.
- `schema/` in `"files"` does not exist yet; npm does not fail on that.
- The gate path in the header is repo-relative and runs from the main checkout, never your worktree. Run it as the Done-when command shows; outside the harness it skips the ownership check and says so.

## Done when
- [ ] `node -v` prints `v24.22.3`, and `npm ci` exits 0 in your worktree.
- [ ] `npm run check` exits 0, and `npm run build && node dist/cli.js --version` prints `PASS claims-lint version: 1.1.0`.
- [ ] `node dist/cli.js --bogus; echo "exit $?"` prints `ERROR claims-lint: unknown flag "--bogus"` and then `exit 3`.
- [ ] `node -e "const p=require('./package.json');process.exit(Object.keys(p.dependencies).sort().join()==='mdast-util-from-markdown,mdast-util-gfm-table,micromark-extension-gfm-table,yaml'&&p.private===true?0:1)"` exits 0.
- [ ] The gate passes from the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"` prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- Any command other than `--version`; the rules loader, `validate`, and every later section of DESIGN.md.
- `README.md`, CI, `scripts/`, `schema/`, `examples/`.
- Editing `docs/`, `checks/`, `.harness/` or `.gitignore`.

## Result
Merged 2026-11-18 as `9f657cd` (fast-forward). Attempt 1 passed the gate with the ownership check on: `PASS npm-check: type check clean, 5 tests passed in 1 files; only owned paths changed`. Worker: Sonnet 5.5 at medium effort, 80,604 tokens, 22 tool calls, about 2.5 minutes.

- Deviations: `tsconfig.json` adds `"types": ["node"]`; `@types/node` resolved to `24.19.2`. Every listed compiler option was accepted.
- The sandbox refused `source ~/.nvm/nvm.sh`; the worker put Node 24's `bin` first on `PATH`. Orders 002 to 005 now say so.
- The worker read the gate's Done-when line as "run from the main checkout"; orders 002 to 005 now say to run it from the worktree's root.
- `npm audit`: 0 vulnerabilities in runtime dependencies; 5 high in development dependencies (`picomatch`, through the test toolchain). Not shipped; left for a later dependency override.

## Review
Reviewed 2026-11-18 by Gemini (`gemini-3.8-flash-high`, Antigravity CLI 1.5.9, Google pool) on `b5baa4f`, from `docs/reviews/m0-001-003_BRIEF.md`, run as three scoped passes (design, tests, open choices). Replies: `docs/reviews/m0-001-003_gemini-3.8-flash-high_{design,tests,choices}.md`. Each finding re-run and checked by mutation in `docs/reviews/m0-001-003_verification.md`.

- Confirmed T-F6 (P2): `tests/cli/skeleton.test.ts` reads only the last line of stdout, so a `--version` that prints extra lines before its result line passes (DESIGN.md §5.1: "prints one line").
- Confirmed T-F5 (P3): the `process.on` fault listeners (`src/cli.ts:63-64`) can be deleted without a test failing; the fault switch throws synchronously inside the `try`. No asynchronous path exists yet.
- Nothing found against DESIGN.md §5.1, §5.5, §5.6, §9.1 or §9.5; the reviewer ran every CLI case by hand.
- Follow-ups proposed: h (in 008-test-hardening) and g (009-async-fault, held).
