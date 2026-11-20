# Verification: independent review of work order 010 and the fix round of 008 (milestone M0)

Checked on 2026-11-19 against `7ea60b6` (`main`; 010 is `2abff1c`, the fix round is `4f64fa9`), Node 24.22.3. Checker: Claude Fable 5.2 (the writer's vendor, Anthropic), working from the brief `m0-008r2-010_BRIEF.md`.

## The review

Two scoped runs from one brief, one after the other, in the main checkout at `7ea60b6`. Each was Codex CLI 0.169.0 with `--sandbox workspace-write`, model `gpt-6.2-astra` (OpenAI), high effort requested; the run files do not record the effort. The checkout held two uncommitted work-order edits (004 and 005) and the untracked brief during the runs; both replies note them and left them alone. `git status` was the same before and after, and `HEAD` did not move.

| Saved reply | Scope | Result | Time | Tokens: input (of which cache reads) + output |
|---|---|---|---|---|
| `m0-008r2-010_gpt-6.2-astra_A.md` | A: work order 010, and the §1.7 text against the code | 12 findings, 4 questions | about 9 min | 1,593,066 (1,514,880) + 20,499 |
| `m0-008r2-010_gpt-6.2-astra_B.md` | B: the fix round of 008 | 12 findings, 2 questions | about 8.5 min | 2,589,666 (2,477,440) + 16,486 |

Reply A is saved with one mechanical change (the absolute link prefix to the maintainer's checkout replaced by `../../` in 27 links, reversible exactly); reply B needed none. Without cache reads the runs used 227,397 tokens, 1.5 times the estimate's 150,000 floor; with cache reads, 4,219,717.

For comparison, the review of 007 and 008 the day before, by `gpt-6-astra` from a brief of the same shape: 10 findings and 6 questions, 194,303 tokens without cache reads, about 16 minutes. The two briefs differ: this one also asked for any other §1.7 sentence the code does not do, and for another wrong change beside each earlier finding. So the higher count is partly the brief.

## How I checked

- **Scripts.** Every `bash` block in both replies, taken out unchanged and run from the checkout's root after `npm run build`. My only addition was a `mktemp` wrapper on `PATH` (the system `mktemp -d` ignores `TMPDIR` under my sandbox) and, around the reviewer's two mutation helpers, a wrapper that prints each run's exit code.
- **Mutations.** All 8 of reply A's and all 13 of reply B's, through the reviewer's own helpers, in throwaway copies. Unmutated, the copy passes 102 of 102.
- **Quotations.** Each `Breaks:` sentence is in DESIGN.md or the work order it cites.

Every probe printed what the reply reports, and every mutation ended as the reply says. No finding is wrong as stated.

## What the findings are, in four groups

### 1. Defects in older code, not in what 010 or the fix round changed

| ID | Claim (short) | Reviewer | Severity after check | From |
|---|---|---|---|---|
| A-F2 | A rule whose `approved` mapping is a YAML alias of another rule's is rejected with V17 | P0 | **P1.** A valid file is rejected with a misleading message. Aliases are legal YAML and §1.1 does not exclude them | 002 and 003 |
| A-F3 | A bad `section` heading written on a later line than its selector is reported at the selector's line | P1 | **P2.** The wrong line, in an unusual layout | 003 (the line), 010 (did not change it) |
| A-F10 | A quoted date in a year below 0100 is V17 | P1 | **P3.** A real bug (`Date.UTC` reads years 0 to 99 as 1900 to 1999) on an input no rules file will hold | 003 |
| A-F1 | A number with more digits than a double holds is rounded before it is checked: `count: 1.0000000000000001` passes, and so does a `max` with a seventh decimal after ten integer digits | P0 | **P3.** True, on inputs no person writes. The loader hands the validator numbers, not their text | 002 and 003 |

The reviewer compared 21 selector shapes, under `only` and under `skip`, before and after 010: 20 of 42 diagnostics changed, all of them mappings with `section` and another key, and none changed between valid and invalid. So 010 does what it was ordered to do.

### 2. Sentences of §1.7 that do not describe the code

All written by the maintainer's session, in `90c545f` or `f411955`.

| ID | The sentence | What the code does | Severity after check |
|---|---|---|---|
| A-F4 | A bad value is "printed as written"; `<selector>` is "the value as written" | It prints the parsed value: `0x10` prints as `16`, `FALSE` as `false`, `~` as `null`, a list as JSON | P1: the text is wrong |
| A-F5 | The dotted-path limit "is reachable only through a column named with `.` or `[`" | Any key a file writes can reach it, including an unknown key such as `x.y` beside `x: { y: ... }` | P1: the text is wrong |
| A-F1 | 9007199254740991 is "the largest whole number a rules file can state exactly" | 9007199254740992 is also exact. The bound is the largest *safe* integer | P3: the reason is worded wrongly; the bound is right |
| A-F8 | The duplicate-id row has no exception | An id that fails the prefix check is not also checked for repeats. Work order 007 asked for that | P2: the exception is not stated |
| A-F9 | "A `regex` key is V05" (§0.2) | Under `source.hashes` the keys are column names: an unexpected `regex` there is V02, and a configured column named `regex` is accepted | P3: the exception is not stated |
| A-F6, A-F7 | "Every error is reported" | When a part is itself unusable, what is inside it is not checked: `only` together with `skip` reports only that; an out-of-range `near.words` hides a bad `against` | P2: either state the rule or change the code (question A-Q4) |

### 3. Tests of 010 that pass on wrong code

| ID | Claim (short) | Severity after check |
|---|---|---|
| A-F11 | "accepts a valid section selector" passes when validation fails with an empty error list, and never looks at the filter it returns | P2 |
| A-F12 | Six wrong changes to `selectorsAt` pass: key check only under `only`, only on the first selector, only the first two keys, `section` only when it is the first key, only the first key in the V19 message, a numeric heading accepted | P2 |

### 4. Tests of the fix round that still pass on wrong code

The reviewer confirmed that all of R1 to R14 and M1 to M8 fail the suite, at `4f64fa9` and at `HEAD`, and found no weakened assertion and no wrong expected value in the fix round. It then found one more surviving change beside each earlier finding, as the brief asked.

| ID | Surviving wrong change | Earlier finding | How likely as a real mistake (my judgement) |
|---|---|---|---|
| B-F2 | `foldEqual` accepts a proper prefix (`a` names `ab`) | A-F3 | plausible |
| B-F5 | An early return when one fixture list is missing hides errors in the other | B-F1 | plausible |
| B-F6 | Allow-id errors reported at the `id` key's line, not the value's | A-F4 | plausible |
| B-F7 | A missing list reported at the surviving key's line, not the mapping's | B-F1 | plausible |
| B-F8 | Errors with equal codes left in reverse line order | B-F2 | plausible |
| B-F10 | A candidate `require_with` rule keeps line 0 | B-F5 | unlikely, but one parameterised test covers all three rule types |
| B-F9 | Line numbers compared as two-character text | B-F4 | contrived; closed by moving one test's errors to lines 2 and 101 |
| B-F11 | A new `enum` whose value is not a list | B-F3 | contrived; closed by one assertion |
| B-F3 | An `allOf` that narrows `severity` to `error` | B-F3 | contrived; closed by asserting the whole object |
| B-F1 | Skip the missing-list check when the other list has two entries | B-F1 | contrived |
| B-F4 | Drop a V08 when another V08 is already on that line | A-F5 | contrived |
| B-F12 | Three loader tests assert the YAML library's own English wording | (asked by the brief) | not a wrong change: a dependency note. The library is pinned to an exact version, so the tests can only break on a deliberate bump |

## Questions

| # | Question | Answer after check |
|---|---|---|
| A-Q1 | Is `regex` reserved in every mapping? | Same point as A-F9. Needs one sentence |
| A-Q2 | In what order are a mapping's keys printed in the V19 message? | As built: the order JavaScript lists them, which puts integer-like keys first. Edge of an edge; state it or leave it |
| A-Q3 | What counts as a fixture reason "naming" another rule (V15)? | As built, from work order 003: the reason's first whitespace-delimited word is a rule id other than the rule's own. §1.7 should say so |
| A-Q4 | How far does validation continue after a structural error? | Same point as A-F6 and A-F7. A decision |
| B-Q1 | Which parser warnings are V20? | As built: every warning, including a tag the core schema cannot resolve. §1.7's examples are all syntax errors. To state |
| B-Q2 | How broad is the schema consistency guarantee? | Same point as B-F3: either "the listed constraints match" or "the schema accepts every exported value" |

## What this review adds to the count

On the first gate-passed commits of 010 (`2abff1c`) and the fix round (`4f64fa9`): no defect in the changed code; 2 test weaknesses in 010's tests; 11 further surviving changes and one dependency note in the fix round's tests. Outside the two commits: 4 defects in code from 002 and 003 that two earlier reviews did not report, and 6 places where §1.7 does not describe the code. None was found by the gate or by the orchestrator's mutation checks.

Nothing is fixed. The maintainer's decisions follow in the work orders and in §1.7.

## Decisions (maintainer, 2026-11-19)

- **Aliases are supported (A-F2).** §1.1 now says so, and where an error inside an aliased value is reported. Work order `011-second-review-fixes` makes the loader match.
- **A part that is itself invalid is not checked further (A-F6, A-F7).** Stated in §1.7 as built; no code change.
- **The text is corrected as built** for A-F4 (values print as YAML reads them), A-F5 (the reach of the dotted-path limit), A-F1 (the count bound's reason, and that numbers are read as doubles), A-F8 (prefix before repeat), A-F9 (`regex` under `source.hashes`) and A-Q3 (what V15 means by naming another rule).
- **One more work order, 011,** fixes A-F2, A-F3 and A-F10 in code and closes eleven of the fourteen test findings: A-F11, A-F12, B-F2, B-F3 and B-F5 to B-F11. B-F1, B-F4 and B-F12 are accepted as they are.
- **No further review of tests by mutation.** Later reviews check code against the design.
- Left unstated for now: A-Q2 (the order of keys in one V19 message) and B-Q1 (which parser warnings are V20).
