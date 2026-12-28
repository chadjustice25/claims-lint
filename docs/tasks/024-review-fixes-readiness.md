# 024-review-fixes-readiness (milestone M4)
**Status:** merged · **Branch:** `task/024-review-fixes-readiness`

```harness-spec
{
 "spec_version": 1,
 "id": "024-review-fixes-readiness",
 "family": "code",
 "task_type": "cli",
 "status": "merged",
 "assignee": null,
 "branch": "task/024-review-fixes-readiness",
 "owns": [
  "scripts/check-deps.js",
  "scripts/check-provenance.js",
  "scripts/finish.js",
  "scripts/public-readiness.sh",
  "scripts/term-overlap.js",
  ".github/workflows/ci.yml",
  "tests/readiness/",
  "tests/unit/ci/"
 ],
 "forbids": [
  "README.md",
  "checks/",
  "docs/",
  ".harness/",
  "package.json",
  "package-lock.json",
  "schema/",
  "examples/",
  "src/",
  "scripts/expect.sh",
  "scripts/expect-all.sh"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "docs/reviews/m1-014-021_gpt-6.3-astra_C.md",
  "README.md",
  "scripts/public-readiness.sh",
  "scripts/check-deps.js",
  "scripts/check-provenance.js",
  "scripts/term-overlap.js",
  "scripts/finish.js",
  ".github/workflows/ci.yml",
  "src/rules/load.ts",
  "tests/readiness/helpers.ts"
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
The readiness checks cannot pass over a private word, a secret or a missing requirement, and they never print what they protect. This order fixes findings C-F1 to C-F19 of the outside review.

## Read first
- `docs/DESIGN.md`: §9.1 and §9.3 to §9.6. They are the specification.
- `docs/reviews/m1-014-021_gpt-6.3-astra_C.md`: C-F1 to C-F19, each with the command that shows it.
- `README.md`: the text that P1 and P12 read.
- The code to fix: `scripts/public-readiness.sh`, `scripts/check-deps.js`, `scripts/check-provenance.js`, `scripts/term-overlap.js`, `scripts/finish.js` and `.github/workflows/ci.yml`.
- `src/rules/load.ts`: the tool's own loader, which `scripts/term-overlap.js` must use through `dist/`.
- `tests/readiness/helpers.ts`: how a test builds a repository.

## You may change
- `scripts/check-deps.js`, `scripts/check-provenance.js`, `scripts/finish.js`, `scripts/public-readiness.sh`, `scripts/term-overlap.js`
- `.github/workflows/ci.yml`
- `tests/readiness/`, `tests/unit/ci/`

## Build
**How to work through the list**
- The review file holds, for each finding, a command that shows it and a suggested fix. The rule in `docs/DESIGN.md` decides, not the suggestion. DESIGN.md was changed after the review: read it as it is now.
- Start each finding with a test that fails for the stated reason, then fix the cause, not the one example. Name the finding in the test title, for example `T-MD-02 (A-F1): ...`.
- Existing tests may pin the old behaviour. Change such an expectation only when DESIGN.md now says otherwise, and list each one in your report with its section.
- If two sentences of DESIGN.md disagree, stop and report. Where it is silent, take the reading that reports more, and list it.
- Install with `npm ci --offline --no-audit`. Run the tool as `node dist/cli.js` after `npm run build`, not with `npx`.
- Commit on the task branch with the author git is already set up with, change no git setting, and end the message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Add no `Claude-Session:` line.

1. **Nothing private is printed.** C-F1 (`scripts/term-overlap.js`: any failure to read or parse gives a fixed text without content, and no stack), C-F2 and C-F3 (`scripts/public-readiness.sh`: every file name that any item prints is first tested, as raw bytes from a NUL-separated list, against both private lists; if either cannot be read, no name is printed), C-F4 (`scripts/check-provenance.js`: a log is named by its number in sorted order, `log 2, line 14`). This holds for the output of tools the scripts call, git and gitleaks included.
2. **Nothing is missed, in `scripts/public-readiness.sh`.** C-F5 (secrets that only a merge brings in; fix the same gap in `.github/workflows/ci.yml`), C-F6 (the tracked files as on disk and as staged; an untracked or ignored file is not scanned), C-F7 (`P4` and `P6` search the staged contents too), C-F8 (a file that cannot be read is an ERROR), C-F9 (every file name in the history, tested on its own with nothing before or after it), C-F10 (a private list with a byte order mark is refused).
3. **Checks that read what counts.** C-F11 (`scripts/term-overlap.js` loads both files with the tool's loader), C-F12 (P13 parses the workflow as YAML and tests each `uses` value; a local action `./...` needs no pin), C-F13 (`scripts/check-deps.js`: aliases, addresses, git and file versions refused, and the lock entry resolves to the package of that name on the npm registry), C-F14 (P1 counts only fixtures of rules that `selftest` runs), C-F15 (P1 finds test IDs in test declarations, not in strings or comments), C-F16 (P1 reads the README as Markdown: a heading and bullets a reader sees), C-F17 (P2 wants the MIT text; the year and the holder may differ, and so may line breaks), C-F18 (P12 reads every row of the table; a row it cannot read is a FAIL that quotes only its number), C-F19 (two orders with one number are a FAIL).
4. **Order of work.** Items 1 and 2 first. A script may import from `node_modules/` only what `package.json` already has. The scripts may read `dist/`; if it is not built, that is an ERROR that says to run `npm run build`.

## Tests
- Each finding: a repository or an input built in a temporary directory that shows it, and the neighbouring case that must pass.
- For item 1, tests assert that the private word is in neither stdout nor stderr, with file names that hold a tab, a quote, a line break and an accented letter, and for every item that can print a name.
- For secrets, build the test value from parts at run time, so no scanner finds it in this repository.
- Tests that need gitleaks keep the way the present ones handle a machine without it.
- `tests/unit/ci/` pins the workflow's steps: change it with the workflow.

## Known gaps
- The paths of the private inputs are visible in the process list of the maintainer's own machine while a check runs. Accepted.
- Blobs that no ref reaches are not scanned: a push does not send them.
- gitleaks does not look into tag messages or binary files, and it honours a `gitleaks:allow` comment and a `.gitleaks.toml` or `.gitleaksignore` in the repository. This repository has none of these.

## Done when
- [ ] `scripts/public-readiness.sh --ci` prints one PASS per item on this repository and exits 0. If your sandbox blocks one of its tools, say which.
- [ ] Every finding listed under Build has at least one test that names it: `grep -rhoE '\((A-F|B-F|C-F|N-)[0-9]+\)' tests | sort -u` lists them all. Your report has one line for each: the test, and what the review's own command prints now.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- `scripts/expect.sh` and `scripts/expect-all.sh`.
- `README.md` and `docs/`: a finding that asks for a change there (C-F17's design text included) is already done or is the orchestrator's.
- C-F20 to C-F28: 025.

## Result
Merged 2026-12-27 as `e1ede61` (worker) and `c471c0e` (orchestrator). The gate passes on both with the ownership check on: `PASS npm-check: type check clean, 1466 tests passed in 56 files; only owned paths changed`. The worker's own three gate runs each failed on one slow test of order 020's time, `inherited errexit`, while two workers shared the machine; that test is now shorter. Worker: Sonnet 5.5 at medium effort, 321,308 tokens, 118 tool calls, about 89 minutes. Merged = first gate-passed commit: no.

- All 19 findings are fixed. `scripts/public-readiness.sh --local` passes its 13 items on this repository, and `--ci` its 8.
- `npm audit`, run before the merge: 0 vulnerabilities.

## Review
The orchestrator read the scripts in full and ran them on 16 unusual repositories (a stash, a submodule, links, odd file names and others). No script had to change. Three things the secret scan leaves out were added to the known gaps; none of them exists in this repository.

45 deliberate breakages: the worker's tests caught 32. The other eight that matter are caught after tests were added, and five change no result.
