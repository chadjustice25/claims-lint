# Verification: Gemini review of work orders 001 to 003 (milestone M0)

Checked on 2026-11-18 against `b5baa4f` (code identical to `37e5386`), Node 24.22.3. Checker: Claude Opus 5.5 (the writer's vendor, Anthropic), working from the brief `m0-001-003_BRIEF.md`.

## The review

The brief ran as three scoped runs, after one run of the full brief timed out. Every run was Antigravity CLI 1.5.9 in `--sandbox`, model `gemini-3.8-flash-high`, on the Google pool. `git status` was clean after every run.

| Saved reply | Scope (brief "Look for") | Result | Time | Tokens |
|---|---|---|---|---|
| `m0-001-003_gemini-3.8-flash-high_design.md` | item 1, code against DESIGN.md | 2 findings | 3,122 s | 523,304 |
| `m0-001-003_gemini-3.8-flash-high_tests.md` | item 2, tests that pass on wrong code | 8 findings | 2,372 s | 314,563 |
| `m0-001-003_gemini-3.8-flash-high_choices.md` | item 3, the open choices | 9 answers | 700 s | 125,681 |

Each saved file is the `result.response` field of its run's last line, with one mechanical change: the absolute link prefix to the maintainer's checkout is replaced by `../../` (116 links), and a note at the top says so. Reversing that substitution gives the original byte for byte (`cmp`). The unchanged originals and the raw run files are kept in the maintainer's private notes, outside the repository. Both the design and the tests reply number their findings from F-1, so below they are **D-F1, D-F2** (design) and **T-F1 to T-F8** (tests). The open-choice answers are **C-1 to C-9**.

The successful runs used 963,548 tokens and the failed attempts 605,536 more. That is 1,569,084 in total, about 8.7 times the estimate's 180,000 floor (5.4 times counting only the successful runs).

## How I checked

- **Scripts.** I took every `bash` block from the replies out unchanged and ran it from the repository root after `npm run build`. All six printed exactly the output the reviewer reported.
- **Mutations.** A test finding claims that some change to the code survives the suite, so I made that change in a throwaway copy and ran the whole suite:
  ```sh
  B=$TMPDIR/cl-mut && mkdir -p $B && git archive HEAD | tar -x -C $B && ln -s "$PWD/node_modules" $B/node_modules
  # apply the mutation named below to the copy, then:
  (cd $B && npx tsc -p tsconfig.json --noEmit && npx vitest run)
  ```
  Unmutated, the copy passes 64 of 64 tests. Each mutation type-checks.
- **Quotations.** I checked each quoted DESIGN.md sentence with `grep -cF -- '<quote>' docs/DESIGN.md`. Every quotation in all three replies occurs exactly once. Where a reply cites a section for a claim without quoting it, I read the section.

## Verdicts

| ID | Claim (short) | Reviewer | Verdict | Severity after check | Order |
|---|---|---|---|---|---|
| D-F1 | duplicate allow ids in one rule pass validation | P0 | **confirmed**; which V-code is a spec question | P0 | 003 |
| D-F2 | `fixtures: {}` reports the same V08 twice | P1 | **confirmed** | P3 | 003 |
| T-F1 | the "same line, by code" sort test has its errors on different lines | P2 | **confirmed** | P2 | 003 |
| T-F2 | the loader's sort test cannot fail | P2 | **confirmed** | P2 | 002 |
| T-F3 | the rule-line assertion compares a value with itself | P2 | **confirmed** (its suggested fix gives the wrong line) | P2 | 003 |
| T-F4 | the JSON Schema test ignores enum values | P2 | **confirmed** as a gap; the cited sentence is not broken | P3 | 003 |
| T-F5 | the process-level fault listeners are untested | P2 | **confirmed** | P3 | 001 |
| T-F6 | `--version` test allows extra lines before the result line | P2 | **confirmed** | P2 | 001 |
| T-F7 | no test for `must_fail: []` | P2 | **partly confirmed**: the stated mutation is caught; a narrower one survives | P2 | 003 |
| T-F8 | NSZ-01 tests assert only the message | P2 | **wrong**: the stated mutation is caught by two other tests | — | 002 |

### D-F1: duplicate allow ids pass validation. Confirmed, with a spec question

- Ran the finding's script unchanged. It printed `ok: true` and `allow IDs: [ 'JD-004-A1', 'JD-004-A1' ]`, as reported.
- The quotation `# unique, prefixed with the rule id` (§3.1, the `id:` line of the `allow` example) occurs once in DESIGN.md.
- Code: `allowAt` in `src/rules/validate.ts:405-509` checks each entry's prefix and has no set of seen ids. `seen` exists only for rule ids (`src/rules/validate.ts:782`).
- Spec question: §1.7's V13 condition lists a missing field, a wrong prefix and a bad `against`, but not a duplicate id, so the table has no row that reads on it. V13's free `<detail>` fits (`invalid allow entry 2: duplicate allow id "JD-004-A1"`). DESIGN.md §1.7 should add "a duplicate `allow` id within the rule" to V13's condition before the fix.
- Severity: P0 on the brief's own scale ("a malformed rules file passes validation"). Nothing reads allow ids until M1 (`allowed:` counts, §3.3) and M2 (M-ALLOW, §6.3), so the harm is in the future. The fix is cheap now.

### D-F2: `fixtures: {}` reports V08 twice. Confirmed, P3

- Ran the script unchanged. It printed two identical V08 errors at line 12.
- Code: the loop at `src/rules/validate.ts:534-542` adds V08 once for each missing list, at the mapping's line when the key is absent.
- The quoted V08 row occurs once in DESIGN.md (with its Markdown backticks).
- Severity: the code, message and line are all correct; the line is printed twice. That misleads without changing a result, which is P3 on the brief's scale, not P1.

### T-F1: the same-line sort test cannot fail. Confirmed, P2

- Ran the script unchanged; the output matched. The test at `tests/unit/validate/validate.test.ts:460-463` puts V04 on line 3 and V03 on line 4, so the line sort alone gives its expected `['V04', 'V03']`.
- Mutation `src/rules/validate.ts:948`, sort by line only: **survives, 64 of 64 pass**.
- Mutation reversing the code order on a tie: **survives, 64 of 64 pass**.
- Note: the quoted §1.7 sentence says only "sorted by line". "Then by code" comes from work order 003, Build step 3 (and 002, Build step 4), not DESIGN.md.

### T-F2: the loader's sort test cannot fail. Confirmed, P2

- Ran the script unchanged. It printed V16 at line 2, then V20 at line 3, in the order the parser emits them.
- Mutation in `src/rules/load.ts:200`: sort a copy (`[...errors].sort(`), so `errors` stays in parser order. **Survives, 64 of 64 pass.**
- Same note as T-F1 about "then by code".

### T-F3: the rule-line assertion compares a value with itself. Confirmed, P2

- Read `tests/unit/validate/validate.test.ts:90-91`: `jd001` is `r.rules.rules[0]!`, so the assertion compares `line` with itself. The script reproduces this.
- Mutation `type, id, line,` → `type, id, line: 0,` in all three typed-rule builders of `src/rules/validate.ts`: **survives, 64 of 64 pass**. No other test reads a valid rule's `line`.
- The suggested fix `toBe(22)` is wrong. Validating the Jane Doe text from `tests/unit/validate/examples.ts` reports JD-001 at line **14**, JD-002 at 42, JD-003 at 69, JD-004 at 116 and JD-007 at 158.

### T-F4: the JSON Schema test ignores enums. Confirmed as a gap, P3

- Ran the script unchanged; the output matched.
- Mutation `schema/rules.v1.json`, `$defs.severity.enum` → `["error", "bogus_severity"]`: **survives, 64 of 64 pass**.
- The finding overstates two things:
  - The cited §1.1 sentence is about unknown keys, which this mutation does not touch.
  - Work order 003, Build step 5 asks the test to compare **key names** only, and it does: the second test walks every `properties` block in the whole schema, so the "7 definitions" the finding names are covered for key names.
- What survives is drift between the schema's enum values and `schema.ts`'s constants. That would mislead an editor without changing what the validator accepts, so P3.

### T-F5: process-level fault listeners are untested. Confirmed, P3

- Read `src/cli.ts:32-34` and `:66-70`: the fault switch throws inside `run()`, which the `try`/`catch` catches. The `process.on` listeners at `src/cli.ts:63-64` never run in a test.
- Mutation: delete `src/cli.ts:63-64`. **Survives, 64 of 64 pass.**
- Severity: no command is asynchronous yet, so no path reaches those listeners today. The test does exactly what T-EXIT-06 names. P3 now; it becomes P2 when the first asynchronous command lands.

### T-F6: the `--version` test accepts extra lines. Confirmed, P2

- Read `tests/cli/skeleton.test.ts:7-14`: `run()` keeps only the last line of stdout.
- Mutation in `src/cli.ts`: the `--version` line becomes `claims-lint banner\nPASS claims-lint version: …`. **Survives, 64 of 64 pass.** It breaks the quoted §5.1 sentence ("prints one line"), which occurs once in DESIGN.md.

### T-F7: no test for an empty `must_fail`. Partly confirmed, P2

- The finding's own mutation, iterating only `["must_pass"]` at `src/rules/validate.ts:534`, is **caught**: 4 tests fail, because `must_fail` is then never read at all.
- A narrower mutation makes V08 fire for an empty list only when the list is `must_pass`:
  ```
  (!Array.isArray(l) || l.length === 0)  →  (!Array.isArray(l) || (l.length === 0 && k === "must_pass"))
  ```
  It **survives, 64 of 64 pass**.
- With it, a `WL-001` rule with `must_fail: []` validates as `ok`. The real code gives `V08 … WL-001: needs at least one must_fail and one must_pass fixture` at line 13.
- So the gap is real, and the claim as stated is wrong.

### T-F8: NSZ-01 tests assert only the message. Wrong

- The finding's mutation in `unreadable()` (`src/rules/load.ts:54-66`), `code: "V20"` and `line: 1`, is **caught**. "a missing file" and "bytes that are not UTF-8" both fail, because they compare the whole error object.
- The code and line come from one function for every reason, so a defect that changed them only for a directory or a relative path would need two code paths that do not exist.
- The two tests it names are weaker than their siblings, but no plausible wrong code passes the suite. Not a defect.

## Open choices (C-1 to C-9)

These are answers to questions, not defects. I checked that each quotation exists in DESIGN.md and that each cited section says what the answer claims. Commands: `grep -cF` for each quotation, and for C-1 and C-7 a run on a `JD-004` rule with no `message` and `near: { words: 4 }`. It printed `JD-004: invalid message ""` (V03, line 3) and `JD-004: "near.terms" must be a non-empty list of terms` (V05, line 11), as the choices describe.

| # | Choice | Reviewer's answer | Check |
|---|---|---|---|
| C-1 | missing required string is V03 `invalid <field> ""` | design silent; prefer V03 | Fair answer, but its reason is inaccurate: it says V03 is "the only general field-validation code in §1.7 with a `<field>` placeholder", yet V05 and V14 have one too. §1.7's V03 condition is about unknown values, not missing keys, so "design silent" is right |
| C-2 | unknown keys in `ledger` and `defaults` labelled `top level` | agrees with the V02 row | Quotation `unknown key "<key>" in <rule id or "top level">` exact (1 match). Reasonable: those keys are in no rule |
| C-3 | V13 `<n>` counts from 1 | design silent; prefer 1-based | Fair. It cites §4.1 for 1-based columns, but §4.1 does not say 1-based; §5.2 does ("Lines and columns are 1-based") |
| C-4 | missing `max` is V14 | design silent; prefer V14 | §1.4 does tie `max` to V14. Fair |
| C-5 | fixture `count` ≥ 1 (V14) | design silent; prefer it | "Conventions §0" is the unnumbered Conventions list before §0, which defines a must_fail fixture as text the rule must reject; §1.6 says `count` is the exact number of findings. Fair |
| C-6 | missing `approved.by` is V10 | design silent; prefer V10 | §1.3's `approved` row does name V10. Fair |
| C-7 | missing or empty `near.terms` is V05 | design silent; prefer V05 | Template `<id>: "<field>" must be a non-empty list of terms` exact (1 match); the code prints `"near.terms"`. Fair |
| C-8 | `against` compared exactly, no case folding | design silent; prefer exact | Fair. It does not mention that matching follows the rule's `case` (§4.5, T-ALLOW-05), which argues the other way for an insensitive rule. Worth deciding in §1.7 |
| C-9 | dotted paths could collide on `.` or `[` in a key | design silent; prefer structured paths | Substantive: `hashes` is a mapping keyed by hash-column names (§1.8, `hashes: { Status: …, Permitted: …, Forbidden: … }`), and §1.2 lets `ledger.hash_columns` name any column. So a column named with a `.` is a real key, which the answer correctly points to |

The maintainer is to write C-1 to C-8 into DESIGN.md §1.7 before work order 004 (003's Result). C-8 has the one open argument.

## Proposed follow-up work orders

One per confirmed defect, as asked. Several touch the same files and none is parallel-safe, so I recommend landing them as three orders, grouped by owned files (last section). Nothing is fixed.

| Proposed | For | Owns | Change | Done when |
|---|---|---|---|---|
| a | D-F1 | `src/rules/validate.ts`, `tests/unit/validate/` | After DESIGN.md §1.7 adds "a duplicate `allow` id within the rule" to V13: keep a set of allow ids per rule; a repeat is V13 `invalid allow entry <n>: duplicate allow id "<id>"` at the id's value line | The D-F1 script prints V13 at line 17; a test asserts code, line and message |
| b | D-F2 | `src/rules/validate.ts`, `tests/unit/validate/` | Add V08 at most once per rule | `fixtures: {}` gives one V08; a test asserts the full error list |
| c | T-F1 | `tests/unit/validate/validate.test.ts` | Replace the test with a flow-mapping rule whose V03 and V04 share a line; assert `[code, line, message]` for both | Both T-F1 mutations fail the suite |
| d | T-F2 | `tests/unit/load/load.test.ts` | Assert the full error list for input the parser emits out of line order, and for two errors on one line | The T-F2 mutation fails the suite |
| e | T-F3 | `tests/unit/validate/validate.test.ts` | Assert each Jane Doe rule's line: 14, 42, 69, 116, 158 | The `line: 0` mutation fails the suite |
| f | T-F4 | `tests/unit/validate/validate.test.ts` | Compare each enum in `schema/rules.v1.json` with its `schema.ts` constant, and `rule_id`'s pattern with `RULE_ID_PATTERN` | The enum mutation fails the suite |
| g | T-F5 | `src/cli.ts`, `tests/cli/` | Add a second test-only fault value (`CLAIMS_LINT_TEST_FAULT=async`) that throws from a timer and one that rejects a promise; assert exit 3 and the result line for each. Needs DESIGN.md §5.5 to name the values first | Deleting `src/cli.ts:63-64` fails the suite |
| h | T-F6 | `tests/cli/skeleton.test.ts` | Assert `--version` stdout is exactly one line | The banner mutation fails the suite |
| i | T-F7 | `tests/unit/validate/validate.test.ts` | Add `must_fail: []` → V08 at its line | The narrower T-F7 mutation fails the suite |

Recommended grouping:

1. **007-validate-fixes** (a, b; P0 and P3; `validate.ts` and its tests). After the §1.7 edit for D-F1. Before 004, since 004 prints these errors.
2. **008-test-hardening** (c, d, e, f, h, i; tests only, no source change). Each Done-when is "this named mutation now fails", which the orchestrator can check the same way as above.
3. **009-async-fault** (g). Hold until the first asynchronous command, or fold into 004 if `validate` reads files asynchronously.
