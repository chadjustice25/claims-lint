# 022-review-fixes-text (milestone M1)
**Status:** merged · **Branch:** `task/022-review-fixes-text`

```harness-spec
{
 "spec_version": 1,
 "id": "022-review-fixes-text",
 "family": "code",
 "task_type": "cli",
 "status": "merged",
 "assignee": null,
 "branch": "task/022-review-fixes-text",
 "owns": [
  "src/text/",
  "src/commands/check-file.ts",
  "src/engine/types.ts",
  "tests/unit/text/",
  "tests/unit/engine/pipeline.ts",
  "tests/unit/engine/adversarial.test.ts",
  "tests/unit/engine/require-with.test.ts",
  "tests/adversarial/",
  "tests/no-silent-zero/",
  "tests/cli/check.test.ts",
  "tests/cli/no-silent-zero.test.ts"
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
  "src/match/",
  "src/rules/",
  "src/report/",
  ".github/"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "docs/reviews/m1-014-021_gpt-6.3-astra_A.md",
  "src/text/types.ts",
  "src/text/markdown.ts",
  "src/text/normalize.ts",
  "src/text/scope.ts",
  "src/text/segment.ts",
  "src/text/lines.ts",
  "src/text/words.ts",
  "src/commands/check-file.ts",
  "src/engine/types.ts",
  "tests/unit/engine/pipeline.ts",
  "tests/unit/text/mdhelp.ts"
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
Everything a reader sees in a file reaches the rules as the reader sees it, at the right line and column. This order fixes the part A findings of the outside review that lie in reading text.

## Read first
- `docs/DESIGN.md`: §2, §4.1 to §4.3, §4.6, §4.7 and §5.7. They are the specification.
- `docs/reviews/m1-014-021_gpt-6.3-astra_A.md`: the findings, each with the command that shows it.
- The code to fix: `src/text/types.ts`, `src/text/markdown.ts`, `src/text/normalize.ts`, `src/text/scope.ts`, `src/text/segment.ts`, `src/text/lines.ts` and `src/text/words.ts`. `src/commands/check-file.ts` and `tests/unit/engine/pipeline.ts` both call it.
- `src/engine/types.ts`: `Checked`, which gets one field.
- `tests/unit/text/mdhelp.ts`: `problems()` holds the promises of the offset map.

## You may change
- `src/text/` (a new file there is fine), `src/commands/check-file.ts`
- `src/engine/types.ts`: only the field and the comment of item 1
- `tests/unit/text/`, `tests/adversarial/`, `tests/no-silent-zero/`
- `tests/unit/engine/pipeline.ts`, `tests/unit/engine/adversarial.test.ts`, `tests/unit/engine/require-with.test.ts`, `tests/cli/check.test.ts`, `tests/cli/no-silent-zero.test.ts`

## Build
**How to work through the list**
- The review file holds, for each finding, a command that shows it and a suggested fix. The rule in `docs/DESIGN.md` decides, not the suggestion. DESIGN.md was changed after the review: read it as it is now.
- Start each finding with a test that fails for the stated reason, then fix the cause, not the one example. Name the finding in the test title, for example `T-MD-02 (A-F1): ...`.
- Existing tests may pin the old behaviour. Change such an expectation only when DESIGN.md now says otherwise, and list each one in your report with its section.
- If two sentences of DESIGN.md disagree, stop and report. Where it is silent, take the reading that reports more, and list it.
- Install with `npm ci --offline --no-audit`. Run the tool as `node dist/cli.js` after `npm run build`, not with `npx`.
- Commit on the task branch with the author git is already set up with, change no git setting, and end the message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Add no `Claude-Session:` line.

1. **Links stand apart (A-F1, §4.3), in `src/text/markdown.ts`.** The text of a link joins what stands beside it. Its address and title become a block of their own after the rest of the region's text, in source order, as does an image's title. Each character keeps its true source offsets, so the offsets are in order within the sentence text and within each such block, but no longer over the whole region: a finding in an address points at the address. Pass the blocks on:
   - `src/text/types.ts`: `export interface Apart extends Span { link: number }`. The span is the block in the final, normalised text; `link` is the index in that text at which the link stands.
   - `src/engine/types.ts`: `Checked` gets `apart?: Apart[]`, in order of `start`. Its comment on `lineOf` ("Never decreases") becomes true only outside these blocks: say so.
   - Do the work once, in a function under `src/text/` that takes a source and a region and returns the normalised text with its offsets and `apart`. `src/commands/check-file.ts` and `tests/unit/engine/pipeline.ts` both use it.
   - The rule engine does not use `apart` yet. The next order does that, for `require_with`. If a test there needs an address in the same window as its link, mark it `it.todo` with the text `023` and list it.
   - A link definition (`[r]: address "title"`) already is a block where it stands, and stays there.
2. **Markdown read as a browser shows it, in `src/text/markdown.ts`:** A-F6 (an image description is flattened by the same inline rules), A-F7 (a removed tag makes no blank line), A-F8 (a comment runs to its `-->` over blank lines, outside code), A-F9 (entities in HTML), A-F16 (a formatted link to its own address is checked once), A-F24 (a footnote definition is text; no new dependency).
3. **Columns, in `src/text/markdown.ts` and `src/text/normalize.ts`:** A-F17 (tabs in code), A-F18 (an image description that holds a link), A-F19 (a hidden character such as U+0600 before a letter that NFKC changes: the match starts at the letter). For A-F19 a cluster that NFKC changes must not hand its first offset to a character that did not come from there; the property test T-NORM-08 (step 1 equals NFKC of the whole text) still holds for text without a note mark.
4. **Note marks (N-1, §4.2 and §4.3), in `src/text/normalize.ts`, `src/text/words.ts` and `src/text/markdown.ts`.** N-1 is not in the review file. `world-class²`, `world-class™`, `world-class①`, `world-class<sup>2</sup>`, `world-class<sup>TM</sup>` and `world-class[^1]` must all hold the term `world-class`. `⑥ engineers` and `(² engineers` are still numbers.
5. **Characters:** A-F11 (U+0085 is a line break, `src/text/normalize.ts`), A-F13 (an emoji, a variation selector or a lone mark is no word) and the word part of A-F12 (only Category Nd is a digit), both in `src/text/words.ts`.
6. **Sentences, in `src/text/segment.ts`:** A-F14 (any opening bracket or quote before an abbreviation), A-F20 (closing quotes, closing brackets and note marks after the full stop, and the lower-case rule beside it).
7. **Line filters, in `src/text/lines.ts` and `src/text/months.ts`:** A-F2 (table cells stay apart), A-F3 (only dates a reader sees), A-F4 (headings, bullets and blank lines decided on normalised text), A-F15 (`Sept` and `September`, not `Sepember`). A date in a link's address does not make its line dated.
8. **Scope, in `src/text/scope.ts`:** A-F5 (a marker inside a fenced code block, as the whole file shows it or as the region alone shows it, is NSZ-11), A-F22 (any whitespace and hidden characters beside a marker).
9. **Two ERRORs:** A-F21 (NSZ-05: a region without a word, in `src/commands/check-file.ts`; the header lists no such region as judged) and A-F25 (NSZ-19: more than 100 `>` at the start of a `.md` line, with any spaces or tabs between them, wherever the line stands and before anything is parsed, in `src/text/scope.ts`). Time other deep nestings of about 200 KB as well (lists, emphasis, brackets, mixed quotations and lists) and report what you measure.

## Tests
- Each finding: its review example, one variant that must still be reported, and one ordinary text that must still pass.
- The promises of `problems()` hold for the sentence text and for each block of `apart`, in the property tests too.
- `tests/no-silent-zero/`: one case for NSZ-19 and one for the new text of NSZ-05, in the form of the cases that are there.
- `tests/adversarial/`: change `T-ADV-02-markup-in-a-term.out` only as far as item 1 moves its columns or counts, and add `[world](address)-class` to that case.
- The worst cases in `tests/unit/text/worst-case.test.ts` still pass, with one for many links and one for many comment openings.

## Known gaps
- A term wholly inside an address is found there, once per link: two links to one address give two findings.
- Tens of thousands of `<!--` that are never closed, in one paragraph, take seconds in the parser (72,000 characters: 6 seconds).
- A date range split by hard wrapping over two lines is not a date range (§2.5 looks at lines).

## Done when
- [ ] `node dist/cli.js check` on a `.md` file that holds only `[world](x)-class`, with `examples/jane-doe/rules.yaml`, reports the term at column 2.
- [ ] `grep -rnE "from ['\"](node:)?(fs|http|https|net|dns|child_process)" src/text` prints nothing.
- [ ] Every finding listed under Build has at least one test that names it: `grep -rhoE '\((A-F|B-F|C-F|N-)[0-9]+\)' tests | sort -u` lists them all. Your report has one line for each: the test, and what the review's own command prints now.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- A-F10 and the matcher's part of A-F11 and A-F12 (`src/match/`), and `require_with` over a link's address: 023.
- A-F23: `docs/DESIGN.md` already says it.
- The scripts, and what the commands print.

## Result
Merged 2026-12-27 as `e11028d` (worker) and `764de0b` (orchestrator), fast-forward on `fc40d23`. Attempt 1 passed the gate with 1,410 tests; the merged commit passes it with the ownership check on and 1,421: `PASS npm-check: type check clean, 1421 tests passed in 54 files; only owned paths changed`. Worker: Sonnet 5.5 at medium effort, 352,335 tokens, 84 tool calls, about 43 minutes. Merged = first gate-passed commit: no.

- All 23 items are fixed. A-F18 is right by the design as it now stands: the address of a link inside an image description is not checked, because nobody sees it.
- The new function is `regionText` in `src/text/region.ts`.
- Order 023 finds the note marks and `⓫` end to end: the matcher still took them for digits. Two tests are marked `it.todo` for it.
- On a loaded machine, tests that start a process sometimes passed vitest's limit of 5 seconds. The limit is now 30.
- `npm audit`, run before the merge: 0 vulnerabilities.

## Review
The orchestrator read the source in full, probed it, and changed three things that the gate had passed:

1. 200 KB of nested list markers hung the parser, as quotations did in A-F25. NSZ-19 now counts both.
2. A paragraph with 15,000 `<sup>2</sup>` took 6 seconds. It now takes 0.2.
3. The address of a link inside an image description was checked, although nobody sees it.

48 deliberate breakages: the worker's tests caught 33. Ten more are caught after nine tests were added, one is the hand-over of `apart`, which only order 023 uses, and four change no result.
