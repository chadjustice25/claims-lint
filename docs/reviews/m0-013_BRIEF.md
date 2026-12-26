# Review brief: claims-lint work order 013, keys that are not strings and hash columns (milestone M0)

You are reviewing one change to a TypeScript command-line tool. You have no conversation history and need none: everything is in this repository. Your job is to find what is wrong, not to praise or summarise. A review that finds nothing has failed unless it shows where it looked and what it ran.

**The first line of your prompt names your scope: A or B. Do that scope only.** The other scope is another reviewer's.

## What claims-lint is, in two sentences

claims-lint (Node 24, no model calls, no network) checks any text that makes claims against literal rules kept in a YAML rules file, and reports each finding with a fixed exit code: 0 PASS, 1 FAIL, 3 ERROR. So far the rules-file loader (`src/rules/load.ts`), rules validation (`src/rules/validate.ts`, the V-codes of DESIGN.md §1.7), the `validate` command and the CLI's exit-code handling exist; nothing yet reads the text to be checked.

## What you are looking at

Your working directory is a checkout of branch `task/013-key-fixes` at commit `000a4e7`. It is two commits on top of `d5b2ba2`, made by a worker from the work order `docs/tasks/013-key-fixes.md`. They fix seven defects an earlier review found (`docs/reviews/m0-012_verification.md`):

- a mapping key that is not a string (a list, a mapping, or a plain `null`, `~`, `TRUE`, `0x10`, `1.0`) is now an unknown key (V02) at its own line, printed as the file writes it, and never matches a known key or a hash column;
- nothing reaches stderr while loading;
- a duplicate key inside a key is named by its key;
- a name listed twice in `ledger.hash_columns` makes the list invalid (V03);
- a hash column called `__proto__` keeps its hash in the result.

The first commit (`13d0907`) removed the non-string pairs from the parsed document before converting it, which broke an alias pointing at an anchor set under such a key. The second commit (`000a4e7`) converts the unchanged document once, with `toJS({ mapAsMap: true })`, and builds plain objects from string keys only. That regression and its fix are known; check the fix, not the first commit.

Commit `d5b2ba2` also added two passages to `docs/DESIGN.md`: the §1.1 bullet that starts "Every key is a string", and the §1.7 bullet that starts "**`ledger.hash_columns`**". The person who wrote the work order also wrote these two passages. Check that they say what the code does, and that they don't contradict the rest of DESIGN.md.

The whole change: `git diff d5b2ba2 000a4e7`. `docs/DESIGN.md` is the only design document, and the work order is the brief the worker had. Where the code and DESIGN.md or the work order disagree, that is a finding.

## Scope A: the loader (`src/rules/load.ts`)

Read: `docs/tasks/013-key-fixes.md`, above all "Build" steps 1 and 2; `docs/DESIGN.md` §1.1 (all of it, including the alias bullet), §1.7 (the V02, V16 and V20 rows and the paragraph under the V-code table) and §5.1 ("All output goes to stdout"); findings A-F1 to A-F5 in `docs/reviews/m0-012_gpt-6.2-astra_A.md`; then `src/rules/load.ts` in full and the tests the change added to `tests/unit/load/load.test.ts`, `tests/unit/validate/fixes.test.ts` and `tests/cli/validate.test.ts`.

Look for:

1. **Which keys count as strings.** Plain, single- and double-quoted keys; keys the core schema reads as null, a boolean, an integer (decimal, octal `0o`, hex `0x`), a float (`1.0`, `.inf`, `.nan`, `1e3`); an empty key (`? ` alone, or `: x`); a key with an explicit tag (`!!str 1`, `!!int "1"`); the merge key `<<`. For each, at the top level and inside a rule: is it V02 or a known key, at which line, and is its printed name the text the file holds?
2. **The converted value against the document.** The loader now converts once with `mapAsMap` and builds plain objects itself. Is the result the same as before for every file without a non-string key: the two example files in `examples/`, the 16 cases under `tests/invalid/` (`scripts/expect-all.sh tests/invalid` must still pass), anchors and aliases (an alias used several times, an alias inside a list, an alias to a scalar), and a key named `__proto__`, `constructor` or `toString`? Is a value that two aliases share still correct when one of them sits under a non-string key?
3. **Lines and names of non-string keys** in every place: the top level, a rule, a nested mapping, a flow mapping (`{? [a]: 1}`), a list or mapping key nested inside another key, inside a value an alias names (§1.1: reported at the alias's line), several in one mapping, two equal ones. For each: the line, the message, and that stderr stays empty when you run `node dist/cli.js validate --rules FILE 2>err` and read `err`.
4. **The duplicate-key search** (step 2): a duplicate inside a key, inside a key inside a key, and inside a value, each named by its own key and at its own line.
5. **Expected values in the new tests that DESIGN.md or the work order contradicts**, so that a test pins wrong behaviour. Check the expected values only; do not hunt for code changes that the tests would miss.

## Scope B: the validator (`src/rules/validate.ts`) and the design text

Read: `docs/tasks/013-key-fixes.md`, above all "Build" steps 1, 3 and 4; `docs/DESIGN.md` §1.1, §1.2 (the `ledger` row), §1.5 (the `source` kinds), §1.7 (the V02, V03 and V10 rows, the paragraph under the V-code table, and the bullets "V02's label", "`regex` under `source.hashes`" and "`ledger.hash_columns`"); findings B-F1 and B-F2 in `docs/reviews/m0-012_gpt-6.2-astra_B.md`; then `checkKeys`, `sourceAt` and the `ledger` and hash-column blocks in `src/rules/validate.ts`, and the tests the change added to `tests/unit/validate/fixes.test.ts`.

Look for:

1. **Where non-string keys are reported.** Every mapping whose keys the validator checks: the top level, `ledger`, `defaults`, a rule, `source`, `source.hashes`, `near`, `approved`, `lines` and its selectors, `fixtures` and each fixture, `allow` entries, `known_limits` entries. In each, does a non-string key give exactly one V02 with the right label (§1.7 "V02's label") and line? Is any non-string key dropped without an error, or reported twice? Is one reported inside a part that is already reported invalid, against the paragraph under the V-code table?
2. **Hash columns against step 3 and the new §1.7 bullet.** `hash_columns` absent, empty, not a list, holding a blank, a non-string, a repeat, names that differ only in case; together with a rule whose `hashes` is absent, empty, not a mapping, missing a column, holding an extra key, holding a non-string key. For each: every error, its line and message, and whether a V10 or V02 appears that depends on a list already reported invalid.
3. **The returned hashes** (step 4): a column named `__proto__`, `constructor`, `hasOwnProperty`; is every listed column an own property of the result, with its exact value?
4. **The two new DESIGN.md passages against the code and the rest of DESIGN.md.** Each sentence in the §1.1 bullet "Every key is a string" and the §1.7 bullet "`ledger.hash_columns`": does the code do what it says, for every example it gives? Does either contradict another sentence in DESIGN.md (for example the V03 bullet, which says values print "as YAML reads it", or the alias bullet in §1.1)? Does either leave a case open that a user would meet?
5. **Expected values in the new tests that DESIGN.md or the work order contradicts**, so that a test pins wrong behaviour. Check the expected values only; do not hunt for code changes that the tests would miss.

## Rules

- Change no file in the checkout. Do not edit, create, delete, commit, push, stash or check out anything there; run no `git` command that writes (read-only ones such as `git diff`, `git show`, `git log` and `git rev-parse` are fine). Do not run `npm install` or `npm ci`; `node_modules` is already installed.
- You may run `npm run check`, `npm test` and `npm run build` (they write only `dist/`, which git ignores), `node dist/cli.js` with any arguments and environment, and the two scripts in `scripts/` with any arguments. Use Node 24 (`.nvmrc`); if `node -v` prints another major version, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` for each command.
- Put any file you write (rules files, folders of cases) in a folder made by `mktemp -d`, outside the checkout. Put the whole command or script in the finding, so a reader can rerun it. A valid file to start from is `examples/jane-doe/rules.yaml` (178 lines); append your keys after its last line.
- If you could not run something, give the exact input, the result DESIGN.md or the work order requires and the result the code gives, traced to the lines that produce it, and mark the finding **not run**.
- Any example rules, terms or text you write use only the invented names DESIGN.md §9.3 lists: Jane Doe, Larkspur Analytics, Quillon Talent, Wrenfield Labs and the AQ-2, with rule IDs starting `JD-` or `WL-`. Language names and single letters are not names. No other names of people, companies or products.
- **Write every file path relative to the repository root**, such as `src/rules/load.ts:240`. Never write an absolute path or a `file://` link: this reply is published.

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
- **P2:** a test that pins wrong behaviour; a DESIGN.md sentence the code does not follow; behaviour that neither DESIGN.md nor the work order fixes and that a user would trip on.
- **P3:** a comment, name or message that misleads without changing a result.

Then a section **Questions**: anything in DESIGN.md or the work order that reads two ways, with the sentence quoted. A question is worth as much as a defect.

End with **Where I looked and what I ran**: each file you read; each command you ran, with its exit code and last line; each command you wanted to run but could not, and why. List what you checked and found sound, so a reader can tell coverage from silence.
