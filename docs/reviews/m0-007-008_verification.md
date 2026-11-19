# Verification: independent review of work orders 007 and 008, before merge (milestone M0)

Checked on 2026-11-18 against `7ad2e95` (branch `task/008-test-hardening`; 007 is `67dc209`), Node 24.22.3. Checker: Claude Fable 5.2 (the writer's vendor, Anthropic), working from the brief `m0-007-008_BRIEF.md`.

## The review

Two scoped runs from one brief, one after the other, in a checkout at `7ad2e95`. Each was Codex CLI 0.169.0 with `--sandbox workspace-write`, model `gpt-6-astra` (OpenAI), high effort requested. The run files do not record the effort, so it is not confirmed. `git status` was clean and `HEAD` unchanged after both runs.

| Saved reply | Scope | Result | Time | Tokens: input (of which cache reads) + output |
|---|---|---|---|---|
| `m0-007-008_gpt-6-astra_A.md` | A: work order 007, the code, its tests, and the new §1.7 text against the code | 5 findings, 4 questions | 483 s | 1,273,380 (1,193,728) + 16,644 |
| `m0-007-008_gpt-6-astra_B.md` | B: work order 008, the strengthened tests | 5 findings, 2 questions | 466 s | 1,243,999 (1,161,088) + 15,096 |

Each saved file is the run's last message with one note added at the top; neither contains a link or path into the maintainer's checkout, so nothing was replaced. Without cache reads the two runs used 194,303 tokens, 0.78 times the estimate's 250,000 floor. With cache reads they used 2,549,119. The review of 001 to 003 was counted without cache reads.

Unlike 001 to 003, this review ran before 008 merged and before either order was pushed. Findings are scored against the commits that first passed the gate: `67dc209` (007) and `7ad2e95` (008).

## How I checked

- **Scripts.** I took every `sh` and `bash` block out of the replies unchanged and ran it from the root of the checkout at `7ad2e95`, after `npm run build`. The only change was to my environment: a `mktemp` wrapper earlier on `PATH`, because the system `mktemp -d` ignores `TMPDIR` under my sandbox.
- **Mutations.** Every mutation the replies name ran in a throwaway copy, through the reviewer's own scripts. All of them type-check. Unmutated, the copy passes 83 of 83 tests.
- **Quotations.** Each `Breaks:` sentence is in DESIGN.md or the work order it cites.

## Verdicts

Class is one of `code` (the code departs from DESIGN.md or the order), `test-weakness` (the tests stay green on wrong code), `brief-gap` (the work order is wrong or silent where DESIGN.md is clear) and `spec-gap` (DESIGN.md is wrong, silent or reads two ways).

| ID | Claim (short) | Reviewer | Verdict | Severity after check | Class | From |
|---|---|---|---|---|---|---|
| A-F1 | a fixture `count` above 9007199254740991 is rejected, and §1.7 says "1 or more" | P0 | **confirmed**; the new §1.7 sentence is too wide | P3 | spec-gap | 003's code, `90c545f`'s text |
| A-F2 | an unknown key inside a `lines` selector mapping is V19, not the V02 that §1.7 promises "at any depth" | P1 | **confirmed**; the new §1.7 sentence is wrong for this one place | P1 | spec-gap | 003's code, `90c545f`'s text |
| A-F3 | the folding tests pass with UTF-16 splitting and with an unescaped regular expression | P2 | **confirmed** | P2 | test-weakness | 007 |
| A-F4 | the allow-id tests cannot tell the entry's line from its id's line | P2 | **confirmed** | P2 | test-weakness | 007 |
| A-F5 | the V08 tests pass when the "once" flag is shared by every rule in the file | P2 | **confirmed** | P2 | test-weakness | 007 |
| B-F1 | a missing `must_fail` key (with `must_pass` present) has no test | P2 | **confirmed** | P2 | test-weakness | 008 |
| B-F2 | replacing the validator's sort test removed the only check that line outranks code | P2 | **confirmed**; the order told the worker to replace it | P2 | test-weakness, from a brief-gap | 008's order |
| B-F3 | the schema test misses a deleted `enum`, an added `const`, the schema `const` and the limit `pattern` | P2 | **confirmed**; the deleted enum is inside the order's step 4, the other three are outside it | P2 and P3 | test-weakness | 008 |
| B-F4 | the loader's sort tests pass when line numbers are compared as text | P2 | **confirmed** | P2 | test-weakness | 008's order |
| B-F5 | rule lines are asserted only for approved rules | P2 | **confirmed** | P2 | test-weakness | 008's order |

No finding is wrong as stated, and none shows the validator accepting a malformed file or rejecting a realistic valid one.

### A-F1: `count` has an upper bound the design does not state. Confirmed, P3

- Ran the script unchanged. It printed `V14 … JD-001: count out of range` at line 14 for `count: 9007199254740992`, as reported.
- Code: `intField(em, "count", label, 1, Number.MAX_SAFE_INTEGER)` in `fixturesAt`. The bound is from work order 003; 007 did not touch it.
- The sentence it breaks, "A fixture's `count` must be a whole number, 1 or more", was added by `90c545f` from the code as built and left the bound out.
- Severity: P0 on the brief's literal scale ("a valid one is rejected"). In practice no fixture expects nine quadrillion findings, and above that number a YAML reader can no longer tell neighbouring whole numbers apart, so the bound is sound. P3: the text should state it.

### A-F2: a selector mapping's unknown key is V19, not V02. Confirmed, P1

- Ran the script unchanged. It printed one V19 at line 12, `invalid lines filter: unknown selector "section, x"`, and no V02.
- Code: `selectorsAt` never calls `checkKeys`; any mapping that is not exactly `{ section: ... }` is one V19 naming its keys. This is 003's behaviour.
- The sentence it breaks, "An unknown key anywhere inside a rule, at any depth, is `in <that rule's id>`", was added by `90c545f`. I had probed one nested level (`near`) and generalised.
- The V19 row of the detail table already covers this case ("a selector other than `dated`, `top_block` or `{ section: ... }`"), so the two statements overlap. Either the text gets an exception or the code gets a V02; that is the maintainer's choice.

### A-F3: folding tests. Confirmed, P2

- Both mutations survive, 83 of 83: `Array.from` → `split("")`, and the `\u{…}` escape → the raw character.
- The code as written is right on the cases they would break. I ran it on four: `𐐀` with `𐐨` is valid; `.` with `a`, and `[` with `]`, are V13; `[` with `[` is valid.

### A-F4: allow-id line. Confirmed, P2

- Both mutations survive, 83 of 83: the duplicate error and the prefix error reported at the entry's line instead of the id's line. Every fixture puts `id` first in its entry, so the two lines are the same.

### A-F5: V08 flag scope. Confirmed, P2

- The mutation survives, 83 of 83: with one flag for the whole file, a second rule's empty fixtures would go unreported. Every V08 test has one rule.

### B-F1: missing `must_fail` key. Confirmed, P2

- The mutation survives, 83 of 83: skip the check when `must_fail` is absent and `must_pass` is present. With it, a rule with no `must_fail` validates.
- 008's step 6 tested the empty list only, which is what the earlier review's T-F7 named.

### B-F2: line outranks code. Confirmed, P2

- Both mutations survive, 83 of 83: no sorting between different lines, and sorting a two-error list by code alone.
- With the test file as it was at `67dc209`, the second mutation fails 1 test. So 008 removed a check the suite had, under a misleading name.
- Cause: 008's step 1 says "Replace it". It should have said to add the same-line case and keep the other under a true name.

### B-F3: schema test. Confirmed, P2 and P3

- All four mutations survive, 83 of 83.
- A deleted `enum` passes because the test only requires "more than 10" enums; there are 14. That is inside step 4's intent (P2).
- An added `const`, the schema-id `const` and the limit `pattern` are outside what step 4 asked for (P3), as the reviewer says.

### B-F4: lexical line order. Confirmed, P2

- The mutation survives, 83 of 83. The out-of-order case uses lines 1 and 3, which sort the same as text and as numbers. The input came from 008's step 2.

### B-F5: lines of rules that are not approved. Confirmed, P2

- The mutation survives, 83 of 83: `line` is right only when `status` is `approved`. Both example files hold approved rules only. The lines came from 008's step 3.

## Questions

| # | Question | Answer after check |
|---|---|---|
| A-Q1 | 007 says "Each new test fails on the code as it was before your change", but 6 of 14 new tests are controls that pass on the old code | The order's wording was too strict. The controls are right to keep. A brief-gap in 007's "Done when" |
| A-Q2 | Does V19 replace or accompany V02 inside a selector mapping? | Same point as A-F2. Needs one sentence in §1.7 |
| A-Q3 | What does `<selector>` print for a mapping? | As built: the mapping's keys joined by `, `, or `{}` when it has none. §1.7's detail table should say so |
| A-Q4 | Which detail covers an allow field that is present but of the wrong type? | As built: `missing "<key>"` for an `id`, `reason` or `fixture` that is not a non-blank string, and for `terms` that is not a non-empty list. The table says "missing or blank"; it should add "or not a string" |
| B-Q1 | What order when line and code both tie? | Not stated. As built: the order in which the validator found them. To decide, or to leave unstated |
| B-Q2 | Is `--version`'s `1.1.0` the literal or the package version? | §5.1 shows the current version as an example; the test pins both, so nothing changes today |

## What the gate and the single worker missed

On the two first gate-passed commits, an independent review found 8 test weaknesses (3 in 007, 5 in 008) and no defect in the changed code. It also found 2 places where the §1.7 text added in `90c545f` does not describe the code, and 2 where the work orders themselves caused the gap (B-F2, A-Q1). Three of 008's five weaknesses (B-F2, B-F4, B-F5) trace to inputs the work order gave the worker.

## Proposed follow-up

Nothing is fixed. In order of cost:

| Proposed | For | Where | Change |
|---|---|---|---|
| a | A-F1, A-F2, A-Q2, A-Q3, A-Q4 | `docs/DESIGN.md` §1.7 | State the `count` bound; say that a selector mapping other than `{ section: ... }` is V19 and what `<selector>` prints; widen "missing or blank" to "missing, blank or not a string" |
| b | B-F1 to B-F5 | 008's three test files, a second attempt on its branch | A missing `must_fail` and a missing `must_pass` case; the old line-over-code case restored under a true name plus one where discovery order is opposite to line order; the exact list of enum paths; loader errors on lines 2 and 11; rule lines for a candidate and a retired rule |
| c | A-F3, A-F4, A-F5 | `tests/unit/validate/fixes.test.ts` | Folding cases for `𐐀` with `𐐨`, `.` with `a` and `[` with `]`; a duplicate and a prefix case where `id` is not the entry's first key, asserting code, line and message; two rules with empty fixtures in one file |

008 allows one more attempt and has not merged, so (b) can be its fix round. (c) touches a file 007 owns and 008 does not; it needs either 008's `owns` widened to that file for the fix round, or its own small order.

## Decisions (maintainer, 2026-11-18)

- **A-F2 is fixed in the code, not the text.** §1.7 keeps "at any depth" and now says what a selector mapping with and without a `section` key gets. Work order `010-selector-keys` makes the validator match; it runs after 008 and before 004.
- **A-F1, A-Q3 and A-Q4 are fixed in the text.** §1.7 now states the `count` bound, what `<selector>` prints, and "missing, blank or not a string".
- **B-Q1 is stated:** errors that share a line and a code stay in the order the validator found them.
- **Follow-ups (b) and (c) are one fix round**, the second attempt of 008 on its branch, with `tests/unit/validate/fixes.test.ts` added to what 008 owns. 008's work order lists the eight fixes and the fourteen wrong changes (R1 to R14) that must each fail the suite afterwards.
