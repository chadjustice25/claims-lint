# 021-first-run-fixes (milestone M1, fixes from the first run on real text)
**Status:** merged · **Branch:** `task/021-first-run-fixes`

```harness-spec
{
 "spec_version": 1,
 "id": "021-first-run-fixes",
 "family": "code",
 "task_type": "cli",
 "status": "merged",
 "assignee": null,
 "branch": "task/021-first-run-fixes",
 "owns": [
  "README.md",
  "docs/DESIGN.md",
  "scripts/check-deps.js",
  "scripts/check-provenance.js",
  "scripts/finish.js",
  "scripts/public-readiness.sh",
  "scripts/term-overlap.js",
  "src/commands/check-file.ts",
  "src/text/lines.ts",
  "src/text/scope.ts",
  "tests/readiness/",
  "tests/unit/"
 ],
 "forbids": [
  "checks/",
  "schema/",
  "scripts/expect-all.sh",
  "scripts/expect.sh",
  ".github/",
  "examples/",
  "package.json"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "src/commands/check-file.ts",
  "src/text/lines.ts",
  "src/text/scope.ts"
 ],
 "gate": {
  "argv": [
   "checks/npm-check.sh"
  ],
  "timeout_s": 600
 },
 "review_tier": "P2",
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
Two faults that the first run on real text showed are fixed; in both, more text is checked than before. So is a third, which the first run of the readiness scripts on GitHub showed.

## Read first
- `docs/DESIGN.md`: §2.1, §2.2 and §2.5. They are the specification, and this order changes them.
- `src/commands/check-file.ts`, `src/text/lines.ts` and `src/text/scope.ts`.

## You may change
- `src/text/lines.ts`, `src/text/scope.ts` and `src/commands/check-file.ts`
- `scripts/check-deps.js`, `scripts/check-provenance.js`, `scripts/term-overlap.js`, `scripts/public-readiness.sh` and `scripts/finish.js` (new)
- `tests/unit/` and `tests/readiness/`
- `docs/DESIGN.md` and `README.md`

Nothing else.

## Build
1. `src/text/lines.ts`: a rule with `skip: [top_block]` checked nothing in a text without headings, because the whole text counted as the top block. A letter passed unread, and only the line count in the header said so. When no heading ends the block, `skip` now leaves nothing out. `only: [top_block]` still checks the whole text.
2. `src/text/scope.ts` and `src/commands/check-file.ts`: `--scope whole` promises to ignore markers, but a mistake in a marker was still an ERROR. A document that explains markers, such as `docs/DESIGN.md`, could not be checked at all, and readiness check P16 could never pass. `--scope whole` now ignores broken markers too, and the header says so. `auto` and `markers` report them as before.
3. `scripts/`: the three Node scripts wrote many small pieces and then called `process.exit`, which drops what a slow reader has not taken yet. The end of the output was lost, the result line first of all. `scripts/finish.js` writes everything and waits, and the three scripts use it. In `scripts/public-readiness.sh`, a script that crashed was a FAIL without a reason, because Node exits 1 then; it is now an ERROR.
4. `README.md`: a rule whose source is a ledger row needs a placeholder for each hash until `drift` exists.

## Known gaps
- In `.txt` the signature under a letter counts as a heading, so it can still end a top block that is really the whole letter.
- The orchestrator does this order itself, while 020 runs, and rebases it on 020 before the merge.

## Done when
- [ ] `npm run check` exits 0.
- [ ] `node dist/cli.js check docs/DESIGN.md --rules examples/jane-doe/rules.yaml --scope whole | grep -c '^ERROR'` prints `0`, and without `--scope whole` it prints `1`.
- [ ] The gate passes: `PASS npm-check: ...`.

## Out of scope
- A heading rule for `.txt` that can tell a signature from a section heading. DESIGN.md §2.5 names the trap.

## Result
Merged 2026-12-26 as `97f9431` and `32b4207`, fast-forward on `e9ab412`. The orchestrator did it itself, so it has no worker attempt. The gate, run in a clean clone: `PASS npm-check: type check clean, 1334 tests passed in 53 files; only owned paths changed`.

- The first two faults came from checking a real résumé, real letters and this repository's own prose with a private rules file.
- The third came from GitHub: the CI run for order 020 failed in one test on Linux, where the end of a script's output was missing. A slow reader shows the same loss on a Mac. `claims-lint` itself does not have the fault.
- The gate refused the first version of the third fix, because a new test expected no output on stderr and its throwaway package made Node print a warning. The test was wrong.

## Review
No outside review yet. 17 deliberate breakages of the changed code: the tests catch all of them.
