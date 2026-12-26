Scope B — reviewed commit `000a4e7` (`git rev-parse HEAD` not run; `git` is refused in this sandbox).  
Files read — `docs/tasks/013-key-fixes.md`, `docs/tasks/012-loader-fixes.md`, `docs/tasks/010-selector-keys.md`, `docs/DESIGN.md`, `docs/reviews/m0-012_verification.md`, `docs/reviews/m0-012_gpt-6.2-astra_B.md`, `docs/reviews/m0-008r2-010_verification.md`, `docs/reviews/m0-004_verification.md`, `docs/reviews/m0-004_gpt-6.2-astra_A.md`, `src/rules/validate.ts`, `src/rules/load.ts`, `src/rules/schema.ts`, `src/commands/validate.ts`, `src/cli.ts`, `schema/rules.v1.json`, `tests/unit/validate/fixes.test.ts`, `tests/unit/validate/selectors.test.ts`, `tests/unit/validate/validate.test.ts`, `scripts/expect-all.sh`, `scripts/expect.sh`, `examples/jane-doe/rules.yaml`.

## Summary for the maintainer

| ID | What is wrong | How bad | Where | Already there before this change? |
|---|---|---|---|---|
| B-F1 | When a wrong field value is or holds a mapping whose key is not a string, the error message prints `{}` instead of the value in the file. | P1 | Code | No |
| B-F2 | A `lines` selector mapping without `section` drops keys that are not strings from its error message, reporting `{}` when it has no string keys. | P1 | Code | No |
| B-F3 | An unknown key named like a valid dotted path makes the validator report a non-string key inside that already-rejected mapping and blame the wrong rule. | P1 | Code | No |
| B-F4 | The new §1.1 paragraph says a non-string key is an unknown-key error at its own line in any mapping, which conflicts with the alias rule and the §1.7 rules that skip invalid parts. | P2 | Design text | Yes |
| B-F5 | The new §1.1 paragraph says quoting a key always makes it a string, scalars print as written, and collection keys print in one-line flow form, which fails on tagged quoted keys and commented block keys. | P2 | Design text | Yes |

### B-F1 (P1): `show()` prints `{}` when an invalid field value is or holds a mapping with a non-string key
File: `src/rules/validate.ts:79-84`, `src/rules/validate.ts:174`, `src/rules/validate.ts:426`, `src/rules/validate.ts:730`, `src/rules/validate.ts:741`, `src/rules/validate.ts:884`
Breaks: "A value that is present but blank, or not a string, is V03 too, at the value's line. The message prints the value as YAML reads it, not as the file spells it: `0x10` prints as `16`, `~` as `null`, and a list or mapping as JSON." (§1.7)
Shows it:

```bash
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
d=$(mktemp -d)
cli="$PWD/dist/cli.js"
sed 's/hash_columns: \[Status, Permitted, Forbidden\]/hash_columns: [{1.0: Status}]/; s/message: "Superlatives the ledger does not support."/message: {1.0: "m"}/' \
  examples/jane-doe/rules.yaml >"$d/rules"
(cd "$d" && node "$cli" validate --rules rules)
```

Exit 3, empty stderr. Output:

```text
rules:5: top level: invalid hash_columns "[{}]"
rules:17: JD-001: invalid message "{}"
ERROR claims-lint: rules:5: top level: invalid hash_columns "[{}]" (+1 more error)
```

Why it matters: Step 1 of `docs/tasks/013-key-fixes.md` leaves non-string pairs out of `loaded.value` across the entire document, not only in mappings whose keys `validateRules` checks. When `show(value)` calls `JSON.stringify` for V03 (and likewise V01 on `schema: {1.0: a}`, V04 on `id: {1.0: a}`, or V19 on `lines: {only: [[{1.0: a}]]}`), every non-string entry in that offending value has already vanished, so the diagnostic falsely tells the author the value was `{}` or `[{}]` rather than `{"1":"m"}` or `[{"1":"Status"}]`.
Suggested fix: Keep (or resolve by path on demand) an unstripped YAML-read value for `show()` when formatting invalid values, while keeping schema-mapping objects restricted to string keys.

### B-F2 (P1): `selectorsAt` drops non-string keys from a `lines` selector mapping without `section` and prints `"{}"`
File: `src/rules/validate.ts:408`, `src/rules/validate.ts:423`
Breaks: "`| V19 | a selector other than `dated`, `top_block` or a mapping with a `section` key (§2.5) | `unknown selector "<selector>"`, where `<selector>` is the value as YAML reads it (`0x10` prints as `16`, a list as JSON) or, for a mapping, its keys joined by `, ` (`{}` when it has none) |`" (§1.7)
Shows it:

```bash
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
d=$(mktemp -d)
cli="$PWD/dist/cli.js"
sed 's/lines: { only: \[dated\] }/lines: { only: [{ 1.0: "a" }, { x: "a", 1.0: "b" }] }/' \
  examples/jane-doe/rules.yaml >"$d/rules"
(cd "$d" && node "$cli" validate --rules rules)
```

Exit 3, empty stderr. Output:

```text
rules:55: JD-002: invalid lines filter: unknown selector "{}"
rules:55: JD-002: invalid lines filter: unknown selector "x"
ERROR claims-lint: rules:55: JD-002: invalid lines filter: unknown selector "{}" (+1 more error)
```

Why it matters: When `has(s, "section")` is false, `selectorsAt` never calls `checkKeys` (so `1.0` gets no V02) and computes `const keys = Object.keys(s)` from the stripped object without checking `nonString.get(\`${path}[${i}]\`)`. A non-empty mapping such as `{ 1.0: "a" }` or `{ ? [a]: "b" }` is reported as `"{}"` (reserved for when a mapping has no keys), and in `{ x: "a", 1.0: "b" }` the non-string key disappears from both V19 and V02.
Suggested fix: Consult `nonString.get(\`${path}[${i}]\`)` in `selectorsAt` (either including non-string keys in V19's key list so `"{}"` is used only when both string and non-string key lists are empty, or emitting V02 per §1.1 once Question 1 is decided).

### B-F3 (P1): Dotted-path lookup in `nonString` reports a non-string key inside an already-rejected unknown key under another mapping's label
File: `src/rules/validate.ts:141-146`, `src/rules/validate.ts:168-170`, `src/rules/validate.ts:383-385`
Breaks: "A part that is itself invalid is not checked further, and neither is anything that depends on it" (§1.7) and "An unknown key inside `ledger` or `defaults` is `in top level`. An unknown key anywhere inside a rule, at any depth, is `in <that rule's id>`." (§1.7)
Shows it:

```bash
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
d=$(mktemp -d)
cli="$PWD/dist/cli.js"
cp examples/jane-doe/rules.yaml "$d/rules"
printf '"rules[0]":\n  1.0: x\n' >>"$d/rules"
cp examples/jane-doe/rules.yaml "$d/control"
printf '"rules[0]":\n  y: x\n' >>"$d/control"
(cd "$d" && node "$cli" validate --rules rules; printf -- '---\n'; node "$cli" validate --rules control)
```

Exit 3 on both runs, empty stderr. Output:

```text
rules:179: unknown key "rules[0]" in top level
rules:180: unknown key "1.0" in JD-001
ERROR claims-lint: rules:179: unknown key "rules[0]" in top level (+1 more error)
---
control:179: unknown key "rules[0]" in top level
ERROR claims-lint: control:179: unknown key "rules[0]" in top level
```

Why it matters: `validateRules` indexes `loaded.nonStringKeys` by the joined string `k.parent`. While `control` (`"rules[0]": { y: x }`) rejects `"rules[0]"` at line 179 and stops without inspecting its value, `rules` (`"rules[0]": { 1.0: x }`) pulls `1.0` into `JD-001`'s `checkKeys` call because both share `parent === "rules[0]"` (and similarly `"source.hashes": { 1.0: x }` inside a rule collides with `source.hashes`). That checks inside an already-invalid unknown key, blames `JD-001` for a top-level mapping outside `rules:`, and exceeds §1.7's documented dotted-path limit ("an error on one would be reported at the other's line") by inventing an extra error.
Suggested fix: Key non-string keys by the converted mapping object itself (for example a `WeakMap<object, NonStringKey[]>`) or by an unjoined path array `(string | number)[]` instead of a dotted string.

### B-F4 (P2): DESIGN.md §1.1 claims a non-string key is V02 "at its own line, in any mapping", contradicting §1.1's alias rule, §1.7, and the code
File: `docs/DESIGN.md:66`
Breaks: "A key that YAML reads as something else is an unknown key (V02) at its own line, in any mapping, even where any name would do, as under `source.hashes`." (§1.1) vs "An alias (`*name`) is validated as if the value it names were written where the alias stands, and an error inside that value is reported at the alias's line." (§1.1) and "Then no hash is checked against the list: no rule gets a V10 for a missing hash, or a V02 for a key under `source.hashes`." (§1.7)
Shows it:

```bash
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
d=$(mktemp -d)
cli="$PWD/dist/cli.js"
sed '21s/approved: { by: "Jane Doe", date: "2026-10-25" }/approved: \&ap { by: "Jane Doe", date: "2026-10-25", 1.0: x }/; 50s/approved: .*/approved: *ap/' \
  examples/jane-doe/rules.yaml >"$d/alias"
sed 's/hash_columns: \[Status, Permitted, Forbidden\]/hash_columns: [Status, Status]/; 49s/hashes: .*/hashes: { 1.0: "sha256:<...>" }/' \
  examples/jane-doe/rules.yaml >"$d/hashes"
(cd "$d" && node "$cli" validate --rules alias; printf -- '---\n'; node "$cli" validate --rules hashes)
```

Exit 3 on both runs, empty stderr. Output:

```text
alias:21: unknown key "1.0" in JD-001
alias:50: unknown key "1.0" in JD-002
ERROR claims-lint: alias:21: unknown key "1.0" in JD-001 (+1 more error)
---
hashes:5: top level: invalid hash_columns "["Status","Status"]"
ERROR claims-lint: hashes:5: top level: invalid hash_columns "["Status","Status"]"
```

Why it matters: Taken literally, the new §1.1 sentence (added in `d5b2ba2`) disagrees with both the code and other specification rules in two ways:
1. **"at its own line":** When a mapping holding `1.0: x` is reused through `*ap`, `JD-002` reports V02 at line 50 (the alias's line, per §1.1's alias bullet and `docs/tasks/013-key-fixes.md` step 1), not at line 21 (`1.0`'s own line).
2. **"in any mapping, even where any name would do, as under `source.hashes`":** No V02 is reported under `source.hashes` when `ledger.hash_columns` is invalid (`src/rules/validate.ts:377,383`, per §1.7), in a `lines` selector mapping without `section` (V19 per §1.7), inside a mapping used as a key (`? {? [a]: b}: x`), or inside any mapping that is or sits under an already-invalid part (§1.7).
Suggested fix: Qualify `docs/DESIGN.md:66` to say "in any checked mapping" (subject to §1.7's rules on invalid parts, `lines` selectors without `section`, and invalid `ledger.hash_columns`) and "at its own line (or the alias's line when reached through an alias)".

### B-F5 (P2): DESIGN.md §1.1 overstates quoting, as-written scalar names, and one-line flow form for tagged or commented keys
File: `docs/DESIGN.md:66`
Breaks: "The message prints such a key as the file writes it, not as YAML reads it: `TRUE` stays `TRUE` and `0x10` stays `0x10`. A list or mapping is printed in YAML's flow form on one line, so `? [a, b]` prints as `[ a, b ]`." and "Quoting a key makes it a string: `"1.0":` is the key `1.0`." (§1.1)
Shows it:

```bash
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
d=$(mktemp -d)
cli="$PWD/dist/cli.js"
cp examples/jane-doe/rules.yaml "$d/rules"
printf '!!float "1.0": x\n? - a # c\n  - b\n: x\n' >>"$d/rules"
(cd "$d" && node "$cli" validate --rules rules)
```

Exit 3, empty stderr. Output:

```text
rules:179: unknown key "1.0" in top level
rules:180: unknown key "[ a, # c b ]" in top level
ERROR claims-lint: rules:179: unknown key "1.0" in top level (+1 more error)
```

Why it matters: In YAML 1.2 Core Schema, quoting makes a scalar a string only in the absence of an explicit non-string tag: `!!float "1.0"` is quoted yet read as a number (`V02`), and its diagnostic prints `"1.0"` rather than `!!float "1.0"` as written in the file. Likewise, collapsing newlines after `stringify(..., { collectionStyle: "flow", lineWidth: 0 })` turns an inline comment in a block collection key into `[ a, # c b ]`, where `# c b ]` comments out the rest of the key and is not valid one-line YAML flow syntax.
Suggested fix: Note in `docs/DESIGN.md:66` that quoting without a non-string tag makes a key a string (and state whether explicit tags and comments inside collection keys are stripped or preserved).

## Questions

- **How should a `lines` selector mapping without `section` report non-string keys?** §1.1 says, "A key that YAML reads as something else is an unknown key (V02) at its own line, in any mapping, even where any name would do, as under `source.hashes`." §1.7 ("V02's label") says, "A selector mapping with no `section` key is not a known mapping at all, and is V19 `unknown selector` (below)," and the V19 table says, "for a mapping, its keys joined by `, ` (`{}` when it has none)." For `- { 1.0: "a" }` or `- { x: "a", 1.0: "b" }`, should the validator emit V19 naming all keys (and as written `"1.0"` or as YAML reads them `"1"`), V02 for `1.0`, or both? This decides the fix for B-F2.
- **Should a non-string key under `source.hashes` be suppressed when `ledger.hash_columns` is invalid?** §1.1 says, "Such a key never matches a known key or a column name," so unlike a string key under `source.hashes`, `1.0` cannot become valid under any repaired `hash_columns` list. §1.7 says, "Then no hash is checked against the list: no rule gets a V10 for a missing hash, or a V02 for a key under `source.hashes`," and work order step 1 (`docs/tasks/013-key-fixes.md:89`) specifies "(only when there are hash columns, as today)." Confirming that §1.7's suppression intentionally covers non-string keys resolves this part of B-F4.
- **How will `drift` (§7.1) handle `hash_columns` names that differ only in case or decoration?** §1.7 now says, "Names are compared exactly as written, so `Status` and `status` are two columns." §7.1 says, "Header cells are normalised for matching: emoji and other symbol characters (Unicode categories So and Sk, plus U+FE0F) removed, Markdown emphasis removed, whitespace collapsed, case-folded. So `✅ Permitted` matches `Permitted`." When a rules file configures `[Status, status]`, both fold to `status` when `drift` matches ledger table headers at M2.
- **How should §1.1 name an alias used as a key (`? *k`)?** §1.1 says, "The message prints such a key as the file writes it, not as YAML reads it," and two bullets down says, "An alias (`*name`) is validated as if the value it names were written where the alias stands, and an error inside that value is reported at the alias's line." Work order `013-key-fixes.md:134` left `? *k` out of scope (at `000a4e7`, appending `? *t` / `: x` targeting an anchored `terms: &t [...]` list drops the key before validation and exits 0). When `? *k` is specified, should V02 print `"*k"` or the anchored value?
- **Should `schema/rules.v1.json` mirror the new `hash_columns` uniqueness and non-blank rules?** §1.7 says, "**`ledger.hash_columns`** is a non-empty list of non-blank strings, each listed once." `schema/rules.v1.json:35-40` (forbidden in work order 013) currently sets `"minLength": 1` without `"pattern": "\\S"` or `"uniqueItems": true`.

## Where I looked and what I ran

### Files read
- `docs/tasks/013-key-fixes.md`, `docs/tasks/012-loader-fixes.md`, `docs/tasks/010-selector-keys.md`
- `docs/DESIGN.md` (in full, focusing on §1.1, §1.2, §1.5, §1.7, §5.1, §7.1, §9.3)
- `docs/reviews/m0-012_verification.md`, `docs/reviews/m0-012_gpt-6.2-astra_B.md`, `docs/reviews/m0-008r2-010_verification.md`, `docs/reviews/m0-004_verification.md`, `docs/reviews/m0-004_gpt-6.2-astra_A.md`
- `src/rules/validate.ts` (in full), `src/rules/load.ts` (in full), `src/rules/schema.ts`, `src/commands/validate.ts`, `src/cli.ts`, `schema/rules.v1.json`
- `tests/unit/validate/fixes.test.ts` (in full), `tests/unit/validate/selectors.test.ts` (in full), `tests/unit/validate/validate.test.ts` (in full)
- `scripts/expect-all.sh`, `scripts/expect.sh`, `examples/jane-doe/rules.yaml`

### Commands run
(`<tmpdir>` denotes the temporary folder created by `mktemp -d` outside the checkout.)

| Command | Exit | Last line |
|---|---:|---|
| `find src tests docs examples schema scripts -maxdepth 4` | 0 | `scripts/expect-all.sh` |
| `mktemp -d` | 0 | `<tmpdir>` |
| `node -v` | 0 | `v24.22.3` |
| `scripts/expect-all.sh tests/invalid` | 0 | `PASS expect-all: 16 cases in 1 directories` |
| `node dist/cli.js validate --rules examples/jane-doe/rules.yaml` | 0 | `PASS claims-lint validate: 5 rules (5 approved, 0 candidate, 0 retired)` |
| `node dist/cli.js validate --rules examples/wrenfield-aq/rules.yaml` | 0 | `PASS claims-lint validate: 5 rules (5 approved, 0 candidate, 0 retired)` |
| `cat << 'EOF' > <tmpdir>/probe1.mjs` then `node <tmpdir>/probe1.mjs` (selector mappings, `show()` mappings, empty/tagged/merge keys, aliased non-string keys, `__proto__`/`constructor`/`hasOwnProperty`/`toString`/`valueOf` columns) | 0 | `proto_desc_valueOf {"value":"sha256:5","writable":true,"enumerable":true,"configurable":true}` |
| `cat << 'EOF' > <tmpdir>/probe2.mjs` then `node <tmpdir>/probe2.mjs` (all 18 checked mapping shapes with `1.0: x`, plus 6 invalid-parent suppression cases) | 0 | `INV_PART bad_hash_columns_repeat_with_nonstring_in_hashes [{"code":"V03","line":2,"message":"top level: invalid hash_columns \"[\"x\",\"x\"]\""}]` |
| `cat << 'EOF' > <tmpdir>/probe3.mjs` then `node <tmpdir>/probe3.mjs` (initial 210-case matrix where JS literal `__proto__` in the probe's own expected map flagged 6 harness-only diffs; updated to entry tuples and rerun over 17 `ledger`/`hash_columns` states × 14 `hashes` states = 238 combinations) | 0 | `Matrix finished: 238 combinations, 0 mismatches` |
| `cat << 'EOF' > <tmpdir>/repro_bf1.sh` then `bash <tmpdir>/repro_bf1.sh` (012 B-F1 script) | 0 | `{"ok":true,"columns":["__proto__"],"hashes":{"__proto__":"sha256:<...>"}}` |
| `cat << 'EOF' > <tmpdir>/repro_bf2.sh` then `bash <tmpdir>/repro_bf2.sh` (012 B-F2 script) | 3 | `ERROR claims-lint: rules:2: top level: invalid hash_columns "["x","x"]"` |
| `cat << 'EOF' > <tmpdir>/probe4.mjs` then `node <tmpdir>/probe4.mjs` (equal scalar non-string keys `null`/`~`, `0x10`/`16`, `TRUE`/`true`, `1.0`/`1.00` vs equal list and map keys) | 0 | `two_map_keys VAL_RES [{"code":"V02","line":11,"message":"unknown key \"{ a: 1 }\" in top level"},{"code":"V02","line":13,"message":"unknown key \"{ a: 1 }\" in top level"}]` |
| `cat << 'EOF' > <tmpdir>/probe5.mjs` then `node <tmpdir>/probe5.mjs` (CLI stdout/stderr/exit checks on commented collection keys, selector mappings, V03 mappings, aliased non-string keys, dotted-path collisions) | 0 | `ERROR claims-lint: <tmpdir>/cli_dotted_path_collision_nonstring.yaml:19: unknown key "rules[0].near" in top level (+1 more error)` |
| `grep -n "blank" docs/DESIGN.md` | 0 | `1096:\| T-ADV-07 \| Required term satisfied elsewhere \| ...` |
| `grep -n "hash_columns" docs/DESIGN.md src/rules/validate.ts src/rules/schema.ts schema/rules.v1.json` | 0 | `schema/rules.v1.json:35:        "hash_columns": {` |
| `cat << 'EOF' > <tmpdir>/probe6.mjs` then `node <tmpdir>/probe6.mjs` (alias keys and `!!int`/`!!float` quoted keys via CLI) | 0 | `ERROR claims-lint: <tmpdir>/p6_quoted_with_float_tag.yaml:179: unknown key "1.0" in top level` |
| `cat << 'EOF' > <tmpdir>/show_bf1.sh` then `bash <tmpdir>/show_bf1.sh` | 3 | `ERROR claims-lint: rules:5: top level: invalid hash_columns "[{}]" (+1 more error)` |
| `cat << 'EOF' > <tmpdir>/show_bf2.sh` then `bash <tmpdir>/show_bf2.sh` | 3 | `ERROR claims-lint: rules:55: JD-002: invalid lines filter: unknown selector "{}" (+1 more error)` |
| `cat << 'EOF' > <tmpdir>/show_bf3.sh` then `bash <tmpdir>/show_bf3.sh` | 3 | `ERROR claims-lint: control:179: unknown key "rules[0]" in top level` |
| `cat << 'EOF' > <tmpdir>/show_bf4.sh` then `bash <tmpdir>/show_bf4.sh` (first draft targeted line 23/50, then corrected to line 21/50 and line 49 and rerun) | 3 | `ERROR claims-lint: hashes:5: top level: invalid hash_columns "["Status","Status"]"` |
| `cat << 'EOF' > <tmpdir>/show_bf5.sh` then `bash <tmpdir>/show_bf5.sh` | 3 | `ERROR claims-lint: rules:179: unknown key "1.0" in top level (+1 more error)` |

### Commands not run, and why
- `git rev-parse HEAD`, `git log`, `git diff`, `git show`: `git` is not on the session's command allow-list and the repository metadata lies outside this worktree sandbox; reviewed the commit IDs and full `git diff d5b2ba2 000a4e7` supplied in the prompt.
- `npm run check`, `npm test`, `npm run build`: `npm` and `npx` are not on the command allow-list and the sandbox cannot write inside the checkout (`EPERM`); ran the fresh `000a4e7` build in `dist/` under Node `v24.22.3` and inspected the test files directly.

### Checked and found sound
- **Non-string keys across all checked mappings (Scope B item 1):** Verified across all 18 checked mapping shapes — top level, `ledger`, `defaults`, `forbid` / `require_with` / `ceiling` rules, `source` (`external` and `ledger_row`), `source.hashes`, `near`, `approved`, `lines`, `lines` section selectors (when `section` is present), `fixtures`, `must_fail` fixtures, `must_pass` fixtures, `allow` entries, and `known_limits` entries. Apart from B-F2 (`lines` selector mappings without `section`) and B-F3 (dotted-path collisions), each gives exactly one V02 at its own line (or the alias's line when aliased) with the §1.7 label (`in top level` for top level, `ledger` and `defaults`; `in <rule id>` everywhere inside a rule), never matches an allowed key or hash column, never emits twice, and is suppressed inside invalid parents (`source` with invalid `kind` or `external` `hashes`, `lines` with both `only` and `skip`, `allow` on `require_with`, rules with invalid `type` holding `near` or `allow`, and `source.hashes` under invalid `hash_columns`).
- **`hash_columns` and `source.hashes` matrix (Scope B item 2):** Both the `ledger` validation block (`src/rules/validate.ts:773`) and the `hashColumns` block (`src/rules/validate.ts:792`) share `validHashColumns`. Across 238 combinations (`hash_columns` absent, empty `ledger`, empty list, string/number/null non-list, blank entry, non-string entry, adjacent/non-adjacent/`__proto__` repeats, case-only differences `[Status, status]`, `"1.0"`, `"regex"`, prototype names, and invalid sibling `path`/`key_column`, crossed with 14 `hashes` shapes including absent, `{}`, non-mappings, missing columns, `"regex"`/extra keys, plain `1.0` vs quoted `"1.0"`, duplicate `? [a]` keys, prototype keys, and bad hash prefixes), every error code, line, message, and sort order matched §1.7 and step 3, with zero dependent V10 or V02 when `hash_columns` is invalid (apart from B-F1 when `hash_columns` itself holds a mapping with a non-string key).
- **Returned `hashes` own properties (Scope B item 3):** With `hash_columns: [__proto__, constructor, hasOwnProperty, toString, valueOf]`, `Object.getOwnPropertyNames(source.hashes)` equals the exact column list and `Object.getOwnPropertyDescriptor` confirms each is an own enumerable data property holding its exact `sha256:` string; when any of those columns is omitted from `hashes: {}`, prototype properties on `hm` (functions or `Object.prototype`) do not satisfy `typeof h === "string"` and V10 is still reported at `hLine`.
- **New test expectations in `tests/unit/validate/fixes.test.ts` (Scope B item 5):** Checked all 11 new `it(...)` blocks (`tests/unit/validate/fixes.test.ts:390-507`) line by line against `docs/DESIGN.md` and `docs/tasks/013-key-fixes.md` steps 1, 3 and 4; none pins wrong behaviour.
