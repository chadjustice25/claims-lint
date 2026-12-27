# 019-samples-adversarial (milestone M1)
**Status:** merged · **Branch:** `task/019-samples-adversarial`

```harness-spec
{
 "spec_version": 1,
 "id": "019-samples-adversarial",
 "family": "code",
 "task_type": "tests",
 "status": "merged",
 "assignee": null,
 "branch": "task/019-samples-adversarial",
 "owns": [
  "docs/DESIGN.md",
  "examples/NAMES.md",
  "examples/jane-doe/samples/",
  "examples/wrenfield-aq/samples/",
  "tests/adversarial/",
  "tests/cli/check.test.ts",
  "tests/cli/golden.test.ts",
  "tests/golden/"
 ],
 "forbids": [
  "checks/",
  "schema/",
  "scripts/",
  "src/"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "scripts/expect-all.sh"
 ],
 "gate": {
  "argv": [
   "checks/npm-check.sh"
  ],
  "timeout_s": 600
 },
 "review_tier": "P3",
 "parallel_safe": true,
 "budget": {
  "max_attempts": 2,
  "max_tokens": null,
  "max_budget_usd": null
 },
 "checkpoint_every_n_tool_calls": 25
}
```

## Goal
The two examples have texts a reader can run `check` on, and every attack of DESIGN.md §8.2 is a file with its whole expected output.

## Read first
- `docs/DESIGN.md`: §5.2, §8.2, §8.3 and §9.3. They are the specification.
- `scripts/expect-all.sh`: how a case is run.

## You may change
- `examples/NAMES.md`, `examples/jane-doe/samples/`, `examples/wrenfield-aq/samples/`
- `tests/golden/` and `tests/adversarial/` (new)
- `tests/cli/golden.test.ts` (new), and test names in `tests/cli/check.test.ts`
- `docs/DESIGN.md`: the output shown in §5.2, and what §8.2 says about the files

Nothing else. A case that shows a fault in the source is reported, and fixed in an order of its own.

## Build
1. The four samples of §8.3, with invented names from `examples/NAMES.md` only.
2. One or more files for each attack of §8.2 that a command line can express. T-ADV-09, 10 and 13 are tests in `tests/cli/check.test.ts`.
3. For each case, `.expected` (exit code and last line) written from the specification before the command is run, and `.out` (the whole output) saved after every finding in it has been read.
4. A test, `tests/cli/golden.test.ts`, that runs each case once and compares the whole output.
5. The orchestrator does this order itself: it writes the cases while 018 runs, and commits them after 018 is merged.

## Known gaps
- An `.out` file is a recording. It proves that the output did not change, not that it was right; the `.expected` file and the reading are what stand behind it.
- The version number is in the first line of most `.out` files, so a release changes them.

## Done when
- [ ] `scripts/expect-all.sh tests/golden tests/adversarial` prints `PASS expect-all: 23 cases in 2 directories`.
- [ ] `npm run check` exits 0.
- [ ] `grep -rhoE 'T-ADV-[0-9]{2}' tests | sort -u | wc -l` prints `17`.

## Out of scope
- CI steps for these cases, the README and the readiness scripts (020).

## Result
Merged 2026-12-26 as `5ae8ff1`, fast-forward on `fd7996c`. The orchestrator did this order itself; no worker ran. The gate passes in a clean copy of that commit: `PASS npm-check: type check clean, 1173 tests passed in 42 files; ownership not checked (HARNESS_OWNED unset)`. The files were compared with the list above by hand: nothing else changed.

- 23 cases: the four samples, and 19 files for 14 of the 17 attacks. The other three are tests in `tests/cli/check.test.ts`.
- One `.expected` line, written before the run, did not match: for a `regex` key the message names `regex`, not `terms`. An older test already fixed that wording, so the line was corrected and DESIGN.md now says it.
- The output shown in DESIGN.md §5.2 was an illustration. It is now the real one.

## Review
None. No fault was found in the source.
