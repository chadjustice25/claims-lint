# 010-selector-keys (milestone M0, fix from the review of 007 and 008)
**Status:** merged · **Branch:** `task/010-selector-keys`

```harness-spec
{
 "spec_version": 1,
 "id": "010-selector-keys",
 "family": "code",
 "task_type": "validator",
 "status": "merged",
 "assignee": {"person": "Chad", "agent": "claude-code", "model": "claude-sonnet-5-5"},
 "branch": "task/010-selector-keys",
 "owns": [
  "src/rules/validate.ts",
  "tests/unit/validate/selectors.test.ts"
 ],
 "forbids": [
  "checks/",
  "docs/",
  ".harness/",
  "package.json",
  "package-lock.json",
  "schema/",
  "src/cli.ts",
  "src/rules/load.ts",
  "src/rules/schema.ts"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "checks/npm-check.sh",
  "src/rules/validate.ts",
  "src/rules/schema.ts",
  "tests/unit/validate/fixes.test.ts"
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

**Runs after 008 and before 004.** Do not route it until work order 008 is merged. Work order 004 prints these errors.

## Goal
Make one sentence of DESIGN.md §1.7 true: "An unknown key anywhere inside a rule, at any depth, is `in <that rule's id>`." Today it is false in one place. A `lines` selector written as a mapping with `section` and a second key is reported as one V19, `unknown selector "section, x"`, and the unknown key gets no V02. An independent review found this (`docs/reviews/m0-007-008_verification.md`, finding A-F2), and the maintainer chose to fix the code, not the sentence.

## Read first
- `docs/DESIGN.md`: §1.7, the bullet "V02's label" in the list under the V-code table, and the V19 rows of the `<detail>` table under it. §2.5 defines the selectors.
- `checks/npm-check.sh`: the gate.
- `src/rules/validate.ts`: `selectorsAt` is the function you change; `checkKeys` is the key check every other mapping uses.
- `src/rules/schema.ts`: `ALLOWED_KEYS.lines_section_selector` already lists the one allowed key.
- `tests/unit/validate/fixes.test.ts`: the test style and helpers to copy.

## You may change
- `src/rules/validate.ts`
- `tests/unit/validate/selectors.test.ts` (new)

Nothing else.

## Build
1. In `selectorsAt` in `src/rules/validate.ts`, treat a selector mapping by whether it has a `section` key:
   - **With `section`:** check its keys with `checkKeys` and `ALLOWED_KEYS.lines_section_selector`, exactly as every other mapping is checked, so each other key is V02 `unknown key "<key>" in <rule id>` at that key's line. Then check `section` as today: a heading that is blank or not a string is V19 `section needs a non-empty heading`. A selector with an unknown key makes the rule invalid even when its heading is good.
   - **Without `section`:** unchanged. It is one V19, `unknown selector "<its keys joined by ", ">"`, or `unknown selector "{}"` for an empty mapping, and no V02.
   - A selector that is a string or any other value: unchanged.
2. Write `tests/unit/validate/selectors.test.ts`. Each case asserts the full list of `[code, line, message]`. Use a `BASE` file like the one in `fixes.test.ts` and add the `lines` filter after its `terms` line, so `lines:` is line 12, `only:` line 13 and the first selector line 14:
   | Selector lines, under `only:` | Expected errors |
   |---|---|
   | `- section: a` then, on the next line, `x: 1` | exactly `["V02", 15, 'unknown key "x" in JD-001']` |
   | `- { section: "", x: 1 }` | `["V02", 14, 'unknown key "x" in JD-001']`, then `["V19", 14, "JD-001: invalid lines filter: section needs a non-empty heading"]` |
   | `- { heading: "x" }` | exactly `["V19", 14, 'JD-001: invalid lines filter: unknown selector "heading"']` |
   | `- {}` | exactly `["V19", 14, 'JD-001: invalid lines filter: unknown selector "{}"']` |
   | `- { section: "References" }` | none: the file is valid |
3. Commit on branch `task/010-selector-keys`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Known gaps
- `checkKeys` reports a key named `regex` as V05, not V02 (DESIGN.md §0.2). That applies inside a selector too, and needs no test here.
- The JSON Schema already forbids extra keys in a section selector; `schema/` does not change.
- The gate script lives in the main checkout, never your worktree, but it judges the current directory: run it from your worktree's root, as the Done-when command shows.
- Use Node 24.22.3. If your shell refuses `source ~/.nvm/nvm.sh`, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` in each command instead.

## Done when
- [ ] `npm ci` exits 0 and `npm test -- tests/unit/validate` exits 0.
- [ ] The first two cases of the table fail on the code as it was, and the other three pass on it. Check it once, before you commit: `cp src/rules/validate.ts "$TMPDIR/validate.fixed.ts" && git show main:src/rules/validate.ts > src/rules/validate.ts`, run `npm test -- tests/unit/validate`, then `cp "$TMPDIR/validate.fixed.ts" src/rules/validate.ts`. Report which tests failed.
- [ ] `npm run check` exits 0.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- Any other V-code, message or line. If you find another disagreement with DESIGN.md §1.7, report it; do not fix it.
- The existing test files, `src/rules/schema.ts` and `schema/rules.v1.json`.

## Result
Merged 2026-11-18 as `2abff1c` (fast-forward). Attempt 1 passed the gate with the ownership check on: `PASS npm-check: type check clean, 102 tests passed in 5 files; only owned paths changed`. Worker: Sonnet 5.5 at medium effort, 83,280 tokens, 16 tool calls, about 1.2 minutes. Merged = first gate-passed commit: yes.

- `selectorsAt` now runs a selector mapping that has a `section` key through `checkKeys`, like every other mapping, before it checks the heading. A mapping without `section` is unchanged.
- The reviewer's A-F2 script, run unchanged on this build, prints one V02 at line 13, `unknown key "x" in JD-001`.
- Checked after the gate, in a throwaway copy: with the old `validate.ts` the first two of the five cases fail and the other three pass; removing the new key check fails two tests; treating every mapping as a section selector fails two others.
- The worker's `npm ci` exited 0 although its sandbox refused the package registry; the install came from the local cache. Noted for the harness, not a fault in this order.
- Not yet reviewed by anyone outside the vendor that wrote it.

## Review
*Filled in by the lead.*
