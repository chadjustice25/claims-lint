# Verification: independent review of work order 012, fixes to the rules-file loader and validator (milestone M0)

Checked on 2026-12-08 against `3b8c5d4` (branch `task/012-loader-fixes`, one commit on `30e3c5b`), Node 24.22.3. Checker: Claude Opus 5.5 (the writer's vendor, Anthropic), working from the brief `m0-012_BRIEF.md`.

## The review

Two scoped runs from one brief, one after the other, in the worker's worktree at `3b8c5d4`, not in the main checkout. Each was Codex CLI 0.174.0, model `gpt-6.2-astra` (OpenAI), high effort requested; the run files do not record the model or the effort. The worktree's `git status` was empty after both runs, and `HEAD` had not moved.

| Saved reply | Scope | Result | Time | Tokens: input (of which cache reads) + output |
|---|---|---|---|---|
| `m0-012_gpt-6.2-astra_A.md` | A: the loader (`src/rules/load.ts`) | 5 findings, 2 questions | about 8 min | 1,215,789 (1,164,800) + 14,709 |
| `m0-012_gpt-6.2-astra_B.md` | B: the validator's hash columns and the slow test | 2 findings, 3 questions | about 5 min | 820,636 (770,944) + 10,490 |

Reply A is saved unchanged. Reply B had 5 links relative to the repository root, which are prefixed with `../../` in the committed copy (noted at its top). Without cache reads the runs used 125,880 tokens; with them, 2,061,624.

## How I checked

- **Scripts.** Every reproduction in both replies, taken out unchanged and run from the worktree's root after `npm run build`. My only addition was a `mktemp` wrapper on `PATH` (the system `mktemp -d` ignores `TMPDIR` under my sandbox). The wrapper always makes a directory, so it must be off `PATH` when the gate runs: with it on, the gate fails at its own `mktemp` call.
- **Pre-existing or not.** `git archive 30e3c5b` into a temporary folder with `node_modules` linked, built there, and every probe rerun against that build.
- **Two probes of my own.** The scalar keys `null`, `~`, `TRUE`, `true`, `1.0`, `0x10`, `yes` and `"null"` inside a rule, to see which keys of A-F3's kind a person might actually write. A search of `src/rules/` for other places that copy a key from the file into a plain object (B-F1's kind); line 343 of `validate.ts` is the only one.
- **Gate and cases.** `checks/npm-check.sh` from the worktree: PASS, 159 tests. `scripts/expect-all.sh tests/invalid`: 16 of 16 pass.

Every reproduction printed what the reply reports. No finding is wrong as stated. **All seven were already present at `30e3c5b`**: 012 brought no new defect. Two of them (A-F3 and A-F4) are cases that 012's step 3 asked for in general terms ("every key's line ... scalar or not", "nothing reaches stderr while loading") and that the fix does not reach. I lowered every severity: each needs a key or a column name that no rules file needs.

## What 012 was asked to fix, and holds

- **Step 1, forbidden characters:** the reviewer's 567 checks over 63 code points, line endings and the allowed characters all pass; the earlier A-F1 script gives exactly its one V20.
- **Step 2, hash columns:** the earlier A-F4 script gives exactly its one error. The reviewer's 864 combinations of `path`, `key_column`, `hash_columns` and `hashes` found no case where an invalid sibling changes the columns checked, and none where an invalid `hash_columns` brings a dependent V02 or V10.
- **Step 3, collection keys:** the earlier A-F5 script gives V02 at its own line with nothing on stderr, and so do list and map keys at the top level, in a rule and in a rule's `source`, in block and flow form.
- **Step 4, the slow test:** five runs took 4,448 to 5,093 ms, so the old 5,000 ms limit would have failed one in five; no other test is above 1,340 ms. Only the `it`'s last argument changed.
- **No new test pins wrong behaviour,** in either scope.

## The findings

### 1. Cases step 3 asked for and the fix does not reach

| ID | Claim (short) | Reviewer | Severity after check |
|---|---|---|---|
| A-F4 | A collection key nested inside another collection key (`? {? [a]: b}`) still makes the YAML library write its "Keys with collection values will be stringified" warning to stderr, because `walk` calls `key.toJS(doc)` after the warning was silenced and restored | P1 | **P2.** Breaks §5.1 and step 3's "nothing reaches stderr", on a key inside a key |
| A-F3 | A key whose name changes when converted is looked up under a different name, so its error falls back to its parent's line (line 1 at the top level). Collection keys holding `0x10`, `TRUE`, `~`, `1.00`, an anchor, or a map in another order; and the plain keys `null` and `~`, which are also printed as `unknown key ""` | P1 | **P2.** `null:` and `~:` are the cases a person could write. Inside a rule, `TRUE`, `1.0` and `0x10` get the right line but are printed as `true`, `1` and `16`, not as written |

### 2. Older defects that 012 did not touch

| ID | Claim (short) | Reviewer | Severity after check | From |
|---|---|---|---|---|
| A-F1 | Two equal collection keys in one mapping are not V16: conversion keeps the last. With a hash column named `"[ a ]"`, a rule whose `hashes` gives `? [a]` twice passes | P0 | **P3.** A valid-looking PASS, but only with a column named like a printed YAML list | 002 (`load.ts`) |
| A-F2 | A collection key and a string key that print the same are one name after conversion: `? [a]` satisfies a column named `"[ a ]"` and the file passes, and a string key `"[ a ]"` next to `? [a]` loses its V02 | P0 | **P3.** Same condition as A-F1 | 002 (`load.ts`) |
| A-F5 | A duplicate key inside a collection key (`? {a: x, "a": y}`) is reported as `duplicate key """`, naming the opening quote | P1 | **P3.** Right code and line, wrong name | 002 (`load.ts`) |
| B-F1 | A hash column named `__proto__` passes validation, and the result's `hashes` loses its value: line 343 assigns into a plain `{}` | P2 | **P3.** Nothing at M0 reads the returned hashes; `drift` will. One-line fix | 003 or 007 (`validate.ts`) |
| B-F2 | A column listed twice in `hash_columns` gives two identical V10s for one missing hash | P2 | **P3.** Needs Question 1 answered first | 003 or 007 (`validate.ts`) |

## Questions

The reviewers asked five. The ones a fix needs an answer to:

1. **Can `hash_columns` repeat a name?** (B-F2, B's question 1.) Neither DESIGN.md nor the schema says. My recommendation: no. A repeated name makes `hash_columns` invalid (V03), and then, as step 2 already does for an invalid list, no hash is checked.
2. **How a key that is not a string is handled** (A-F1 to A-F5, A's question 1). My recommendation, one rule for all five: the loader decides from the YAML pair itself, not from the converted object. A collection key is always V02 at its own line, never matches a known key or a column, and two equal ones give two V02s. A scalar key that is not a string (`null`, `true`, `16`) is V02 printed as written in the file (`null`, `TRUE`, `0x10`). Nothing is converted twice, so nothing reaches stderr.

Left as they are unless the maintainer says otherwise:

- Which line a bad member of a block list gives (B's question 2): today the line of the list, as for every V03 on a list. The message prints the whole list, which reads as "the offending value".
- Whether `ledger.path` may be absolute (B's question 3): nothing at M0 reads the ledger. The work order that first reads it decides, and DESIGN.md §1.2 gains a sentence then.
- Which line a collection key gives when its `?` stands alone on the line before its first entry (A's question 2): today the first entry's line. Only the block form `?` alone on a line does this, and no rules file needs it.

## What this review adds to the count

7 findings, all reproduced, 0 wrong. All 7 were in code written before 012; A-F3 and A-F4 are cases 012's step 3 named in general terms and its fix misses. The gate, 159 tests and the worker's own checks found none of them. None needs input a person would write by accident, except `null:` or `~:` as a key (A-F3).

## Decisions

The maintainer's answers of 2026-12-08:

1. **Scope.** 012 merges as it is. A new work order, 013, fixes all seven findings; the two step-3 gaps share the fix for the others, so a fix round on 012 would do the same work twice. 013 runs after 005, whose examples use only string keys.
2. **Repeated hash columns.** A name repeated in `hash_columns` makes the list invalid (V03), and then no hash is checked against it.
3. **Keys that are not strings.** The loader decides from the YAML pair, not from the converted object. A list or map key is always V02 at its own line, never matches a known key or a hash column, and two equal ones give two V02s. A scalar key that is not a string is V02 printed as written in the file. Nothing is converted twice, so nothing reaches stderr.

The DESIGN.md sentences for decisions 2 and 3 are written with work order 013, after 005 merges, so that no design change lands while 005's branch is open.
