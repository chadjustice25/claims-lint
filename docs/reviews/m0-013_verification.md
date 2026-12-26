# Verification: independent review of work order 013, fixes to how the loader reads non-string keys (milestone M0)

Checked on 2026-12-17 against `000a4e7` (branch `task/013-key-fixes`, two commits on `d5b2ba2`), Node 24.22.3. Checker: Claude Opus 5.5 (the writer's vendor, Anthropic), working from the brief `m0-013_BRIEF.md`.

## The review

Scoped runs from one brief, in the worker's worktree at `000a4e7`, not in the main checkout. Each was agy 1.6.0, model `gemini-4-carbon-high` (Google, Gemini 4 Carbon, high effort), headless (`-p`), with `--sandbox` and a one-run command allow-list (`--settings`). The worktree's `git status` was empty after each run, and `HEAD` had not moved.

| Saved reply | Scope | Result | Time | Tokens: input + output + thinking (cache reads) |
|---|---|---|---|---|
| `m0-013_gemini-4-carbon-high_A.md` | A: the loader (`src/rules/load.ts`) | 7 findings, 3 questions | about 25 min | 298,385 + 96,492 + 69,243 (6,839,544) |
| `m0-013_gemini-4-carbon-high_B.md` | B: the validator and the two new DESIGN.md passages | 5 findings, 5 questions | about 35 min | 288,490 + 128,167 + 100,288 (4,377,071) |

Both replies are saved unchanged; neither has absolute paths. Scope B ran at 18:45, after Gemini's five-hour limit reset, with the commit list and the full `git diff d5b2ba2 000a4e7` in its prompt.

Runs that failed before these, none of which produced a reply:

- Two scope A runs at 14:31 and 14:34 stopped after 16 seconds (about 22K tokens each). agy 1.6.0 refuses, in a headless run, any command that is not on an allow-list, and ends the turn; the November review ran before agy made that change. The allow-list was added for the next run.
- One scope B run at 15:20 stopped after 5 minutes (173,668 tokens), when agy refused `env HOME=... node node_modules/vitest/vitest.mjs ...`. agy's `--sandbox` cannot write inside the checkout, so `npm run build`, `npm run check` and `npm test` fail there with EPERM, and the reviewer was working around that. The next run's prompt gives it the maintainer's results instead (below) and asks for variables to be set inside a script.
- One scope B run at 18:41 stopped after 3 minutes (123,900 tokens), when agy refused to let it read the worktree's `.git` file: git cannot reach the repository from inside agy's sandbox, so the reviewer looked for it. The next run's prompt carried `git log` and `git diff` of the change and said not to use git.

In all, the failed runs used about 340K tokens and the two replies about 812K, without cache reads.

The reviewer could not run git (the worktree's `.git` directory lies outside its sandbox), the build or the tests. I ran them outside its sandbox at `000a4e7`: `npm run check` passed (typecheck, 183 of 183 tests in 8 files), and `dist/` is identical, apart from source maps, to `tsc` output from a clean `git archive 000a4e7`, so the reviewer's `node dist/cli.js` runs used the code under review.

## How I checked

- **Scripts.** Every reproduction in both replies, taken out unchanged into one runner and run against `000a4e7`'s `dist/`. My only change was giving `mktemp -d` an explicit folder (the system `mktemp -d` ignores `TMPDIR` under my sandbox). A-F1's `sed` writes `\n` in a replacement, which BSD `sed` does not expand; I also ran it with the newlines written out, and both give the same result.
- **Pre-existing or not.** `git archive d5b2ba2` into a temporary folder with `node_modules` linked, built there, and every reproduction rerun against that build.
- For A-F1, I also loaded the file with both versions' `loadRulesFile` to see what each makes of `!!omap`.

Every reproduction printed what the replies report for `000a4e7`; no finding is wrong as stated. **Six of the twelve are new in 013, in whole or in part** (A-F2, A-F3, A-F7, B-F1, B-F2, B-F3), and two more (B-F4, B-F5) are about the §1.1 paragraph written for 013 in `d5b2ba2`. The reviewer's "already there before?" column is wrong for A-F1: `d5b2ba2` passes the same file. I lowered the severities: only A-F2 lets an invalid file pass that failed before; every other new finding still exits 3, with wrong or extra text, or (A-F3) an internal error in place of V02. Each needs a key or value that no rules file needs: an alias as a key, an alias inside a list key, a mapping with a non-string key as a field's value or a selector, or a top-level key named `rules[0]`.

## The findings, scope A

| ID | Claim (short) | Reviewer | New in 013? | Severity after check |
|---|---|---|---|---|
| A-F2 | An alias used as a key (`*n : x`, `? *t`) whose anchor holds a number, list or mapping is dropped without a word, so the file passes | P0, new | **Yes.** `d5b2ba2` reports both as V02 (the first at line 1); `000a4e7` exits 0 with PASS | **P1.** A regression: the work order left alias keys out of scope so their behaviour would not change. It needs an alias as a key, which no rules file needs |
| A-F3 | A list key holding an alias to an anchor defined outside that key (`? [*x]`), or a `!!binary` scalar inside a list key, crashes the loader: `internal error: Unresolved alias ...` / `Tag not resolved for Buffer value` | P1, new | **Yes.** `d5b2ba2` reports V02 for each key (at line 1); `000a4e7` exits 3 with only the internal error, hiding every other error in the file | **P2.** Still exit 3, but §1.1's V02 and the file's other errors are lost; cause: `keyName` stringifies the key in a fresh `Document` |
| A-F1 | `!!omap` in place of a mapping: non-string keys inside it vanish and the file passes | P0, new | **No.** `d5b2ba2` also exits 0: it loads `ledger: !!omap` as a `Map`, and `validate` passes it. `000a4e7` turns it into a plain object and drops the non-string keys | **P2.** An invalid file passes, before and after 013; it needs an explicit YAML 1.1 tag |
| A-F7 | A comment on or inside a list key is printed as part of the key: `"[ a, b ] # c"`, `"# d [ a, b ]"`, `"[ a, # e b ]"` | P2, new | **Partly.** The comment after or before the key is new; the comment inside it was printed by `d5b2ba2` too (as `"[\n  a, # e\n  b\n]"`, at line 1) | **P3.** Wrong text in a message; the line and the code are right |
| A-F4 | `!!merge <<: { a: 1 }` reports `<<` as V02 at its line but still merges `a`, reported at line 1; `!!merge <<: 1` is a line-1 YAML error | P1, old | **No.** `d5b2ba2` merges `a` too, without the V02 for `<<`; 013 improved it | **P3.** Needs the explicit `!!merge` tag; the untagged `<<` works as §1.1 says |
| A-F5 | A tagged or anchored scalar key is not printed as written: `!!int "1"` prints `"1"`, `!!null ""` prints `""` | P1, old | **No.** `d5b2ba2` printed these at line 1, and `&k 0x10` as `16`; 013 gives the right lines and prints `0x10` | **P3.** Only with explicit tags. The second script (`!!int "1"` under `source.hashes`, with a column named `"1"`) is right by §1.1, since `!!int "1"` is a number; the message just looks contradictory because of the printing. `d5b2ba2` passed that file |
| A-F6 | A duplicate key inside a `!!pairs` key prints `duplicate key """`; an empty key duplicated with spaces prints `duplicate key ":"` | P1, old | **No.** `d5b2ba2` prints the same | **P3.** Exotic input; the line and the code are right |

### Reply A's three questions, for Chad

1. **Quoted keys with an explicit tag** (`!!int "1"`): §1.1 says "Quoting a key makes it a string", but the core schema reads `!!int "1"` as a number, and the code calls it non-string. Should §1.1 say "an untagged quoted key"?
2. **YAML 1.1 tags** (`!!omap`, `!!pairs`, `!!set`, `!!binary`, `!!timestamp`, `!!merge`): the parser still resolves them under the 1.2 core schema unless `resolveKnownTags: false` is set. Reject them as unknown tags (V20, as `!nope` is)? That one option would remove A-F1, A-F4, the `!!binary` half of A-F3 and the `!!pairs` half of A-F6.
3. **An empty key** (`: x`) and a quoted empty key (`"": x`) both print `unknown key ""`. Intended?

## The findings, scope B

| ID | Claim (short) | Reviewer | New in 013? | Severity after check |
|---|---|---|---|---|
| B-F1 | A field value that is, or holds, a mapping with a non-string key prints without it: `invalid hash_columns "[{}]"`, `invalid message "{}"` | P1, new | **Yes.** `d5b2ba2` prints `[{"1":"Status"}]` and `{"1":"m"}`, as §1.7 says (the value as YAML reads it) | **P3.** Code and line right; the message hides the value. Cause: 013 drops non-string pairs from the whole converted value, not only from the mappings the validator checks |
| B-F2 | A `lines` selector mapping without `section`: its non-string keys vanish, so `{ 1.0: "a" }` prints `unknown selector "{}"` and `{ x: "a", 1.0: "b" }` prints `"x"` | P1, new | **Yes.** `d5b2ba2` prints `"1"` and `"1, x"` | **P3.** Still V19 at the right line. What it should print is reply B's first question |
| B-F3 | A top-level key literally named `"rules[0]"` holding a non-string key gives an extra V02 blamed on `JD-001`, because non-string keys are looked up by a dotted path string | P1, new | **Yes.** `d5b2ba2` gives only the V02 for `"rules[0]"` | **P3.** Needs a key named like a path. The same lookup is what §1.7 already admits for string keys |
| B-F4 | §1.1's new sentence "V02 at its own line, in any mapping" is not true as written: through an alias the line is the alias's (as §1.1's alias rule says), and no V02 is given under `source.hashes` when `hash_columns` is invalid (as §1.7 says) | P2, old | Text written for 013 (`d5b2ba2`); the code follows the other two rules | **P3.** Design text. Wording: "in any mapping that is checked, at its own line or, through an alias, at the alias's line" |
| B-F5 | §1.1 says quoting makes a key a string, and that keys print as written on one line: not so for `!!float "1.0"` (prints `1.0`) or a block list key with a comment (`[ a, # c b ]`) | P2, old | Text written for 013 (`d5b2ba2`); same cases as A-F5 and A-F7 | **P3.** Design text; settles with reply A's question 1 |

What scope B checked and found sound: a non-string key in each of the 18 kinds of mapping the validator checks gives one V02 at its line, with the right label, and none inside a part that is already invalid; 238 combinations of `hash_columns` and `source.hashes` give the codes, lines and order of §1.7 and step 3; the returned `hashes` keep column names such as `__proto__` as their own properties; and none of the 11 new tests in `fixes.test.ts` pins wrong behaviour.

### Reply B's five questions, for Chad

1. **A `lines` selector mapping without `section` that has non-string keys** (B-F2): print them in V19's key list (as written, `1.0`, or as read, `1`), give V02 for them, or both?
2. **Non-string keys under `source.hashes` when `hash_columns` is invalid:** stay silent, as §1.7 says for every key there? (The code does; B-F4's wording would make it explicit.)
3. **`drift` (§7.1, milestone M2) and `hash_columns: [Status, status]`:** §1.7 now calls these two columns, but §7.1 case-folds ledger headers, so both would match one header. To settle before M2.
4. **An alias used as a key (`? *k`):** print `*k` or the value it names? (Also A-F2.)
5. **`schema/rules.v1.json`** does not yet say that `hash_columns` entries are non-blank and listed once, as §1.7 now does. Mirror it? (013 was not allowed to change that file.)

## Summary for the decision

- **Regressions 013 brings:** A-F2 (an alias used as a key now passes; before, V02), A-F3 (an alias or `!!binary` in a list key: internal error instead of V02), and four message texts (A-F7, B-F1, B-F2, B-F3). All need input no rules file needs.
- **Old defects that remain:** A-F1, A-F4, A-F5 and A-F6, all needing an explicit YAML 1.1 tag (`!!omap`, `!!merge`, `!!int`, `!!pairs`). Rejecting those tags (reply A's question 2) would remove most of them at once.
- **Design text to correct:** B-F4 and B-F5, in the §1.1 paragraph written for 013.
- **What 013 was asked to fix holds:** both reviewers reran 012's reproductions and found the results 013's work order requires; 183 tests and 16 invalid cases pass.
