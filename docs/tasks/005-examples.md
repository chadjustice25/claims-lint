# 005-examples (milestone M0)
**Status:** open · **Branch:** `task/005-examples`

```harness-spec
{
 "spec_version": 1,
 "id": "005-examples",
 "family": "code",
 "task_type": "fixtures",
 "status": "open",
 "assignee": null,
 "branch": "task/005-examples",
 "owns": [
  "examples/",
  "tests/cli/examples.test.ts"
 ],
 "forbids": [
  "checks/",
  "docs/",
  ".harness/",
  "package.json",
  "package-lock.json",
  "src/"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "checks/npm-check.sh"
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

**Held** since 2026-11-18 by the maintainer, until the maintainer releases it, on or before Saturday 21 November 2026. Do not route it before then.

## Goal
Add the two shipped examples, a person's résumé ledger (Jane Doe) and a consumer product's marketing ledger (Wrenfield Labs AQ-2), each as a ledger and a rules file, plus the list of invented names. They are the project's public demonstration that claims-lint is not tied to one field (DESIGN.md §0.3), and every later milestone tests against them. This closes milestone M0: both rules files pass `validate` with the exact result lines DESIGN.md gives.

## Read first
- `docs/DESIGN.md`: §1.8 (the Jane Doe ledger and rules file) and §1.9 (the Wrenfield ledger and rules file) are the content of this task, copied exactly. §9.3 says what `examples/NAMES.md` must say and why the names stay invented. §0.3 explains why there are two examples. M0 in §10 gives the commands this task makes true.
- `checks/npm-check.sh`: the gate.
- `tests/cli/validate.test.ts`: how CLI tests run `validate`.

## You may change
- `examples/` (new folder holding NAMES.md, jane-doe/LEDGER.md, jane-doe/rules.yaml, wrenfield-aq/LEDGER.md and wrenfield-aq/rules.yaml)
- `tests/cli/examples.test.ts` (new)

Nothing else.

## Build
1. Write `examples/jane-doe/LEDGER.md` and `examples/jane-doe/rules.yaml` exactly as the two code blocks of DESIGN.md §1.8 show them, character for character, including the `sha256:<...>` placeholders, the Cyrillic `о` in the L8 fixture (U+043E) and the comments. Do not "fix" anything you think is wrong; report it instead.
2. Write `examples/wrenfield-aq/LEDGER.md` and `examples/wrenfield-aq/rules.yaml` exactly as the code blocks of DESIGN.md §1.9 show them.
3. Write `examples/NAMES.md`: a short page saying that every proper noun in the repository's examples and tests is invented, then the list: Jane Doe (a person), Larkspur Analytics (an employer), Quillon Talent (a staffing vendor), Wrenfield Labs (a company), AQ-2 (a product). Say that any name added to an example or a test must be added here first (§9.3 item 1). No real person, company or product may appear in it.
4. Write `tests/cli/examples.test.ts`, spawning `node dist/cli.js`:
   - `validate --rules examples/jane-doe/rules.yaml` exits 0 with the last line `PASS claims-lint validate: 5 rules (5 approved, 0 candidate, 0 retired)`;
   - `validate --rules examples/wrenfield-aq/rules.yaml` exits 0 with the last line `PASS claims-lint validate: 5 rules (5 approved, 0 candidate, 0 retired)`;
   - the rules file in each example and the YAML block in DESIGN.md are identical: extract the fenced `yaml` block that follows the line naming `examples/<name>/rules.yaml` in `docs/DESIGN.md` and compare it with the file byte for byte (the file ends with one newline). Do the same for each `LEDGER.md` and its fenced `markdown` block. This keeps the examples and the design from drifting apart;
   - every rule id in each file starts with that example's prefix (`JD-` or `WL-`).
5. Commit on branch `task/005-examples`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Known gaps
- The `samples/` folders of §8.3 are milestone M1 and M2 work; do not create them.
- The hashes stay `sha256:<...>` until milestone M2 stamps them; `validate` checks only that one is present per hash column.
- If `validate` rejects either file, the design and the validator disagree. Do not edit the example to make it pass: report the exact error line, and leave the failing test in place.
- Your sandbox has no network. `npm ci --offline --no-audit` installs from the local package cache, and this order adds no dependency. If the install reports a missing package, stop and say so; do not try another way to fetch it. The dependency audit is run outside the worker's sandbox, before the merge.
- The gate script lives in the main checkout, never your worktree, but it judges the current directory: run it from your worktree's root, as the Done-when command shows.
- Use Node 24.22.3. If your shell refuses `source ~/.nvm/nvm.sh`, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` in each command instead.

## Done when
- [ ] `npm ci --offline --no-audit` exits 0 and `npm run check` exits 0.
- [ ] `npm run build && node dist/cli.js validate --rules examples/jane-doe/rules.yaml` exits 0 and prints `PASS claims-lint validate: 5 rules (5 approved, 0 candidate, 0 retired)`.
- [ ] `node dist/cli.js validate --rules examples/wrenfield-aq/rules.yaml` exits 0 and prints `PASS claims-lint validate: 5 rules (5 approved, 0 candidate, 0 retired)`.
- [ ] `scripts/expect-all.sh tests/invalid` still exits 0.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- Samples, goldens and anything that runs `check`, `selftest` or `drift`.
- Changing `src/` or `docs/DESIGN.md`. A disagreement between them is reported, not resolved here.
- Adding examples from other fields; two are the design.

## Result
*Filled in by the orchestrator from the worker's report: the worker may not edit `docs/tasks/`.*

## Review
*Filled in by the lead.*
