# Verification: independent review of work order 004, the `validate` command (milestone M0)

Checked on 2026-12-07 against `3340339` (branch `task/004-validate-command`, one commit on `9eea7c3`), Node 24.22.3, `/bin/bash` 3.2.57 and Homebrew bash 5. Checker: Claude Opus 5.5 (the writer's vendor, Anthropic), working from the brief `m0-004_BRIEF.md`.

## The review

Two scoped runs from one brief, one after the other, in the worker's worktree at `3340339`, not in the main checkout. Each was Codex CLI 0.174.0 with `--sandbox workspace-write` and `approval_policy="never"`, model `gpt-6.2-astra` (OpenAI), high effort requested; the run files do not record the effort. A first attempt on 2026-12-06 failed before any work with OpenAI's usage limit; the runs below are the second attempt, on 2026-12-07. The worktree's `git status` was empty before and after, and `HEAD` did not move.

| Saved reply | Scope | Result | Time | Tokens: input (of which cache reads) + output |
|---|---|---|---|---|
| `m0-004_gpt-6.2-astra_A.md` | A: the `validate` command and the CLI | 8 findings, 4 questions | about 5 min | 1,163,428 (1,105,280) + 12,259 |
| `m0-004_gpt-6.2-astra_B.md` | B: the expect scripts and the invalid cases | 9 findings, 5 questions | about 6 min | 604,010 (559,744) + 14,084 |

Both replies are saved unchanged; neither holds an absolute path. Without cache reads the runs used 128,757 tokens; with them, 1,793,781.

## How I checked

- **Scripts.** Every reproduction in both replies, taken out unchanged and run from the worktree's root after `npm run build`. My only addition was a `mktemp` wrapper on `PATH` (the system `mktemp -d` ignores `TMPDIR` under my sandbox).
- **Two shells** for B-F4, as the reviewer ran it: `/bin/bash` 3.2 and Homebrew bash 5.
- **B-F5** by reading the three case files against DESIGN.md §2.5, §3.2 and §5.3. Nothing at M0 runs fixtures, so it cannot be run.
- **Pre-existing or not:** `git show 9eea7c3:<file>` for `src/cli.ts`, `src/rules/load.ts` and `src/rules/validate.ts`.

Every reproduction printed what the reply reports. No finding is wrong as stated. I lowered most severities: the reviewer applied the brief's P0 definition to inputs no person writes by accident.

## The findings, in four groups

### 1. Defects in code 004 did not change (the loader, the validator and `--version`)

| ID | Claim (short) | Reviewer | Severity after check | From |
|---|---|---|---|---|
| A-F4 | An invalid `key_column` drops the sibling `hash_columns`, so each rule then gets a V02 for its correct hash and three V10s for hash columns never configured | P1 | **P1.** One mistake produces four wrong errors that tell the user to remove what is right | 003 or 007 (`validate.ts`) |
| A-F2 | `--version --bogus` prints PASS and exits 0 | P0 | **P1.** §5.5: unknown flags are exit 3. A one-line fix in `src/cli.ts`, which 004 owns | 001 |
| A-F5 | A YAML collection key (`? [a, b]`) is reported at line 1 instead of its own line, and the YAML library writes a warning to stderr | P1 | **P2.** Wrong line and stray stderr, on a key shape no rules file needs | 002 (`load.ts`) |
| A-F1 | A literal NUL byte in the file passes; YAML 1.2 forbids it, so it should be V20 | P0 | **P2.** True, and a valid-looking PASS, but only for a byte no editor writes by accident | 002 (`load.ts`) |

### 2. Defects in what 004 added: the `validate` command's output and arguments

| ID | Claim (short) | Reviewer | Severity after check |
|---|---|---|---|
| A-F3 | A line break inside a printed value (a block-scalar `schema`, or a file name) splits a diagnostic and the result line across physical lines, so stdout's last line is no longer the result line | P1 | **P2.** Breaks §5.1's "last line is always the result line", on unusual input. The message text comes from `src/rules/validate.ts`; the printing is 004's |
| A-F6 | A second `--rules` silently replaces the first | P2 | **P2** |
| A-F8 | `--rules ''` is reported as a missing file rather than a missing value | P2 | **P3** |
| A-F7 | A `--rules` value that starts with `--` counts as no value, so a file named `--x` must be written `./--x` | P2 | **P3.** The worker chose this and reported it |

### 3. Defects in the expect scripts

| ID | Claim (short) | Reviewer | Severity after check |
|---|---|---|---|
| B-F1 | `expect.sh` reads stdout through `$(...)`, which drops trailing empty lines and NUL bytes, so a command that prints a blank line after its result line still passes | P0 | **P1.** The scripts exist to enforce "the last line is the result line"; this lets a later milestone break that and stay green |
| B-F3 | A second `exit:`, `last:` or `command:` line silently overrides the first | P0 | **P2.** Step 3 asks for ERROR on a malformed file |
| B-F2 | `exit: 0 0` is read as `00`, and an exit value too large for `[` passes after a stderr warning | P0 | **P2.** A malformed `.expected` file passes instead of giving ERROR |
| B-F8 | With `CDPATH` exported, `cd` prints the directory and the script loses the repository root (ERROR, exit 3) | P1 | **P2.** Some people export `CDPATH`; the fix is one line |
| B-F9 | `command:` words are split on whitespace with no quoting, so an argument with a space cannot be written | P2 | **P3.** Step 3 says "the words of its `command:` line", which leaves quoting open (Question 3) |
| B-F4 | With `SHELLOPTS=errexit` inherited, `expect.sh` exits with the child's code and prints no result line | P0 | **P3.** Real, and outside 0, 1 and 3, but only when a caller exports `SHELLOPTS`, which no CI here does |
| B-F6 | A case file named `-a.expected` makes macOS `basename` fail, and the result line names no case | P1 | **P3.** `${file##*/}` fixes it |
| B-F7 | A newline in a case file's name splits the batch's result line | P1 | **P3.** Same class as A-F3, on file names |

### 4. Test cases

| ID | Claim (short) | Reviewer | Severity after check |
|---|---|---|---|
| B-F5 | Once its one defect is repaired, V13's, V14's and V19's own `must_fail` fixture would not fail as written: V13's allow entry masks its only occurrence (§3.2), V14's reason should be the `near` template (§5.3), V19's `only: [dated]` excludes its undated sentence (§2.5) | P1 | **P3.** No effect at M0, since `validate` checks shape only (§1.7), and each `.expected` line is right. Each case should still be a valid rule apart from its named defect, so it does not mislead anyone who copies it |

The reviewer found every one of the 16 `.expected` lines right and each case's defect in the right V-code, and found no test that pins wrong behaviour. I checked the first and last of these claims by running `scripts/expect-all.sh tests/invalid` (16 of 16 pass) and by reading `tests/cli/validate.test.ts` and `tests/cli/expect.test.ts`.

## Questions

The reviewers asked nine. The ones a fix needs an answer to:

1. **One line per printed line** (A-F3, B-F7, A's question 1). §5.1 says paths print "exactly as given", and that the last line is the result line. A line break in a path or a value cannot honour both.
2. **Argument rules for `validate`** (A-F6, A-F7, A-F8, A's questions 2 and 3): a repeated `--rules`, an empty value, a value that starts with `--`, `--rules=FILE`, and which error wins when two apply.
3. **What splits `command:` into words** (B-F9, B's question 3).
4. **The range of `exit:`** (B-F2, B's question 2).

Left as they are unless the maintainer says otherwise: whether an empty stdout has a last line (B's question 1); how fully "otherwise valid" applies to fixtures (B's question 4, answered by fixing B-F5); how `<case>` names a case when two directories hold the same name (B's question 5); whether "space" in V15 means any whitespace (A's question 4: the code splits on any whitespace, which reads as the intent).

## What this review adds to the count

17 findings, all reproduced, 0 wrong. 4 are in code written before 004 (A-F1, A-F2, A-F4, A-F5). The other 13 are in what 004 added: 4 in the command, 8 in the scripts, 1 in the test cases. The gate, 137 tests and the orchestrator's own probes found none of them. Most need inputs a person would not write by accident; B-F1 and A-F4 are the two a real user could meet.

## Decisions

The maintainer's answers of 2026-12-07:

1. **Scope.** A fix round of 004 fixes the 13 findings in what 004 added, and A-F2 (`src/cli.ts`, which 004 owns). A new work order, 012, fixes A-F1, A-F4 and A-F5 in `src/rules/` after 004 merges.
2. **Line breaks.** Every printed line stays one line. Control characters (U+0000 to U+001F and U+007F) in claims-lint's output are written as `\n`, `\r`, `\t` or `\xNN`. DESIGN.md §5.1 gains a sentence saying so. For the expect scripts' case names, which the repository itself chooses, the orchestrator chose a simpler rule: a case file whose name holds a control character is an ERROR.
3. **`--rules`.** The word after `--rules` is the file, whatever it starts with. An absent or empty value gives `validate needs --rules FILE`. A second `--rules` is exit 3 with its own message. `--rules=FILE` stays an unknown flag. Arguments are read left to right and the first problem wins.
4. **`command:` words.** Split on whitespace, with no quoting; DESIGN.md §8 says so as a limit.

The orchestrator chose without asking: `exit:` takes one decimal number from 0 to 255, and anything else is a malformed line (B-F2). The DESIGN.md sentences for decisions 2 to 4 are written after 004 merges, since no documents commit goes on `main` while its branch is open.
