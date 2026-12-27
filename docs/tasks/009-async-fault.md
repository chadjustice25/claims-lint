# 009-async-fault (fix from the review of 001 to 003)
**Status:** merged · **Branch:** `task/009-async-fault`

```harness-spec
{
 "spec_version": 1,
 "id": "009-async-fault",
 "family": "code",
 "task_type": "cli-command",
 "status": "merged",
 "assignee": null,
 "branch": "task/009-async-fault",
 "owns": [
  "src/cli.ts",
  "tests/cli/skeleton.test.ts"
 ],
 "forbids": [
  "checks/",
  "docs/",
  ".harness/",
  "package.json",
  "package-lock.json",
  "schema/",
  "src/rules/"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "checks/npm-check.sh",
  "src/cli.ts",
  "tests/cli/skeleton.test.ts"
 ],
 "gate": {
  "argv": [
   "checks/npm-check.sh"
  ],
  "timeout_s": 600
 },
 "review_tier": "P3",
 "parallel_safe": false,
 "budget": {
  "max_attempts": 2,
  "max_tokens": null,
  "max_budget_usd": null
 },
 "checkpoint_every_n_tool_calls": 25
}
```

**Held** since 2026-11-18 by the maintainer, until the first asynchronous command is built and DESIGN.md §5.5 names the two fault values below. Do not route it before then.

## Goal
Test the two process-level fault listeners in `src/cli.ts` (`uncaughtException` and `unhandledRejection`). An independent review of work order 001 (`docs/reviews/m0-001-003_verification.md`, finding T-F5) showed that both lines can be deleted without a test failing: the test-only fault switch throws inside `run()`, where the `try`/`catch` catches it, so the listeners never run. No command is asynchronous yet, so no real path reaches them either. That is why this order waits.

## Read first
- `docs/DESIGN.md`: §5.5, the sentence on uncaught exceptions and the test-only fault switch (T-EXIT-06), and §5.6 for the result line.
- `checks/npm-check.sh`: the gate.
- `src/cli.ts`: `run`, `fault` and the two `process.on` lines.
- `tests/cli/skeleton.test.ts`: the existing fault test and its helpers.

## You may change
- `src/cli.ts`
- `tests/cli/skeleton.test.ts`

Nothing else.

## Build
1. In `src/cli.ts`, add two values to the test-only switch `CLAIMS_LINT_TEST_FAULT`, beside the existing `1`. The names are proposed here and become fixed when §5.5 lists them:
   - `timer`: the CLI runs no command and throws `Error("test fault (timer)")` from a `setTimeout` callback, so only the `uncaughtException` listener can catch it.
   - `reject`: the CLI runs no command and leaves a promise rejected with `Error("test fault (reject)")` unhandled, so only the `unhandledRejection` listener can catch it.
2. Add one test for each to `tests/cli/skeleton.test.ts`. Each asserts exit code 3, an empty stderr, and that stdout is exactly one line: `ERROR claims-lint: internal error: test fault (timer)` or `ERROR claims-lint: internal error: test fault (reject)`.
3. The existing value `1` in `src/cli.ts` and its test stay as they are.
4. Commit on branch `task/009-async-fault`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Known gaps
- This order is a draft until it is released: the file layout of `src/cli.ts` and the line numbers the review cites (`src/cli.ts:63-64`) will have moved by then. Whoever lifts the hold rereads it against the code first.
- The gate script lives in the main checkout, never your worktree, but it judges the current directory: run it from your worktree's root, as the Done-when command shows.
- Use Node 24.22.3. If your shell refuses `source ~/.nvm/nvm.sh`, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` in each command instead.

## Done when
- [ ] `npm ci` exits 0 and `npm run check` exits 0.
- [ ] In a throwaway copy of your worktree, deleting the `process.on("uncaughtException", fault);` line makes the `timer` test fail, and deleting the `process.on("unhandledRejection", fault);` line makes the `reject` test fail. Report both.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- Making any command asynchronous.
- Changing what the handler prints or its exit code.

## Result
Merged 2026-12-26 as `9840020`, fast-forward on `5ae8ff1`. The orchestrator did this order itself; no worker ran. The gate passes in a clean copy of that commit: `PASS npm-check: type check clean, 1176 tests passed in 42 files; ownership not checked (HARNESS_OWNED unset)`. Only the two files above changed.

- This order assumed that only `unhandledRejection` can catch a rejected promise. That is wrong: without that listener Node passes the rejection to `uncaughtException`, so deleting the line changed nothing and the `reject` test still passed.
- The line matters when Node runs with `--unhandled-rejections=none`. Without it a crash then prints nothing and exits 0. A third test covers that setting, and with it, deleting either line fails a test.

## Review
None.
