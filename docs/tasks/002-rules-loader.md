# 002-rules-loader (milestone M0)
**Status:** merged · **Branch:** `task/002-rules-loader`

```harness-spec
{
 "spec_version": 1,
 "id": "002-rules-loader",
 "family": "code",
 "task_type": "parser",
 "status": "merged",
 "assignee": {"person": "Chad", "agent": "claude-code", "model": "claude-sonnet-5-5"},
 "branch": "task/002-rules-loader",
 "owns": [
  "src/rules/load.ts",
  "tests/unit/load/"
 ],
 "forbids": [
  "checks/",
  "docs/",
  ".harness/",
  "package.json",
  "package-lock.json",
  "src/cli.ts"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "checks/npm-check.sh",
  "src/cli.ts",
  "package.json"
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
Write the rules-file loader: it reads a YAML file from disk and returns its plain value plus the source line of every key and value, so that validation (work order 003) can print `FILE:LINE: message` for each error. The loader enforces the parsing rules of DESIGN.md §1.1: YAML 1.2 core schema, duplicate keys are an error, UTF-8 with an optional BOM. It does not check the shape of the rules: that is validation's job.

## Read first
- `docs/DESIGN.md`: §1.1 (parsing), §1.7 (the V-codes; this task produces V16 and V20, and the line numbers every other V-code uses), §5.7 row NSZ-01 (unreadable rules file). §1.8 shows a complete rules file.
- `checks/npm-check.sh`: the gate.
- `src/cli.ts`: the existing CLI, for the project's style. Do not change it.
- `package.json`: `yaml@2.9.1` is already a runtime dependency. Add no dependency.

## You may change
- `src/rules/load.ts` (new)
- `tests/unit/load/` (new folder)

Nothing else.

## Build
1. Write `src/rules/load.ts` exporting `loadRulesFile(path: string): LoadResult`, where `path` is used exactly as given (never resolved to an absolute path, §5.1), and:
   ```ts
   type ScalarStyle = 'plain' | 'quoted' | 'block';
   interface NodeInfo { line: number; style?: ScalarStyle }   // line is 1-based; style only on scalars
   type LoadResult =
     | { ok: true; path: string; value: unknown; nodes: Map<string, NodeInfo>; keyLines: Map<string, number> }
     | { ok: false; path: string; errors: LoadError[] };
   interface LoadError { code: 'NSZ-01' | 'V16' | 'V20'; line: number | null; message: string }
   ```
   Export these types too.
2. **Reading** (in `src/rules/load.ts`). Read the bytes; decode as UTF-8 with a fatal decoder. A missing or unreadable file, or bytes that are not UTF-8, is one `NSZ-01` error with `line: null` and the message `cannot read rules file "<path>": <reason>`, where `<reason>` is `not found`, `permission denied`, `is a directory` or `not valid UTF-8`. Strip one leading BOM. Accept LF, CRLF and CR line endings.
3. **Parsing** (in `src/rules/load.ts`). Use the `yaml` package's `parseDocument` with `version: '1.2'`, the `core` schema, `uniqueKeys: true`, `prettyErrors: false` and a `LineCounter` for line numbers. Unquoted `no`, `on`, `yes` and `2026-10-25` must load as strings. Multi-document files are V20 (`invalid YAML: more than one document`).
4. **Errors** (in `src/rules/load.ts`). A duplicate key in any mapping is `V16`, message `duplicate key "<key>"`, at the line of the second occurrence. Every other parser error or warning is `V20`, message `invalid YAML: <the parser's message, first line only>`, at its line. Report every error, sorted by line, then by code.
5. **Positions.** Address every node by a path string: mapping keys joined with `.`, sequence items as `[i]`, the root as the empty string. Examples: `schema`, `rules[0].id`, `rules[2].fixtures.must_fail[1].reason`, `rules[3].near.terms[0]`. `nodes` maps each path to the line where its value starts, plus `style` for scalars: `plain`, `quoted` for single- or double-quoted, `block` for `|` and `>`. `keyLines` maps each mapping-member path to the line of its key. Validation reports an unknown key at `keyLines` and a bad value at `nodes`.
6. Write tests in `tests/unit/load/load.test.ts`. Each case writes its YAML to a temporary directory (`fs.mkdtempSync` under `os.tmpdir()`) and removes it afterwards. Cover at least:
   - the Jane Doe rules file of §1.8, copied into the test: `ok`, 5 rules, and the line of `rules[1].lines` and of `rules[3].allow[0].against[0]`;
   - `no`, `on`, `yes` and an unquoted `2026-10-25` load as strings; `max: 5` loads as a number;
   - `style` is `quoted` for `date: "2026-10-25"` and `plain` for `date: 2026-10-25`;
   - a duplicate `terms:` key inside the third rule: `V16`, `duplicate key "terms"`, at the second key's line, and the same at the top level;
   - a tab used for indentation, an unclosed quote, and two documents: `V20` at the right line, message starting `invalid YAML: `;
   - a BOM, and CRLF line endings: same value and lines as without;
   - a missing file and a file holding the bytes `0xff 0xfe 0x00`: `NSZ-01` with `not found` and `not valid UTF-8`;
   - the path is returned exactly as given (a relative path stays relative).
7. Commit on branch `task/002-rules-loader`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Known gaps
- The `yaml` package reports a duplicate key as an error with its own code; map that code to `V16`, and keep the mapping in one place in `load.ts`.
- `exactOptionalPropertyTypes` is on: leave `style` out rather than setting it to `undefined`.
- The gate script lives in the main checkout, never your worktree, but it judges the current directory: run it from your worktree's root, as the Done-when command shows.
- Use Node 24.22.3. If your shell refuses `source ~/.nvm/nvm.sh`, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` in each command instead.

## Done when
- [ ] `npm ci` exits 0 and `npm test -- tests/unit/load` exits 0.
- [ ] `npm run check` exits 0.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- Checking the rules' shape (V01 to V15, V17, V19): work order 003.
- The `validate` command and any change to `src/cli.ts`: work order 004.
- Any new dependency.

## Result
Merged 2026-11-18 as `134f400` (fast-forward). Attempt 1 passed the gate with the ownership check on: `PASS npm-check: type check clean, 21 tests passed in 2 files; only owned paths changed`. Worker: Sonnet 5.5 at medium effort, 99,181 tokens, 28 tool calls, about 5 minutes. 16 loader tests.

- Where the order was silent: a second document is V20 at the `---` line that starts it; an unclosed quote is reported at the line where the quote opens (the parser reports the end of the file); the duplicate key's name is taken from the parsed tree.
- The sandbox refused the `$(git rev-parse ...)` form of the gate command; the worker ran the same script by its literal path from the worktree's root. Later spawns give that path in the spawn prompt, not in the work order.

## Review
Reviewed 2026-11-18 by Gemini (`gemini-3.8-flash-high`, Antigravity CLI 1.5.9, Google pool) on `b5baa4f`, from `docs/reviews/m0-001-003_BRIEF.md`, run as three scoped passes (design, tests, open choices). Replies: `docs/reviews/m0-001-003_gemini-3.8-flash-high_{design,tests,choices}.md`. Each finding re-run and checked by mutation in `docs/reviews/m0-001-003_verification.md`.

- Confirmed T-F2 (P2): the sort test (`tests/unit/load/load.test.ts:342-348`) compares the lines with a sorted copy of themselves on input the parser already emits in order; removing the sort in `load.ts` passes all 64 tests.
- T-F8 (NSZ-01 tests assert only the message) is wrong: the mutation it names fails two sibling tests.
- C-9 (dotted paths could collide on a key containing `.` or `[`) is substantive: hash-column names are keys under `source.hashes` and are configurable (§1.2).
- Follow-up proposed: d (in 008-test-hardening).
