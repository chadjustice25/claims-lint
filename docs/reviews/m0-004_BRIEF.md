# Review brief: claims-lint work order 004, the `validate` command (milestone M0)

You are reviewing one change to a TypeScript command-line tool. You have no conversation history and need none: everything is in this repository. Your job is to find what is wrong, not to praise or summarise. A review that finds nothing has failed unless it shows where it looked and what it ran.

**The first line of your prompt names your scope: A or B. Do that scope only.** The other scope is another reviewer's.

## What claims-lint is, in two sentences

claims-lint (Node 24, no model calls, no network) checks any text that makes claims against literal rules kept in a YAML rules file, and reports each finding with a fixed exit code: 0 PASS, 1 FAIL, 3 ERROR. So far the rules-file loader (`src/rules/load.ts`), rules validation (`src/rules/validate.ts`, the V-codes of DESIGN.md §1.7) and the CLI's exit-code handling exist; nothing yet reads the text to be checked.

## What you are looking at

Your working directory is a checkout of branch `task/004-validate-command` at commit `3340339`. It is one commit on top of `9eea7c3`, made by a worker from the work order `docs/tasks/004-validate-command.md`. It adds the `validate` command, the two scripts that prove a command's exit code and last line (`scripts/expect.sh`, `scripts/expect-all.sh`), one invalid rules file per active V-code under `tests/invalid/`, and two CLI test files. It changes nothing under `src/rules/`. No one outside the vendor that wrote it has seen it.

The whole change: `git diff 9eea7c3 3340339`. `docs/DESIGN.md` is the only design document, and the work order is the brief the worker had. Where the code and DESIGN.md or the work order disagree, that is a finding.

## Scope A: the `validate` command and the CLI

Read: `docs/tasks/004-validate-command.md`, above all "Build" steps 1 and 5; `docs/DESIGN.md` §1.7 (the V-codes, the `FILE:LINE: ` prefix and the order of errors), §5.1, §5.5, §5.6 and §5.7 rows NSZ-01 and NSZ-02; then `src/commands/validate.ts`, `src/cli.ts` and `tests/cli/validate.test.ts` in full, and the functions they call in `src/rules/load.ts` and `src/rules/validate.ts` (`loadRulesFile`, `validateRules`, `formatError`).

Look for:

1. **Output against DESIGN.md and the work order.** For a valid file, an invalid file with one error, with two, with many, a file the loader rejects (unreadable, missing, a directory, empty, not YAML): every line printed, its order, the result line, the `(+N more error)` / `(+N more errors)` suffix, the exit code, and that stdout's last line is always the result line and stderr stays empty. Paths must print exactly as given on the command line (relative, `./`-prefixed, with spaces, absolute).
2. **Arguments.** `validate` with no `--rules`, `--rules` with no value, an unknown flag, a repeated `--rules`, a stray word, `--rules=FILE`, a path that starts with `-`. The work order fixes some of these; for the rest, say what the code does and whether DESIGN.md §5.5 ("Unknown flags and missing arguments are exit 3, never 2") or another sentence decides it. Any exit code other than 0, 1 or 3 is a finding.
3. **Anything the change broke in the existing CLI:** `--version`, no command, an unknown command, an unknown flag, the internal-error handler (`CLAIMS_LINT_TEST_FAULT=1`), and the result lines they print.
4. **Expected values in `tests/cli/validate.test.ts` that DESIGN.md or the work order contradicts**, so that a test pins wrong behaviour. Check the expected values only; do not hunt for code changes that the tests would miss.

## Scope B: the expect scripts and the invalid cases

Read: `docs/tasks/004-validate-command.md`, above all "Build" steps 2, 3, 4 and 6 and "Known gaps"; `docs/DESIGN.md` §1.7, §8 first paragraph and M0 in §10; then `scripts/expect.sh`, `scripts/expect-all.sh`, every file in `tests/invalid/` and `tests/cli/expect.test.ts` in full.

Look for:

1. **The scripts against step 2 and step 3.** Every result line and exit code each script can print, and whether each matches the work order's template exactly. Malformed `.expected` files: no `exit:` line, no `last:` line, two of either, a non-number exit, an unknown key, a `command:` line with no words, CRLF line endings, no newline at the end, a `last:` line with leading or trailing spaces. A command that prints nothing; a command whose last line is empty; a command that writes to stderr. A missing directory, an empty directory, several directories, a directory name with a space, no `dist/cli.js`. Any exit code other than 0, 1 or 3 is a finding.
2. **Portability.** The work order says both scripts run on macOS and Linux, with no `sed -i` and no GNU-only flags. macOS ships bash 3.2. Name any construct that fails or behaves differently on bash 3.2, on bash 5, or on either system's `tail`, `basename` or glob sort order, and show it.
3. **Each case in `tests/invalid/`.** Step 4 asks for exactly one defect per file, in an otherwise valid rules file, for the 16 codes V01 to V06, V08, V10, V12 to V17, V19 and V20. For each: is the file otherwise valid (remove or repair the defect and validate it), does its defect belong to the V-code its name gives, is the `last:` line the exact message DESIGN.md §1.7 gives for that defect at that line, and does it use only the invented names allowed (Rules, last item)?
4. **Expected values in `tests/cli/expect.test.ts` that the work order contradicts**, so that a test pins wrong behaviour. Check the expected values only; do not hunt for code changes that the tests would miss.

## Rules

- Change no file in the checkout. Do not edit, create, delete, commit, push, stash or check out anything there; run no `git` command that writes (read-only ones such as `git diff`, `git show`, `git log` and `git rev-parse` are fine). Do not run `npm install` or `npm ci`; `node_modules` is already installed.
- You may run `npm run check` and `npm run build` (they write only `dist/`, which git ignores), `node dist/cli.js` with any arguments and environment, and the two scripts with any arguments. Use Node 24 (`.nvmrc`); if `node -v` prints another major version, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` for each command.
- Put any file you write (rules files, `.expected` files, folders of cases) in a folder made by `mktemp -d`, outside the checkout. Put the whole command or script in the finding, so a reader can rerun it.
- To run a script on another bash, use one you find on the machine (`/bin/bash` on macOS is 3.2; `bash --version` for the one on `PATH`). If you cannot run a construct on the system it would fail on, mark the finding **not run** and cite the documentation or the behaviour you rely on.
- If you could not run something, give the exact input, the result DESIGN.md or the work order requires and the result the code gives, traced to the lines that produce it, and mark the finding **not run**.
- Any example rules, terms or text you write use only the invented names DESIGN.md §9.3 lists: Jane Doe, Larkspur Analytics, Quillon Talent, Wrenfield Labs and the AQ-2, with rule IDs starting `JD-` or `WL-`. Language names and single letters are not names. No other names of people, companies or products.

## Output

Reply with Markdown only; write no file. Start with one line giving your scope and the commit you reviewed (`git rev-parse HEAD`), and one line listing the files you read.

Then a section **Summary for the maintainer**: a table in plain words, one row per finding, with these columns: the finding's ID; what is wrong, in one short sentence a non-programmer can follow; how bad (P0 to P3, as below); where it is (code, scripts, tests, test cases, or design text); and whether it was already there before this change (yes or no).

Then one section per finding, most severe first. Number Scope A's findings `A-F1`, `A-F2`, and Scope B's `B-F1`, `B-F2`:

```
### <A|B>-F<n> (P0|P1|P2|P3): <one-line claim>
File: <path:line>[, <path:line> ...]
Breaks: "<the DESIGN.md sentence or table row, or the work-order sentence, quoted exactly>" (<§n.n or the work order's step>)
Shows it: <the command or script you ran, in full, and what it printed>, or "not run:" with the exact input, the required result and the result the code gives
Why it matters: <the consequence>
Suggested fix: <short>
```

Severity:

- **P0:** a malformed rules file passes `validate`, or a valid one is rejected; the CLI or a script can exit with a code other than 0, 1 or 3, or report PASS when the case failed.
- **P1:** a wrong line, message, order or exit code for a case DESIGN.md or the work order fixes exactly; a crash or stack trace on some input; a script that fails on macOS or on Linux; an invalid case whose file holds a second defect or the wrong one.
- **P2:** a test or `.expected` file that pins wrong behaviour; behaviour that neither DESIGN.md nor the work order fixes and that a caller would trip on.
- **P3:** a comment, name or message that misleads without changing a result.

Then a section **Questions**: anything in DESIGN.md or the work order that reads two ways, with the sentence quoted. A question is worth as much as a defect.

End with **Where I looked and what I ran**: each file you read; each command you ran, with its exit code and last line; each command you wanted to run but could not, and why. List what you checked and found sound, so a reader can tell coverage from silence.
