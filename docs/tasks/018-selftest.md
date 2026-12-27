# 018-selftest (milestone M1)
**Status:** merged · **Branch:** `task/018-selftest`

```harness-spec
{
 "spec_version": 1,
 "id": "018-selftest",
 "family": "code",
 "task_type": "cli",
 "status": "merged",
 "assignee": null,
 "branch": "task/018-selftest",
 "owns": [
  "src/cli.ts",
  "src/commands/",
  "src/engine/allow.ts",
  "src/report/",
  "src/rules/validate.ts",
  "tests/cli/",
  "tests/invalid/",
  "tests/meta/",
  "tests/no-silent-zero/",
  "tests/unit/"
 ],
 "forbids": [
  "checks/",
  "docs/",
  ".harness/",
  "package.json",
  "package-lock.json",
  "schema/",
  "scripts/",
  "examples/",
  "src/match/",
  "src/text/"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "checks/npm-check.sh",
  "src/commands/check-file.ts",
  "src/commands/check.ts",
  "src/engine/allow.ts",
  "src/rules/validate.ts",
  "tests/unit/engine/examples.test.ts"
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
`claims-lint selftest --rules RULES` runs every fixture of a rules file through the code that `check` uses, and says which ones do not give their stated result. `validate` rejects an exception that permits nothing in its own fixture (V18). Five rules files that are wrong on purpose prove that the selftest can fail.

## Read first
- `docs/DESIGN.md`: §1.6, §1.7 with V18, §3.2, §3.3, §5.1, §5.5, §5.6, §5.7, §6.1, §6.2, §6.4, §6.5 (`tests/meta` only), and the rows Selftest, Validation and No silent zero in §8.1. They are the specification.
- `checks/npm-check.sh`: the gate.
- `src/commands/check-file.ts`: `checkFile` takes a text in place of a file. It is the one path from a text to findings.
- `src/commands/check.ts`: the argument style, and `--only`.
- `src/engine/allow.ts`: `AllowSet` and `occurrences`, for V18.
- `src/rules/validate.ts`: where V18 goes, and how errors are ordered.
- `tests/unit/engine/examples.test.ts`: what each kind of fixture asserts.

## You may change
- `src/cli.ts`, `src/commands/` and `src/report/`
- `src/engine/allow.ts`, only to add what V18 needs
- `src/rules/validate.ts`, only for V18
- `tests/meta/` (new), `tests/invalid/` (V18), `tests/no-silent-zero/` (NSZ-18), `tests/cli/` and `tests/unit/`; do not weaken or delete an existing test

Nothing else. No new dependency.

## Build
1. **V18** (`src/rules/validate.ts`): §1.7. It must not import from `src/commands/`. `tests/invalid/V18.yaml` with its `.expected` file is its case. Every existing `.expected` file keeps its exact line.
2. **Running the fixtures** (`src/commands/selftest-rule.ts`): one rule in, one result per fixture out, as data. Each fixture goes through `checkFile` with only that rule, scope `whole`, the defaults of the file and the fixture's `format`.
3. **The command** (`src/commands/selftest.ts`, `src/cli.ts`): `--rules` and `--only`, with the argument rules of §5.1; share the code of `check` for both. `--mutate` stays an unknown flag.
   - The lines, the counts, the result line and the exit code come from one list of results, so they cannot disagree.
   - ERROR over FAIL over PASS, and every line is printed in each case.
4. **Meta-tests** (`tests/meta/`): the five files of §6.5, each with one defect and nothing else wrong, and its `.expected` file.
5. Commit on branch `task/018-selftest`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Tests
Name each test with its ID from §8.1. Tests in `tests/cli/` spawn the built command and assert the exit code and the full stdout, not a part of it. A test that does not need the process calls the function directly: the suite is already slow.
- T-SELF-01 to T-SELF-06, T-VAL for V18, T-NSZ-10 for `selftest`, and T-NSZ-18.
- Both example files: every fixture passes, and the number of fixtures printed is the number in the file, counted from the YAML by the test.
- Each failure line of §6.1 and §6.2, with the first one that applies when a fixture is wrong in two ways, and for a `count` of 2 with the second finding wrong.
- A fixture that cannot be judged, beside one that fails and one that passes: exit 3, and all three lines are printed.
- V18: an entry whose match covers an anchor, a `near` term, a noun; one that overlaps a term only in part; one that fits the text but no term; a rule with another error, which gives no V18.
- An exception whose own fixture is permitted by an earlier entry fails the selftest: it counts nothing.

## Known gaps
- If two sentences of DESIGN.md disagree, stop at that point and report it. Do not choose for the maintainer.
- Where DESIGN.md is silent, choose the reading that reports more, carry on, and list the choice in your report.
- Your sandbox has no network. `npm ci --offline --no-audit` installs from the local package cache. If the install reports a missing package, stop and say so; do not try another way to fetch it.
- `npx --no-install claims-lint` hangs in your sandbox. Run `node dist/cli.js` instead.
- The gate script lives in the main checkout, never your worktree, but it judges the current directory: run it from your worktree's root, as the Done-when command shows.
- Use Node 24.22.3. If your shell refuses `source ~/.nvm/nvm.sh`, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` in each command instead.

## Done when
- [ ] `npm ci --offline --no-audit` exits 0 and `npm run check` exits 0.
- [ ] `scripts/expect-all.sh tests/invalid tests/no-silent-zero tests/meta` prints `PASS expect-all: ...` and exits 0.
- [ ] `for f in jane-doe wrenfield-aq; do node dist/cli.js selftest --rules examples/$f/rules.yaml | tail -1; done` prints two lines that start with `PASS claims-lint selftest: ` and end with `0 failures`.
- [ ] `grep -rhoE 'T-SELF-0[1-6]' tests/cli tests/unit | sort -u | wc -l` prints `6`.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- `--mutate`, `tests/mutation-meta/` and the stamped hashes (M2); `explain` and `drift`.
- Samples, goldens and `tests/adversarial/` (019).

## Result
Merged 2026-12-26 as `073a3e1` (worker) and `589c0d0` (orchestrator), fast-forward on `d039798`. Attempt 1 passed the gate with the ownership check on, with 1,140 tests; the merged commit passes it with 1,145: `PASS npm-check: type check clean, 1145 tests passed in 41 files; only owned paths changed`. Worker: Sonnet 5.5 at medium effort, 254,772 tokens, 63 tool calls, about 20 minutes. Merged = first gate-passed commit: no.

- `selftest` passes on both examples: 39 fixtures for Jane Doe and 29 for Wrenfield Labs.
- V18 made some rules files in older tests invalid. Three of them were given an exception that permits something; the errors they expect are unchanged.
- Settled by the worker and now in DESIGN.md: `selftest` prints no first line when nothing was run, and NSZ-18 comes before `--only`.
- `npm audit`, run before the merge: 0 vulnerabilities.

## Review
No outside review yet. The orchestrator read the source in full and ran the built command on rules files that hold several errors at once, fixtures that cannot be judged, and repeated and reordered `--only` IDs. No wrong result was found.

The orchestrator changed the wording `1 rules` and `1 failures`, put the result line of an ERROR in one place, and fixed a test helper that passed any result line it could not read.

55 deliberate breakages of the source, 32 by the worker and 23 by the orchestrator: the tests catch 52, five of them only after tests were added. Three change no result.
