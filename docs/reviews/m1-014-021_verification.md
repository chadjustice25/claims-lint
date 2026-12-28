# Verification: outside review of work orders 014 to 021 (milestone M1)

Checked on 2026-12-26 and 27 against `4617de4` (`main`), Node 24.22.3. Checker: Claude Opus 5.6 (the writer's vendor, Anthropic), working from the brief `m1-014-021_BRIEF.md`.

## The review

Three runs from one brief, in a separate copy of the repository, not in the main checkout: Codex, model `gpt-6.3-astra` (OpenAI). The replies are saved unchanged.

| Saved reply | Scope | Result | Time | Tokens, without cached input |
|---|---|---|---|---|
| `m1-014-021_gpt-6.3-astra_A.md` | A: how text is read | 25 findings | about 12 min | 114,904 |
| `m1-014-021_gpt-6.3-astra_B.md` | B: how text is judged | 18 findings | about 9 min | 85,862 |
| `m1-014-021_gpt-6.3-astra_C.md` | C: commands, scripts, README | 32 findings | about 10 min | 152,206 |

Two further runs stopped at the usage limit and gave no reply: scope B after about 5 minutes, scope C at its start.

## How I checked

- **Every finding was reproduced**, all 75, with the reviewer's own inputs run against a build of `4617de4`.
- **Neighbouring cases.** Trying ordinary wordings beside the findings turned up four more, N-1 to N-4 below.
- **The scans' blind spots.** Scope C showed that the privacy and secret scans could miss some places. I searched those places in this repository directly: both merges, the working tree and all 308 file names in the history. Nothing was there.
- **The maintainer decided.** Chad saw all 79 items on a review page, each with an example and a recommendation, and chose to fix every one, A-F19 included, which I had proposed to list as a limit. Four were questions of design and were settled there: a link's address is checked apart from the sentence around it; text with no words in it is an ERROR; "12 hours or more" exceeds a limit of 12; and "6 part-time software engineers" is still found.

## The items

| ID | What was wrong | Kind | Fixed in |
|---|---|---|---|
| A-F1 | A link on part of a phrase hides it | can hide a claim | 022 |
| A-F2 | A job line in a table is not recognised | can hide a claim | 022 |
| A-F3 | Dates in a hidden comment count as dates | can hide a claim | 022 |
| A-F4 | An invisible character ends a section early | can hide a claim | 022 |
| A-F5 | An HTML tag above a marked region can end it early | can hide a claim | 022 |
| A-F6 | Formatting in an image description hides a claim | can hide a claim | 022 |
| A-F7 | A tag alone on its line splits a phrase | can hide a claim | 022 |
| A-F8 | A comment with a blank line in it is not removed | can hide a claim | 022 |
| A-F9 | A padded character code hides a word | can hide a claim | 022 |
| A-F10 | A double hyphen split over two lines is missed | can hide a claim | 023 |
| A-F11 | One rare space character hides a phrase | can hide a claim | 022 and 023 |
| A-F12 | A circled number after a term hides it | can hide a claim | 022 and 023 |
| A-F13 | An emoji can count as an extra word | can hide a claim | 022 |
| A-F14 | An abbreviation after a rare bracket ends the sentence | can hide a claim | 022 |
| A-F15 | A misspelt month counts as a date | can hide a claim | 022 |
| A-F16 | A bold link to its own text is reported twice | false error | 022 |
| A-F17 | A tab before code moves the reported place | wrong or missing detail | 022 |
| A-F18 | A link inside an image description moves the reported place | wrong or missing detail | 022 |
| A-F19 | A rare Arabic sign moves the reported place by one | wrong or missing detail | 022 |
| A-F20 | A sentence that ends with a quotation mark runs on | false error | 022 |
| A-F21 | Text with no words in it passes | passes when it should not | 022 |
| A-F22 | A non-breaking space beside a marker is refused | false error | 022 |
| A-F23 | The design gives wrong advice about line filters | wording | DESIGN.md |
| A-F24 | Bold text in a footnote hides a claim | can hide a claim | 022 |
| A-F25 | Extremely deep quotations take 25 seconds | slow | 022 |
| B-F1 | A repeated phrase hides the one that counts | can hide a claim | 023 |
| B-F2 | A match in the previous sentence hides one in this sentence | can hide a claim | 023 |
| B-F3 | A range with one number in words is taken for years | can hide a claim | 023 |
| B-F4 | “2000-hour” is taken for a year | can hide a claim | 023 |
| B-F5 | “Between one hundred and two hundred” is read as 102 | can hide a claim | 023 |
| B-F6 | A second noun lets an exception hide a violation | can hide a claim | 023 |
| B-F7 | An extremely long limit is rounded up | can hide a claim | 023 |
| B-F8 | An exception for “İ” also covers another letter | can hide a claim | 023 |
| B-F9 | “2019 or 2020” is read as a count | false error | 023 |
| B-F10 | “1999-00” is read as a count | false error | 023 |
| B-F11 | A date like 2020/12/31 gives two false errors | false error | 023 |
| B-F12 | “Part-time” counts as one word, not two | wording | DESIGN.md, pinned by a test in 023 |
| B-F13 | The number of a list item is read as a count | false error | 023 |
| B-F14 | “Level-6 engineers” is read as six engineers | false error | 023 |
| B-F15 | “13.5V” is read as 13 | false error | 023 |
| B-F16 | Two permitted phrases are counted as one | wrong or missing detail | 023 |
| B-F17 | A second failing line is not reported | wrong or missing detail | 023 |
| B-F18 | A huge chain of hyphenated numbers takes over 40 seconds | slow | 023 |
| C-F1 | A broken private rules file prints a private word | privacy or secrets | 024 |
| C-F2 | One privacy check prints a file name the other keeps private | privacy or secrets | 024 |
| C-F3 | A tab in a file name defeats the hiding of it | privacy or secrets | 024 |
| C-F4 | A broken build log prints its own file name | privacy or secrets | 024 |
| C-F5 | A secret added in a merge is not found | privacy or secrets | 024 |
| C-F6 | A secret that is not committed yet is not found | privacy or secrets | 024 |
| C-F7 | A private word waiting to be committed is not found | privacy or secrets | 024 |
| C-F8 | A file that cannot be read passes the privacy check | privacy or secrets | 024 |
| C-F9 | The private name of a deleted file is not found | privacy or secrets | 024 |
| C-F10 | A hidden mark in the private list switches off its first word | privacy or secrets | 024 |
| C-F11 | The overlap check reads some rules differently from the tool | passes when it should not | 024 |
| C-F12 | An unpinned build step passes if its old pin is in a comment | passes when it should not | 024 |
| C-F13 | A swapped dependency passes | passes when it should not | 024 |
| C-F14 | Switched-off rules count as proof of the README's limits | passes when it should not | 024 |
| C-F15 | The check mistakes its own messages for tests | passes when it should not | 024 |
| C-F16 | An invisible limits section passes | passes when it should not | 024 |
| C-F17 | A blank licence file passes | passes when it should not | 024 |
| C-F18 | An invented row in the README's build table passes | passes when it should not | 024 |
| C-F19 | Two work orders with the same number count as one | passes when it should not | 024 |
| C-F20 | Saving the report can overwrite the text being checked | can damage a file | 025 |
| C-F21 | The report and the screen output can garble each other | can damage a file | 025 |
| C-F22 | A broken shortcut lets the report create a missing input file | can damage a file | 025 |
| C-F23 | The self-test accepts text that check refuses | passes when it should not | 025 |
| C-F24 | The second mistake in a command is reported first | wrong or missing detail | 025 |
| C-F25 | A report that could not be saved is not explained | wrong or missing detail | 025 |
| C-F26 | The report says five rules ran when none did | wrong or missing detail | 025 |
| C-F27 | A self-test that stops does not say how far it got | wrong or missing detail | 025 |
| C-F28 | Some promised tests of the report do not run | passes when it should not | 025 |
| C-F29 | The README says every rule is tested | wording | README |
| C-F30 | The README's exit codes leave out strict mode | wording | README |
| C-F31 | The README says one worker built each order | wording | README |
| C-F32 | The README does not mention the private checks | wording | README |
| N-1 | A footnote mark or ™ after a term hides it | can hide a claim | 022 |
| N-2 | A date like 2024-03-15 gives a false error | false error | 023 |
| N-3 | “12 hours or more” passes a limit of 12 | can hide a claim | 023 |
| N-4 | An exception limited to one nearby word also hides others | can hide a claim | 023 |

## After the fixes

Orders 022 to 025, built by four workers and checked by me, are merged to `main` at `8947d2f`. On that commit:

- Every reproduction from the three replies was run again, with the design as it now stands. Each gives the result the design states.
- 1,688 tests pass, up from 1,334. Every item has a test that names it, except the five that only changed wording in the design or the README (A-F23, C-F29 to C-F32).
- `scripts/public-readiness.sh --local` passes its 13 items, with this record and the updated README included.
- Both example rules files pass `selftest` (39 and 29 fixtures).

Reading the fixes turned up further faults, which the gate had passed. The largest were a hang on nested lists and counts such as `up-to-12` that a fix had hidden. Each order's Review section lists them. Nobody outside has reviewed the fixes.
