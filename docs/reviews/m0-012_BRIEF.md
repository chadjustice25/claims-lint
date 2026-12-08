# Review brief: claims-lint work order 012, fixes to the rules-file loader and validator (milestone M0)

You are reviewing one change to a TypeScript command-line tool. You have no conversation history and need none: everything is in this repository. Your job is to find what is wrong, not to praise or summarise. A review that finds nothing has failed unless it shows where it looked and what it ran.

**The first line of your prompt names your scope: A or B. Do that scope only.** The other scope is another reviewer's.

## What claims-lint is, in two sentences

claims-lint (Node 24, no model calls, no network) checks any text that makes claims against literal rules kept in a YAML rules file, and reports each finding with a fixed exit code: 0 PASS, 1 FAIL, 3 ERROR. So far the rules-file loader (`src/rules/load.ts`), rules validation (`src/rules/validate.ts`, the V-codes of DESIGN.md §1.7), the `validate` command and the CLI's exit-code handling exist; nothing yet reads the text to be checked.

## What you are looking at

Your working directory is a checkout of branch `task/012-loader-fixes` at commit `3b8c5d4`. It is one commit on top of `30e3c5b`, made by a worker from the work order `docs/tasks/012-loader-fixes.md`. It fixes three defects an earlier review found (`docs/reviews/m0-004_verification.md`, findings A-F1, A-F4 and A-F5): a character YAML forbids now gives V20, an invalid ledger setting no longer changes which hash columns are checked, and a key that is a list or a map is reported at its own line with nothing written to stderr. It also gives one slow CLI test a longer time limit. No one outside the vendor that wrote it has seen it.

The whole change: `git diff 30e3c5b 3b8c5d4`. `docs/DESIGN.md` is the only design document, and the work order is the brief the worker had. Where the code and DESIGN.md or the work order disagree, that is a finding.

## Scope A: the loader (`src/rules/load.ts`)

Read: `docs/tasks/012-loader-fixes.md`, above all "Build" steps 1 and 3; `docs/DESIGN.md` §1.1, §1.7 (the V02, V16 and V20 rows and the paragraph under the V-code table) and §5.1 ("All output goes to stdout"); the reviewer's findings A-F1 and A-F5 in `docs/reviews/m0-004_gpt-6.2-astra_A.md`; then `src/rules/load.ts` in full and the tests the change added to `tests/unit/load/load.test.ts`, `tests/unit/validate/fixes.test.ts` and `tests/cli/validate.test.ts`.

Look for:

1. **Forbidden characters against step 1.** Every character the step lists, at the start, middle and end of a file, in a comment, a key, a plain, quoted and block scalar; several on one line and on several lines; a file holding one and also a YAML syntax error; the BOM, CR and CRLF handling that runs before the check (is each line number the line a person sees in an editor?). Characters the step allows (tab, U+0085, U+00A0, U+FEFF after the start, characters above U+FFFF) must not be rejected. The message must name the first forbidden character on the line in four uppercase hex digits.
2. **Keys that are not scalars, against step 3.** A list key and a map key at the top level, inside a rule, inside a nested mapping, inside a flow mapping (`{? [a]: 1}`), on the same line as their value and on the line before it, more than one in a file. For each: the line, the message, and that stderr stays empty, also when you run `node dist/cli.js validate --rules FILE 2>err` and read `err`. Say whether any other input still makes the YAML library write a warning to stderr. Already known, so do not report it again: a list key holding a quoted string, such as `? [1, "x y"]`, is still reported at line 1, because the name `walk` gives the key differs from the one `toJS` gives it. Do look for other keys that end up at the wrong line the same way, and say what one name would serve both.
3. **Anything the change broke in the loader**: aliases and anchors (`walk` follows an alias and records its nodes at the alias's line), duplicate keys (V16), the line given for an unclosed quote, unreadable files (NSZ-01), and the full error list for the 16 cases under `tests/invalid/` (`scripts/expect-all.sh tests/invalid` must still pass).
4. **Expected values in the new tests that DESIGN.md or the work order contradicts**, so that a test pins wrong behaviour. Check the expected values only; do not hunt for code changes that the tests would miss.

## Scope B: the validator (`src/rules/validate.ts`) and the slow test

Read: `docs/tasks/012-loader-fixes.md`, above all "Build" steps 2 and 4; `docs/DESIGN.md` §1.4 to §1.7, above all the `ledger` and `source` fields, the V02 and V10 rows and the paragraph under the V-code table ("A part that is itself invalid is not checked further, and neither is anything that depends on it"); the reviewer's finding A-F4 in `docs/reviews/m0-004_gpt-6.2-astra_A.md`; then the `ledger` block and `sourceAt` in `src/rules/validate.ts`, the tests the change added to `tests/unit/validate/`, and `tests/cli/expect.test.ts`.

Look for:

1. **Hash columns against step 2.** `ledger` absent; `ledger` with each field valid and invalid in turn (`path`, `key_column`, `hash_columns`), alone and together; `hash_columns` empty, not a list, holding a blank or a non-string, holding a duplicate; a rule whose `hashes` is absent, empty, not a mapping, missing a column, holding an extra key. For each: every error, its line, its message, and whether a V10 or V02 appears that depends on a part already reported invalid, or one that should appear is missing.
2. **Anything the change broke in validation**: the full error lists the existing tests in `tests/unit/validate/` assert, and any other use of the parsed `ledger` value in `validate.ts`.
3. **The slow test** (step 4): the one test given a 30000 ms limit, and nothing else in `tests/cli/expect.test.ts` changed. Run `npx vitest run tests/cli/expect.test.ts` several times and report the time of that test. Say whether any other test in the suite runs close to vitest's 5000 ms default.
4. **Expected values in the new tests that DESIGN.md or the work order contradicts**, so that a test pins wrong behaviour. Check the expected values only; do not hunt for code changes that the tests would miss.

## Rules

- Change no file in the checkout. Do not edit, create, delete, commit, push, stash or check out anything there; run no `git` command that writes (read-only ones such as `git diff`, `git show`, `git log` and `git rev-parse` are fine). Do not run `npm install` or `npm ci`; `node_modules` is already installed.
- You may run `npm run check`, `npm test` and `npm run build` (they write only `dist/`, which git ignores), `node dist/cli.js` with any arguments and environment, and the two scripts in `scripts/` with any arguments. Use Node 24 (`.nvmrc`); if `node -v` prints another major version, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` for each command.
- Put any file you write (rules files, folders of cases) in a folder made by `mktemp -d`, outside the checkout. Put the whole command or script in the finding, so a reader can rerun it. To write a byte a shell cannot type, use `printf '\001'` and the like, and say which bytes the file holds.
- If you could not run something, give the exact input, the result DESIGN.md or the work order requires and the result the code gives, traced to the lines that produce it, and mark the finding **not run**.
- Any example rules, terms or text you write use only the invented names DESIGN.md §9.3 lists: Jane Doe, Larkspur Analytics, Quillon Talent, Wrenfield Labs and the AQ-2, with rule IDs starting `JD-` or `WL-`. Language names and single letters are not names. No other names of people, companies or products.

## Output

Reply with Markdown only; write no file. Start with one line giving your scope and the commit you reviewed (`git rev-parse HEAD`), and one line listing the files you read.

Then a section **Summary for the maintainer**: a table in plain words, one row per finding, with these columns: the finding's ID; what is wrong, in one short sentence a non-programmer can follow; how bad (P0 to P3, as below); where it is (code, tests, or design text); and whether it was already there before this change (yes or no).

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

- **P0:** a malformed rules file passes `validate`, or a valid one is rejected; the CLI can exit with a code other than 0, 1 or 3.
- **P1:** a wrong line, message, order or exit code for a case DESIGN.md or the work order fixes exactly; an error reported for a part that depends on one already reported invalid; anything written to stderr; a crash or stack trace on some input.
- **P2:** a test that pins wrong behaviour; behaviour that neither DESIGN.md nor the work order fixes and that a user would trip on.
- **P3:** a comment, name or message that misleads without changing a result.

Then a section **Questions**: anything in DESIGN.md or the work order that reads two ways, with the sentence quoted. A question is worth as much as a defect.

End with **Where I looked and what I ran**: each file you read; each command you ran, with its exit code and last line; each command you wanted to run but could not, and why. List what you checked and found sound, so a reader can tell coverage from silence.
