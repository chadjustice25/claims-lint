# 023-review-fixes-rules (milestone M1)
**Status:** merged · **Branch:** `task/023-review-fixes-rules`

```harness-spec
{
 "spec_version": 1,
 "id": "023-review-fixes-rules",
 "family": "code",
 "task_type": "cli",
 "status": "merged",
 "assignee": null,
 "branch": "task/023-review-fixes-rules",
 "owns": [
  "src/match/",
  "src/engine/",
  "src/rules/validate.ts",
  "tests/unit/match/",
  "tests/unit/engine/",
  "tests/unit/validate/",
  "tests/invalid/"
 ],
 "forbids": [
  "README.md",
  "checks/",
  "docs/",
  ".harness/",
  "package.json",
  "package-lock.json",
  "scripts/",
  "schema/",
  "examples/",
  "src/text/",
  "src/commands/",
  "src/report/",
  ".github/"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "docs/reviews/m1-014-021_gpt-6.3-astra_B.md",
  "docs/reviews/m1-014-021_gpt-6.3-astra_A.md",
  "src/match/terms.ts",
  "src/match/numbers.ts",
  "src/engine/allow.ts",
  "src/engine/near.ts",
  "src/engine/ceiling.ts",
  "src/engine/context.ts",
  "src/engine/require-with.ts",
  "src/engine/types.ts",
  "src/rules/validate.ts",
  "tests/unit/engine/rules.ts",
  "tests/unit/engine/pipeline.ts"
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
Every claim that breaks a rule is reported, and dates, levels and list numbers are not taken for counts. This order fixes the part B findings of the outside review, and three of part A that lie in the matcher.

## Read first
- `docs/DESIGN.md`: §1.7 (V14), §3.2, §3.3, §4.4, §4.5, §4.7 to §4.10 and §4.12. They are the specification.
- `docs/reviews/m1-014-021_gpt-6.3-astra_B.md`: the findings, each with the command that shows it.
- `docs/reviews/m1-014-021_gpt-6.3-astra_A.md`: A-F10, A-F11 and A-F12 only.
- The code to fix: `src/match/terms.ts`, `src/match/numbers.ts`, `src/engine/allow.ts`, `src/engine/near.ts`, `src/engine/ceiling.ts`, `src/engine/context.ts` and `src/engine/require-with.ts`. `src/engine/types.ts` has the field `apart`, which nothing in the engine reads yet.
- `src/rules/validate.ts`: the check V14.
- `tests/unit/engine/rules.ts` and `tests/unit/engine/pipeline.ts`: how a test builds a rule and a text.

## You may change
- `src/match/`, `src/engine/`, `src/rules/validate.ts` (V14 only)
- `tests/unit/match/`, `tests/unit/engine/`, `tests/unit/validate/`, `tests/invalid/`

## Build
**How to work through the list**
- The review file holds, for each finding, a command that shows it and a suggested fix. The rule in `docs/DESIGN.md` decides, not the suggestion. DESIGN.md was changed after the review: read it as it is now.
- Start each finding with a test that fails for the stated reason, then fix the cause, not the one example. Name the finding in the test title, for example `T-MD-02 (A-F1): ...`.
- Existing tests may pin the old behaviour. Change such an expectation only when DESIGN.md now says otherwise, and list each one in your report with its section.
- If two sentences of DESIGN.md disagree, stop and report. Where it is silent, take the reading that reports more, and list it.
- Install with `npm ci --offline --no-audit`. Run the tool as `node dist/cli.js` after `npm run build`, not with `npx`.
- Commit on the task branch with the author git is already set up with, change no git setting, and end the message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Add no `Claude-Session:` line.

1. **Terms, in `src/match/terms.ts`:** B-F1 (every occurrence, overlapping ones too; the rule types decide which count), A-F10 (a line break may stand between two hyphens), A-F11 (U+0085 is whitespace), A-F12 (only Category Nd is a digit at an edge).
2. **Neighbours, in `src/engine/near.ts`:** B-F2 (only an occurrence in the same segment is a candidate, before the nearest is chosen).
3. **Exceptions, in `src/engine/allow.ts`:** B-F8 (two terms are the same when the matcher cannot tell them apart), B-F16 (overlapping masked occurrences are counted each), N-4 (an entry masks only the pairs its `against` names, `near` terms included). N-4 is the reviewer's first question at the end of the part B file, and it is a defect: with `terms: [go]`, `near: [now, soon]` and an exception `now` with `against: [soon]`, `go now` is reported.
4. **Counting, in `src/engine/ceiling.ts`:** B-F6 (each noun is judged on its own with every neighbour; the first noun that some pair leaves unmasked counts), B-F14 (`level-6 engineers` is no count), B-F18 (linear on a 200 KB run of hyphenated numbers). **B-F12 is decided against the finding:** a hyphenated word wholly inside the gap is one word, so `6 part-time software engineers` is found with `gap_words: 2`. Pin that with a test.
5. **Numbers, in `src/match/numbers.ts`:** B-F3, B-F5, B-F13 (list markers), B-F15 (`13.5V` holds no number), N-3 (`12 hours or more`, `30% or more`, `or longer`, `or greater`, `or higher`, straight after the noun or unit: read as `12+ hours`, and the reason quotes the whole phrase). N-3 is not in the review file.
6. **Years and dates (§4.10, the table), in `src/match/numbers.ts`:** B-F4 (`2000-hour`), B-F9 (`2019 or 2020`), B-F10 (`1999-00`), B-F11 (`2020/12/31`) and N-2 (`2024-03-15`, `15-03-2024`, `2024-03`). Then the rows that no finding names: the day and the year of `March 15, 2019`, the day of `March 15`, a year after a year (`2019, 2020 and 2021`), `2019/2020`, `2019/20`, and a year straight before a comma, a colon, a semicolon or a closing bracket. `In May 12 engineers joined` still holds the count 12, `installed in 2000 homes` the count 2000, and `from 2000 to 3000 engineers` a range up to 3000.
7. **`require_with`, in `src/engine/require-with.ts` and `src/engine/context.ts`:** B-F17 (one finding for each failing window, overlapping or not) and the last sentence of §4.9: a link's address and title belong to the window in which the link stands. `Checked.apart` gives each block and the index of its link. That holds for `line`, `segment` and `paragraph`. Turn every `it.todo` that names 023 into a test.
8. **B-F7, in `src/rules/validate.ts`:** V14 refuses a `max` whose number, once read, is not exactly the one in the file. Compare with the text of the YAML scalar, not with the number.

## Tests
- Each finding: its review example, one variant that must be reported, and one that must pass.
- §4.10: every row of both tables has a test, and so does every example in the text below them.
- The engine's oracle test (`tests/unit/engine/oracle.test.ts`) covers overlapping occurrences and `against` on `near` terms.
- `tests/unit/engine/worst-case.test.ts`: overlapping terms (`a a` in 200 KB of `a a a ...`), 20,000 nouns and neighbours in one segment, and the run of B-F18. Each stays under 1 second.
- All fixtures of both example files still give their stated result.

## Known gaps
- A real count written as a year before a comma ("By 2020, engineers") is not judged (§0.1, L5).
- `or more` is read only straight after the noun or unit, not after further words ("12 hours a day or more").
- `plus` is not read as `or more`: `12-plus engineers` is 12.

## Done when
- [ ] `node dist/cli.js selftest` passes for both files under `examples/`.
- [ ] `grep -rnE "from ['\"](node:)?(fs|http|https|net|dns|child_process)|parseFloat|Number\(|BigInt" src/engine src/match` prints nothing.
- [ ] Every finding listed under Build has at least one test that names it: `grep -rhoE '\((A-F|B-F|C-F|N-)[0-9]+\)' tests | sort -u` lists them all. Your report has one line for each: the test, and what the review's own command prints now.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- Reading files, Markdown, segments and words (`src/text/`): 022.
- What the commands print: 025.
- Any new key in the rules file.

## Result
Merged 2026-12-27 as `dd39ec5` (worker) and `8947d2f` (orchestrator), after 024 and 025. Attempt 1 passed the gate with the ownership check on and 1,597 tests. The merged commit passes it with 1,688, 024 and 025 included: `PASS npm-check: type check clean, 1688 tests passed in 59 files; ownership not checked (HARNESS_OWNED unset)`. Ownership was not checked there because the orchestrator's commit also changes `src/rules/load.ts`, `docs/DESIGN.md` and one test of order 022. Worker: Sonnet 5.5 at medium effort, 360,036 tokens, 92 tool calls, about 33 minutes. Merged = first gate-passed commit: no.

- All 24 items are fixed. B-F12 was the design's wording, and a test now holds the finding in place.
- An exception whose `against` leaves out every term it could cover is now V18, a dead exception, as the engine never applies it.
- `npm audit`, run before the merge: 0 vulnerabilities.

## Review
The orchestrator read the source in full, probed it, and changed four things that the gate had passed:

1. The new rule that a number later in a hyphenated word is not a count also hid real counts: `half-dozen`, `up-to-12`, `more-than-12` and the 12 of `10-to-12` were no longer found. The words of one form may now be joined by hyphens, which also reads `five-hundred` as 500 (it was 100 before this order too).
2. The rules file was read twice, to see how a limit is written. A second read hung when the file came through a named pipe. The loader now keeps the text of each number.
3. A limit written as a YAML alias was compared with the alias's name, so `*12` standing for 5 was refused.
4. V18 did not follow `against`.

75 deliberate breakages: the tests caught 59. Ten more are caught after tests were added. One changed only the wording of a reason, which is now pinned, and five change no result.
