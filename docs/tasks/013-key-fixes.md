# 013-key-fixes (milestone M0, fixes from the review of 012)
**Status:** merged · **Branch:** `task/013-key-fixes`

```harness-spec
{
 "spec_version": 1,
 "id": "013-key-fixes",
 "family": "code",
 "task_type": "validator",
 "status": "merged",
 "assignee": null,
 "branch": "task/013-key-fixes",
 "owns": [
  "src/rules/load.ts",
  "src/rules/validate.ts",
  "tests/unit/load/load.test.ts",
  "tests/unit/validate/",
  "tests/cli/validate.test.ts",
  "schema/rules.v1.json"
 ],
 "forbids": [
  "checks/",
  "docs/",
  ".harness/",
  "package.json",
  "package-lock.json",
  "scripts/",
  "examples/",
  "src/cli.ts",
  "src/commands/",
  "src/rules/schema.ts",
  "tests/invalid/"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "checks/npm-check.sh",
  "docs/reviews/m0-012_verification.md",
  "docs/reviews/m0-012_gpt-6.2-astra_A.md",
  "docs/reviews/m0-012_gpt-6.2-astra_B.md",
  "docs/reviews/m0-013_verification.md",
  "docs/reviews/m0-013_gemini-4-carbon-high_A.md",
  "src/rules/load.ts",
  "src/rules/validate.ts",
  "tests/unit/load/load.test.ts",
  "tests/unit/validate/fixes.test.ts",
  "tests/cli/validate.test.ts"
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
  "max_attempts": 3,
  "max_tokens": null,
  "max_budget_usd": null
 },
 "checkpoint_every_n_tool_calls": 25
}
```

## Goal
Close the seven defects that the review of 012 found in the rules-file loader and validator (`docs/reviews/m0-012_verification.md`). Five come from one cause: the loader converts the YAML document to a plain object first and works out key names afterwards, so a key that is not a string gets the wrong name, the wrong line, or the same name as a different key, and one case still writes a warning to stderr. DESIGN.md §1.1 now says how such a key is handled: it is decided from the YAML pair itself. The other two are in the hash columns: a name listed twice in `hash_columns`, and a column called `__proto__`.

## Read first
- `docs/DESIGN.md`: §1.1 (parsing; the bullet that starts "Every key is a string" is new), §1.7 (the V02, V03, V10 and V16 rows; the bullets "V02's label", "`regex` under `source.hashes`" and the new "`ledger.hash_columns`"; and the paragraph under the V-code table: "A part that is itself invalid is not checked further"), §5.1 ("All output goes to stdout"). They are the specification.
- `checks/npm-check.sh`: the gate.
- `docs/reviews/m0-012_verification.md`: the seven findings, their verdicts and the maintainer's decisions.
- `docs/reviews/m0-012_gpt-6.2-astra_A.md` (A-F1 to A-F5) and `docs/reviews/m0-012_gpt-6.2-astra_B.md` (B-F1, B-F2): each finding with the script that shows it and its output today.
- For the fix round: `docs/reviews/m0-013_verification.md` and `docs/reviews/m0-013_gemini-4-carbon-high_A.md` (A-F1 to A-F4 and A-F7, each with its script).
- `src/rules/load.ts`: `loadRulesFile`, `keyAt`, and `walk` / `walkInto`, which record each node's and key's line.
- `src/rules/validate.ts`: `checkKeys`, the `hashes` loop in `sourceAt`, and the `ledger` block with the hash-column block after it.
- `tests/unit/load/load.test.ts`, `tests/unit/validate/fixes.test.ts` and `tests/cli/validate.test.ts`: the tests you add to, and their helpers.

## You may change
- `src/rules/load.ts`
- `src/rules/validate.ts`
- `tests/unit/load/load.test.ts`
- `tests/unit/validate/` (add tests; do not weaken or delete an existing one)
- `tests/cli/validate.test.ts` (add tests only)
- `schema/rules.v1.json` (fix round only, step 4)

Nothing else.

## Build
1. **A key that is not a string** (findings A-F1, A-F2, A-F3 and A-F4; `src/rules/load.ts`, `src/rules/validate.ts`). A key is a string when its node is a scalar whose value, as the core schema reads it, is a string: any quoted key, and a plain key such as `foo` or `"1.0"`. Every other key is not a string: a list or mapping key, and a plain key read as null, a boolean or a number (`null`, `~`, `TRUE`, `true`, `0x10`, `1.0`).
   - The loader decides this from each pair in the parsed document, before any conversion. A pair whose key is not a string is left out of the converted value, and nothing under it is walked. The loader returns each such key in a new field of the successful result, for example `nonStringKeys: { parent: string; name: string; line: number }[]`, where `parent` is the path of the mapping that holds it, in the same form as the keys of `nodes`.
   - `name` is the key as the file writes it. For a scalar, its source text: `TRUE`, `0x10`, `~`. For a list or mapping, the key node itself stringified by the `yaml` package in flow style (`stringify(node, { collectionStyle: "flow", lineWidth: 0 })`, without converting it to a plain value first), with the trailing newline removed and each line break, together with the spaces after it, replaced by one space. So `? [a, b]` and a block list `? - a` / `  - b` both give `[ a, b ]`, `? [TRUE, 0x10]` gives `[ TRUE, 0x10 ]`, and `? {? [a]: b}` gives `{ ? [ a ] : b }`.
   - `line` is the line where the key's own node starts. Inside an alias it is the alias's line, as for every other key (§1.1).
   - The validator reports each one as V02, `unknown key "<name>" in <label>`, wherever it reports the unknown keys of that mapping today: in `checkKeys` for the mapping whose path is `parent`, and in the `hashes` loop of `sourceAt` (only when there are hash columns, as today). Such a key never matches an allowed key or a hash column. Two equal list or mapping keys give two V02s.
   - Convert in a way that leaves nothing to warn about: do not call `toJS` on a key, and do not convert any part of the document twice. You may keep the `process.emitWarning` guard around the one conversion. A key named `__proto__` must stay an own property of its mapping in the converted value, as it is today.

   Tests, each asserting code, line and message of every error:
   - in `fixes.test.ts`: a valid rules file with `? [0x10]`, `? {2: a, 1: b}`, `? [TRUE]`, `? [~]`, `? [1.00]` and `? [&x a, *x]`, each followed by `: x`, then `null: x`, appended at the top level: exactly seven V02s, each at its own key's line, naming `[ 0x10 ]`, `{ 2: a, 1: b }`, `[ TRUE ]`, `[ ~ ]`, `[ 1.00 ]`, `[ &x a, *x ]` and `null`, each `in top level`;
   - inside one rule, the keys `TRUE: x`, `0x10: x`, `1.0: x` and `~: x` on four lines: exactly four V02s at those lines, naming `TRUE`, `0x10`, `1.0` and `~`, each `in <that rule's id>`;
   - with `hash_columns: ["1.0"]`, a rule whose `hashes` is `{"1.0": "sha256:<...>"}` gets no error, and one whose `hashes` is `{1.0: "sha256:<...>"}` gets exactly V02 `unknown key "1.0" in <id>` and V10 `<id>: ledger source lacks a hash for "1.0"`;
   - with `hash_columns: ["[ a ]"]`, a rule whose `hashes` holds `? [a]` twice gets exactly two V02s `unknown key "[ a ]" in <id>` and one V10 for `"[ a ]"`;
   - `"[ a ]": x` and then `? [a]` / `: y` at the top level: exactly two V02s, `unknown key "[ a ]" in top level`, one at each key's line;
   - `? {? [a]: b}` / `: x` at the top level: exactly one V02 at its line, `unknown key "{ ? [ a ] : b }" in top level`;
   - the 012 case that stayed open: `? [1, "x y"]` / `: x` at the top level is V02 at its own line, `unknown key "[ 1, "x y" ]" in top level`;
   - in `load.test.ts`: the converted value of a file holding `a: 1`, `? [b]` / `: 2` and `__proto__: 3` has exactly the own keys `a` and `__proto__`;
   - in `tests/cli/validate.test.ts`: `validate` on the `? {? [a]: b}` file exits 3 and its stderr is empty.
2. **A duplicate inside a key** (finding A-F5; `src/rules/load.ts`). `keyAt` does not look inside keys, so a duplicate in `? {a: x, "a": y}` is named by the parser's one-character span, an opening quote. Make it search list and mapping keys as well as values. Test in `load.test.ts`: a file holding `? {a: x, "a": y}` / `: z` gives exactly one error, V16 at that line, `duplicate key "a"`.
3. **A name listed twice in `hash_columns`** (finding B-F2; `src/rules/validate.ts`). A repeated name makes the list invalid, as DESIGN.md §1.7 now says: V03 `top level: invalid hash_columns "<value>"` at the list's line, and then no hash columns at all. The `ledger` block and the hash-column block after it must use one test of validity, so that they cannot disagree. Tests in `fixes.test.ts`:
   - `ledger: {hash_columns: [x, x]}` on line 2 and one candidate rule with no `hashes`: exactly one error, V03 at line 2, `top level: invalid hash_columns "["x","x"]"`, and no V10;
   - `hash_columns: [Status, status]` is valid: a rule that gives both hashes gets no error.
4. **A column called `__proto__`** (finding B-F1; `src/rules/validate.ts`). In `sourceAt`, the returned `hashes` object is built by assignment into `{}`, so a column named `__proto__` sets the prototype instead of a property, and the hash is lost. Build it so that every column is an own property. Test in `fixes.test.ts`: with `hash_columns: [__proto__]` and `hashes: {__proto__: "sha256:<...>"}`, the result is valid, and the rule's `source.hashes` has the own property `__proto__` with that exact value.
5. Commit on branch `task/013-key-fixes`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Known gaps
- The decision of 2026-11-19 stands: no tests are checked by trying wrong changes on the code. Each test asserts the full result, as the steps say.
- The 16 cases in `tests/invalid/` do not change; V02 and V16 already have theirs. Existing tests keep passing: 012's collection-key messages such as `unknown key "[ a, b ]" in top level` print the same under step 1.
- The reviewer's scripts cut the Jane Doe rules out of DESIGN.md by line number (`sed -n '223,400p' docs/DESIGN.md`), and this order's DESIGN.md sentences moved those lines. `examples/jane-doe/rules.yaml` holds exactly the same 178 lines (005's test checks it), so use `cat examples/jane-doe/rules.yaml` in its place. If `mktemp -d` fails in your sandbox, use `mktemp -d "$TMPDIR/r.XXXXXX"`. Change nothing else in a script.
- Your sandbox has no network. `npm ci --offline --no-audit` installs from the local package cache, and this order adds no dependency. If the install reports a missing package, stop and say so; do not try another way to fetch it. The dependency audit is run outside the worker's sandbox, before the merge.
- The gate script lives in the main checkout, never your worktree, but it judges the current directory: run it from your worktree's root, as the Done-when command shows.
- Use Node 24.22.3. If your shell refuses `source ~/.nvm/nvm.sh`, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` in each command instead.

## Fix round (attempt 3)
An independent review of this branch at `000a4e7` (`docs/reviews/m0-013_verification.md`) found two regressions, A-F2 and A-F3, and older defects with the same cause. The maintainer decided on 2026-12-26 to close them here, before the merge. DESIGN.md §1.1 and §1.7 are updated with that decision and are the specification. For this round the order also owns `schema/rules.v1.json`.

1. **Tags** (A-F1, A-F4, half of A-F3; `src/rules/load.ts`). Pass `resolveKnownTags: false` to `parseDocument`, so every tag outside the core schema is the parser's own `Unresolved tag` error, V20 at its line. Tests in `load.test.ts`: one table with one case for each of `x: !!binary aGk=`, `!!merge <<: { a: 1 }`, `x: !!omap [a: 1]`, `x: !!pairs [a: 1]`, `x: !!set {a, b}` and `x: !!timestamp 2026-01-01`, each exactly one V20 at its own line, `invalid YAML: Unresolved tag: tag:yaml.org,2002:<name>`; and one file using all seven core tags as values, which loads.
2. **An alias used as a key** (A-F2; `src/rules/load.ts`). It is never a string key, whatever it names, a string included. It goes into `nonStringKeys` as `*<name>` at its own line, it is absent from the converted value, and nothing under it is walked. Today `toJS` has already replaced such a key with the value it names, so the converted value cannot tell `*s : x` (where `&s foo`) from `foo: x`. Decide from the document's pairs instead. Two things must keep working: an alias with no anchor and a file with too many alias expansions are still V20, as `toJS` reports them today; and an alias to a collection it is inside still loads as it does today.
   Tests in `fixes.test.ts`, each appended to a valid file at the top level, asserting code, line and message of every error:
   - `x-n: &n 5` / `*n : x`: V02 `unknown key "x-n" in top level` and V02 `unknown key "*n" in top level`, one at each line;
   - `x-t: &t [a]` / `? *t` / `: x`: the same two, for `x-t` and `*t`;
   - `x-s: &s foo` / `*s : x`: the same two, for `x-s` and `*s`, and nothing about `foo`.
   And in `load.test.ts`: for `foo: 1` / `x: &s foo` / `*s : 2`, the converted value is exactly `{ foo: 1, x: "foo" }`.
3. **Printing a list or mapping key** (the rest of A-F3, and A-F7; `src/rules/load.ts`). An alias inside such a key prints as `*name` wherever its anchor stands, and no comment on or inside the key is printed. Do not change the parsed document: work on a copy if you need to remove anything. Text inside a quoted string is kept exactly, `#` and double spaces included. Tests in `fixes.test.ts`, each at the top level with the full error list:
   - `x-n: &x a` / `? [*x]` / `: y`: V02 for `x-n`, and V02 `unknown key "[ *x ]" in top level` at its line;
   - `? [a, b] # c` / `: x`; then `? # d` / `  [a, b]` / `: x`; then `? [a, # e` / `  b]` / `: x`: each exactly one V02, `unknown key "[ a, b ]" in top level`, at the line where the list starts;
   - `? ["a  # b", c]` / `: x`: exactly one V02, `unknown key "[ "a  # b", c ]" in top level`.
4. **The JSON schema** (reply B, question 5; `schema/rules.v1.json`). `hash_columns` gets `"uniqueItems": true`, and its items get `"pattern": "\\S"` beside `minLength`. Test in `validate.test.ts`: the `hash_columns` object equals the full expected object.

Known, and not to be fixed: the message texts of B-F1, B-F2 and B-F3 (DESIGN.md §1.7 now describes them), A-F5 (§1.1 describes it) and A-F6 for a duplicate empty key.

Done when, for this round:
- [ ] The tests of steps 1 to 4 fail on this branch as it was before your commit. Check it once, as in Done when below but with `000a4e7` in place of `main` and `schema/rules.v1.json` as a third file, and report which tests failed.
- [ ] Every item under "Done when" below still holds, the seven reviewer cases of 012 included.
- [ ] `npm run build`, then `node dist/cli.js validate --rules` on both files under `examples/` prints `PASS claims-lint validate: 5 rules (5 approved, 0 candidate, 0 retired)`.
- [ ] One new commit on `task/013-key-fixes`, with the trailer step 5 asks for and no session link.

## Done when
- [ ] `npm ci --offline --no-audit` exits 0 and `npm run check` exits 0.
- [ ] The tests of steps 1 to 4 fail on the code as it was. Check it once, before you commit: copy your two source files to `$TMPDIR`, put back `main`'s with `git show main:src/rules/load.ts > src/rules/load.ts` and the same for `validate.ts`, run `npm test`, then copy yours back. Report which tests failed.
- [ ] After `npm run build`, the reviewer's scripts, run from your worktree's root with only the changes Known gaps allows, give these results, each with an empty stderr file:
  - A-F1: exit 3; at each of lines 49, 76, 123 and 166, exactly two V02 `unknown key "[ a ]" in <rule id>` and one V10 `<rule id>: ledger source lacks a hash for "[ a ]"`, and no other error;
  - A-F2, first script: exit 3; at each of the same four lines, one V02 and one V10 as above, and no other error. Second script: exit 3, V02 `unknown key "[ a ]" in top level` at line 179 and again at line 180;
  - A-F3: exit 3; V02 at lines 179, 181, 183, 185, 187, 189 and 191, naming `[ 0x10 ]`, `{ 2: a, 1: b }`, `[ TRUE ]`, `[ ~ ]`, `[ 1.00 ]`, `[ &x a, *x ]` and `null`;
  - A-F4: exit 3, one error, `rules:179: unknown key "{ ? [ a ] : b }" in top level`, and the `err` file is empty;
  - A-F5: exit 3, one error, `rules:179: duplicate key "a"`;
  - B-F1: prints `{"ok":true,"columns":["__proto__"],"hashes":{"__proto__":"sha256:<...>"}}`;
  - B-F2: exit 3, one error, `rules:2: top level: invalid hash_columns "["x","x"]"`.
  If one gives anything else, report its exact output rather than changing the code to fit this list: the list may be wrong.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- Any V-code, message or line not named above. If you find another disagreement with DESIGN.md §1.1 or §1.7, report it; do not fix it.
- A key that is an alias (`? *k`), and which line a list or mapping key gives when its `?` stands alone on the line before its first entry.
- The name V16 prints for a duplicate scalar key, other than step 2.
- `src/cli.ts`, `src/commands/`, `scripts/`, `src/rules/schema.ts`, `schema/rules.v1.json` and `examples/`.

## Result
Merged 2026-12-26 as `f0974a9` (fast-forward; four commits on `d5b2ba2`, `13d0907`, `000a4e7`, `90bdffc` and `f0974a9`, and one merge of `main` that brought in the fix round's order). Merged = first gate-passed commit: no.

- Attempt 1, `13d0907`, 2026-12-11: passed the gate, 180 tests. 133,578 tokens. The worker reported a regression that the order's own wording caused, so it got a second round.
- Attempt 2, `000a4e7`, 2026-12-11: passed the gate, 183 tests. 154,252 tokens.
- Attempt 3, the fix round after the outside review, `90bdffc`, 2026-12-26: passed the gate, 199 tests. A new worker, 120,690 tokens, 22 tool calls, about 4 minutes. All three workers: Sonnet 5.5 at medium effort.
- `f0974a9`, 2026-12-26, by the orchestrator (Claude Opus 5.6), found while checking attempt 3: the worker looked up each alias key by searching the whole document, so a file with 8,000 of them went from 1 second (rejected by the alias limit) to 37. One pass over the document takes about half a second. The gate passes with the ownership check on: `type check clean, 201 tests passed in 8 files; only owned paths changed`.
- Checked at `f0974a9`: all 21 scripts of the reviews of 012 and 013 give what this order and DESIGN.md require, compared with the same scripts on `d5b2ba2`; both examples pass; `scripts/expect-all.sh tests/invalid` passes 16 of 16; `npm audit`, run on 2026-12-26 before the merge, found 0 vulnerabilities.
- Found by the worker: `!!float 3` is V20, because the `yaml` package's float tag wants a decimal point. DESIGN.md §1.1 now says so. An alias with no anchor is still reported at line 1, not at its own line, as before 013; not fixed here.

## Review
Reviewed before the merge, at `000a4e7`, by `gemini-4-carbon-high` (Google) in two scopes (`docs/reviews/m0-013_verification.md`): 12 findings, all reproduced, 6 of them new in this order in whole or in part. The maintainer chose on 2026-12-26 to close A-F1 to A-F4 and A-F7 in a fix round, to settle the design text (B-F4, B-F5, A-F5), to leave the message texts of B-F1 to B-F3 as DESIGN.md §1.7 now describes them, and to merge without another outside review.
