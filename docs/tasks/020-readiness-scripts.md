# 020-readiness-scripts (milestone M4)
**Status:** merged · **Branch:** `task/020-readiness-scripts`

```harness-spec
{
 "spec_version": 1,
 "id": "020-readiness-scripts",
 "family": "code",
 "task_type": "cli",
 "status": "merged",
 "assignee": null,
 "branch": "task/020-readiness-scripts",
 "owns": [
  ".github/workflows/ci.yml",
  "scripts/check-deps.js",
  "scripts/check-provenance.js",
  "scripts/public-readiness.sh",
  "scripts/term-overlap.js",
  "tests/readiness/",
  "tests/unit/ci/workflow.test.ts"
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
  "README.md",
  "checks/npm-check.sh",
  "scripts/expect-all.sh",
  "scripts/expect.sh",
  ".github/workflows/ci.yml",
  "tests/cli/expect.test.ts"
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
One command says whether this repository is fit to be public, and CI runs the part of it that needs no private input. A check that could not run is an error, never a pass.

## Read first
- `docs/DESIGN.md`: §0.1, §6.2, §8.1 (the row Zero model calls), §9.1 (runtime dependencies), §9.3, §9.4 and §9.6. They are the specification.
- `README.md`: the text P1 and P12 check.
- `checks/npm-check.sh`: the gate.
- `scripts/expect-all.sh` and `scripts/expect.sh`: the style of a script here: result line last, exit codes 0, 1 and 3, no dependence on the caller's shell settings.
- `.github/workflows/ci.yml`: the steps that exist.
- `tests/cli/expect.test.ts`: how a script is tested.

## You may change
- `scripts/check-deps.js`, `scripts/term-overlap.js`, `scripts/check-provenance.js` and `scripts/public-readiness.sh` (all new)
- `.github/workflows/ci.yml`
- `tests/readiness/` (new)
- `tests/unit/ci/workflow.test.ts`, which pins the steps of the CI job

Nothing else. No new dependency: the scripts use Node's own modules, the YAML package that is already a dependency, and the built command.

## Build
1. `scripts/check-deps.js` (T-NET-01, P11): the runtime dependencies in `package.json`, and in the root entry of `package-lock.json`, are exactly the four of §9.1; no file under `src/` imports a network module or calls `fetch`. Cover `import`, `export ... from`, dynamic `import()` and `require`, with and without `node:`, for `http`, `https`, `http2`, `net`, `tls`, `dns`, `dgram`, their subpaths, and `WebSocket`.
2. `scripts/term-overlap.js FIRST SECOND` (P5): §9.3 item 3. Read the terms from the parsed YAML of both files. A file that does not parse, or holds no terms, is an ERROR.
3. `scripts/check-provenance.js LOG...` (P12): §9.6. `LOG` is a log file or a folder of `.jsonl` files. A line that is not JSON is an ERROR that names the file and line and prints none of its text.
4. `scripts/public-readiness.sh --ci|--local`: §9.6. It must run in the `bash` 3.2 of macOS and in the `bash` of `ubuntu-24.04`, and from any directory.
   - P4 and P6 search the tracked files and every commit reachable from any ref, commit messages included.
   - P1 finds the tests by their IDs in the test files, and the `known_limits` in the parsed example rules.
5. `.github/workflows/ci.yml`: add the steps of §9.4 whose commands exist now: `selftest` for both examples without `--mutate`, `scripts/expect-all.sh` for `tests/meta`, `tests/no-silent-zero`, `tests/adversarial` and `tests/golden`, `node scripts/check-deps.js`, gitleaks, and `scripts/public-readiness.sh --ci`. Not `drift`, not `--mutate`. The two `scripts/expect.sh` steps of §9.4 stay as written there.
   - gitleaks 8.30.1: download `https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz`, compare its SHA-256 with `551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb`, and stop when it differs. Put it on `PATH` for the later steps. Do not add an action for it.
6. Commit on branch `task/020-readiness-scripts`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Tests
In `tests/readiness/`, each test in a throwaway repository or folder that it makes itself, never by changing this one.
- For each item of `--ci` and `--local`: one case that passes and one that fails, with the exact last line and exit code.
- For each private input: unset, missing, empty, and holding a blank line. Each is exit 3.
- P4 and P6: a term that is only in an old commit, only in a commit message, only on another branch, and only in an untracked file (which is not reported). The term itself is in none of the output.
- P3 with no `gitleaks` on `PATH`: exit 3. A shallow clone: exit 3.
- P12: a missing row, an extra row, a wrong token figure, a wrong number of attempts, a wrong total, and a log line that is not JSON.
- `check-deps.js`: a fifth dependency, one missing, one only in the lock file, and each kind of import of step 1.
- `term-overlap.js`: the same term in another case, with a non-breaking hyphen, as a `near` term, as an `allow` term, as `when` or `with`; and the same noun, which is no overlap.

## Known gaps
- If two sentences of DESIGN.md disagree, stop at that point and report it. Do not choose for the maintainer.
- Where DESIGN.md is silent, choose the reading that reports more, carry on, and list the choice in your report.
- Private inputs exist on the maintainer's machine only. Make your own with invented words for the tests, and do not look for the real ones.
- Your sandbox has no network, so the CI file cannot be run. Check it by reading, and say in your report which steps you ran by hand.
- `npm ci --offline --no-audit` installs from the local package cache. If the install reports a missing package, stop and say so; do not try another way to fetch it.
- `npx --no-install claims-lint` hangs in your sandbox. Run `node dist/cli.js` instead.
- The gate script lives in the main checkout, never your worktree, but it judges the current directory: run it from your worktree's root, as the Done-when command shows.
- Use Node 24.22.3. If your shell refuses `source ~/.nvm/nvm.sh`, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` in each command instead.

## Done when
- [ ] `npm ci --offline --no-audit` exits 0 and `npm run check` exits 0.
- [ ] `node scripts/check-deps.js` exits 0.
- [ ] `scripts/public-readiness.sh --ci` prints `PASS public-readiness: 8 items` last and exits 0.
- [ ] `node scripts/term-overlap.js examples/jane-doe/rules.yaml examples/wrenfield-aq/rules.yaml` exits 0, and with the same file twice exits 1.
- [ ] `env -u DENYLIST scripts/public-readiness.sh --local` exits 3 and names `DENYLIST`.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- The README's text, `scripts/triage-complete.js`, `drift` and `--mutate`.
- Pushing, and the visibility of the repository.

## Result
Merged 2026-12-26 as `7cf3166` (worker) and `cb11e3a` (orchestrator), fast-forward on `e863720`. Attempt 1 passed the gate with 1,310 tests; the merged commit passes it with 1,319: `PASS npm-check: type check clean, 1319 tests passed in 53 files; only owned paths changed`. Worker: Sonnet 5.5 at medium effort, 274,873 tokens, 61 tool calls, about 41 minutes. Merged = first gate-passed commit: no.

- The gate first failed on ownership. The order was wrong, not the work: `tests/unit/ci/workflow.test.ts` pins the CI steps, so it has to change with them. It is now on the list.
- `scripts/public-readiness.sh --ci` passes its 8 items on this repository.
- `--local` passes 12 of its 13 items with the maintainer's private inputs and rules not yet approved. P16 is an ERROR: `docs/DESIGN.md` explains markers, and `--scope whole` refuses the ones in its code blocks. Order 021 fixes that.
- `npm audit`, run before the merge: 0 vulnerabilities.

## Review
No outside review yet. The orchestrator read the scripts in full, compared the whole-word search with a reference on 3,750 random lines (nothing missed), and compared the pinned gitleaks download with its checksum.

Three things were changed after the gate had passed:

- **A miss.** git writes a file name that is not plain ASCII as escape codes, so a private word with an accent, in the name of a file that is only in history, was not found.
- **CI on pull requests.** GitHub makes the merge commit it checks out there, with its own identity, so P7 could never pass. The readiness step now runs on pushes only.
- **Tests.** Merges, binary files, staged files, `docs/DESIGN.md` in P16 and six of the seven limits in P1 were handled but not tested.

74 deliberate breakages of the scripts and the CI file, 36 by the worker and 38 by the orchestrator: the tests catch 73, nine of them only after tests were added. One changes no result, because gitleaks reads every branch by default.
