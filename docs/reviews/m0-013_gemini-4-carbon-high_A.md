Scope A — reviewed commit `000a4e7` (`task/013-key-fixes`; `git rev-parse HEAD` could not reach the parent repository's `.git` directory from the sandboxed worktree)  
Files read: `docs/tasks/013-key-fixes.md`, `docs/DESIGN.md`, `docs/reviews/m0-012_verification.md`, `docs/reviews/m0-012_gpt-6.2-astra_A.md`, `src/rules/load.ts`, `src/rules/validate.ts`, `src/cli.ts`, `src/commands/validate.ts`, `tests/unit/load/load.test.ts`, `tests/unit/validate/fixes.test.ts`, `tests/cli/validate.test.ts`, `tests/setup/build.ts`, `tests/invalid/*.yaml`, `tests/invalid/*.expected`, `examples/jane-doe/rules.yaml`, `examples/wrenfield-aq/rules.yaml`, `vitest.config.ts`, `package.json`, `.nvmrc`, `dist/rules/load.js`, `dist/rules/validate.js`, and the `node_modules/yaml/dist/` modules listed below.

## Summary for the maintainer

| ID | What is wrong | How bad | Where | Already there before this change? |
|---|---|---|---|---|
| A-F1 | A YAML ordered-map list (`!!omap`) is turned into a normal mapping and every non-string key inside it is silently dropped, so a malformed rules file passes `validate`. | P0 | Code | No |
| A-F2 | An alias used as a key (`*n` or `? *t`) that points to a number, boolean, null, list or mapping is silently dropped instead of failing as an unknown key, so a malformed rules file passes `validate`. | P0 | Code | No |
| A-F3 | A list or mapping key that holds an alias to an earlier anchor outside that key (or a `!!binary` value) crashes the loader with `internal error` instead of reporting V02. | P1 | Code | No |
| A-F4 | An explicitly tagged merge key (`!!merge <<`) still merges its contents into the rule or throws a line-1 YAML error instead of leaving everything under the non-string key unchecked. | P1 | Code | Yes |
| A-F5 | A non-string scalar key with an explicit tag, quotes or an anchor (such as `!!int "1"`, `!!null ""` or `&k 0x10`) is printed with those parts stripped instead of as written in the file. | P1 | Code | Yes |
| A-F6 | A duplicate key inside a `!!pairs` or `!!omap` collection key is still reported as a single quotation mark (`duplicate key """`) instead of the key's name. | P1 | Code | Yes |
| A-F7 | A YAML comment before, inside or after a list or mapping key is spliced into the V02 key name. | P2 | Code | No |

---

### A-F1 (P0): `plain()` turns `!!omap` sequences into plain objects while `walkInto` skips their pairs, so malformed `!!omap` blocks and non-string keys inside them pass `validate`
File: `src/rules/load.ts:180`, `src/rules/load.ts:240`, `src/rules/load.ts:335`, `src/rules/load.ts:364`, `node_modules/yaml/dist/schema/yaml-1.1/omap.js:26`
Breaks: "Every key is a string. A key that YAML reads as something else is an unknown key (V02) at its own line, in any mapping, even where any name would do, as under `source.hashes`." (§1.1)
Shows it:
```bash
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
cli="$PWD/dist/cli.js"
d=$(mktemp -d)
sed 's/^ledger:$/ledger: !!omap/;s/^  path: LEDGER.md$/  - path: LEDGER.md\n  - ? [a, b]\n    : x\n  - 0x10: y\n  - null: z/;s/^  key_column:/  - key_column:/;s/^  hash_columns:/  - hash_columns:/' examples/jane-doe/rules.yaml > "$d/rules"
(cd "$d" && node "$cli" validate --rules rules 2>err)
```
Exits **0** with an empty `err` file and prints:
```text
PASS claims-lint validate: 5 rules (5 approved, 0 candidate, 0 retired)
```
Replacing the top level, a rule, `source`, `fixtures` or a fixture with `!!omap` (including non-string keys `? [a, b]`, `? {a: b}` and `0x10` inside each) also exits **0** with `PASS`.
Why it matters: `parseDocument(..., { version: "1.2", schema: "core" })` leaves `resolveKnownTags: true` enabled by default (`node_modules/yaml/dist/doc/Document.js:272`), so explicit `!!omap` resolves to `YAMLOMap` (a `YAMLSeq` of `Pair` items whose `.toJSON()` always returns a `Map`). Before `013`, `doc.toJS()` left `YAMLOMap` as a `Map` while converting `YAMLMap` to `{}`, so `validate` rejected `!!omap` everywhere a mapping was required. Commit `000a4e7` converts with `mapAsMap: true` and turns every `v instanceof Map` into a plain `{}` object while stripping `typeof k !== "string"`, yet `walkInto` branches on `isMap(node)` (`false` for `YAMLOMap`) and `isSeq(node)` (`true`, ignoring `Pair` items). Non-mapping `!!omap` sequences pass as mappings, non-string keys inside them vanish without V02, and errors on string keys inside them lose their `nodes` and `keyLines` entries.
Suggested fix: Build the plain JS value directly from the parsed AST (`YAMLMap` / `YAMLSeq` / `Scalar` / `Alias`) or pass `resolveKnownTags: false` to `parseDocument` so YAML 1.1 collection tags such as `!!omap` are rejected rather than converted to `Map`.

### A-F2 (P0): `plain()` strips non-string alias keys (`*n`, `? *t`) while `isNonString()` ignores `Alias` nodes, making malformed rules files pass `validate`
File: `src/rules/load.ts:231`, `src/rules/load.ts:244`, `src/rules/load.ts:339`, `src/rules/load.ts:348`
Breaks: "Every key is a string. A key that YAML reads as something else is an unknown key (V02) at its own line, in any mapping, even where any name would do, as under `source.hashes`." (§1.1)
Shows it:
```bash
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
cli="$PWD/dist/cli.js"
d=$(mktemp -d)
sed 's/near_words: 8/near_words: \&n 8/;s/terms: \["Director"\]/terms: \&t ["Director"]/' examples/jane-doe/rules.yaml > "$d/rules"
printf '*n : x\n? *t\n: y\n' >> "$d/rules"
(cd "$d" && node "$cli" validate --rules rules 2>err)
```
Exits **0** with an empty `err` file and prints:
```text
PASS claims-lint validate: 5 rules (5 approved, 0 candidate, 0 retired)
```
Why it matters: The work order listed `A key that is an alias (? *k)` as out of scope so existing behaviour could stay untouched, and before `013`, `doc.toJS()` converted `*n` and `? *t` into own properties (`"8"`, `"*t"`) that failed `validate` with V02 (exit 3). Commit `000a4e7` introduced a disagreement between `plain()` and `walkInto`: `doc.toJS({ mapAsMap: true })` resolves `*n` to `8` and `*t` to `["Director"]`, which `plain()` drops (`if (typeof k !== "string") continue`), while `isNonString(key)` only checks `isScalar`, `isMap` and `isSeq` (`false` for `Alias`). Any alias key pointing to a number, boolean, null, sequence or mapping disappears from both `value` and `nonStringKeys`, turning an invalid rules file into a `PASS`.
Suggested fix: In `walkInto` / `isNonString`, resolve `isAlias(key)` via `key.resolve(doc)` to test whether its target is a non-string (recording it in `nonStringKeys` at the alias's line and skipping `pair.value`).

### A-F3 (P1): `keyName()` throws an uncaught error (`internal error` on the CLI) when a collection key contains an alias to an earlier anchor outside that key, or `!!binary`
File: `src/rules/load.ts:227`, `src/rules/load.ts:343`, `node_modules/yaml/dist/public-api.js:101`, `node_modules/yaml/dist/nodes/Alias.js:87`, `node_modules/yaml/dist/stringify/stringify.js:75`
Breaks: "Every key is a string. A key that YAML reads as something else is an unknown key (V02) at its own line, in any mapping, even where any name would do, as under `source.hashes`." (§1.1)
Shows it:
```bash
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
cli="$PWD/dist/cli.js"
d=$(mktemp -d)
cat examples/jane-doe/rules.yaml > "$d/rules"
printf '? [&x a]\n: y\n? [*x]\n: z\n' >> "$d/rules"
(cd "$d" && node "$cli" validate --rules rules 2>err)
```
Exits **3** with an empty `err` file and prints:
```text
ERROR claims-lint: internal error: Unresolved alias (the anchor must be set before the alias): x
```
Calling `loadRulesFile` directly throws an uncaught `Error` instead of returning a `LoadResult`. Appending `? [!!binary YQ==]\n: x\n` likewise throws and prints:
```text
ERROR claims-lint: internal error: Tag not resolved for Buffer value
```
Why it matters: `stringify(key, { collectionStyle: "flow", lineWidth: 0 })` wraps `key` in a fresh `new Document(key)` detached from `doc`. Its `anchors` set only sees anchors defined *inside* `key` itself and `verifyAliasOrder` defaults to `true`, so any valid alias inside a list or mapping key (`? [*x]` or `? {a: *x}`) referencing an anchor defined earlier in the file throws during `walkInto`, hiding the required V02s (`rules:179: unknown key "[ &x a ]" in top level` and `rules:181: unknown key "[ *x ]" in top level`) and every other error in the file. Its fresh `Schema` also lacks known tags resolved onto `doc.schema.tags` during parsing (`!!binary`). Before `013`, `doc.toJS()` stringified collection keys against `ctx.doc` with all prior anchors registered and did not crash.
Suggested fix: Pass `verifyAliasOrder: false` to `stringify` (or stringify `key` using a context created from `doc` with `doc`'s anchor names and `doc.schema`), and reject or resolve known tags consistently with `doc`.

### A-F4 (P1): An explicitly tagged merge key (`!!merge <<`) is recorded as a non-string key, yet `doc.toJS()` still merges or throws on its value
File: `src/rules/load.ts:231`, `src/rules/load.ts:271`, `src/rules/load.ts:276`, `src/rules/load.ts:339`, `node_modules/yaml/dist/nodes/addPairToJSMap.js:10`
Breaks: "Such a key never matches a known key or a column name, two equal list or mapping keys are two V02s, and nothing under such a key is checked." (§1.1)
Shows it:
```bash
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
cli="$PWD/dist/cli.js"
d=$(mktemp -d)
cat examples/jane-doe/rules.yaml > "$d/rules"
printf '!!merge <<: { a: 1 }\n' >> "$d/rules"
(cd "$d" && node "$cli" validate --rules rules 2>err)
```
Exits **3** with an empty `err` file and prints:
```text
rules:1: unknown key "a" in top level
rules:179: unknown key "<<" in top level
ERROR claims-lint: rules:1: unknown key "a" in top level (+1 more error)
```
And when the value under `!!merge <<` is not a mapping (`printf '!!merge <<: 1\n' >> "$d/rules"`):
```text
rules:1: invalid YAML: Merge sources must be maps or map aliases
ERROR claims-lint: rules:1: invalid YAML: Merge sources must be maps or map aliases
```
Why it matters: `yaml`'s `coreKnownTags` resolves `!!merge <<` to `Scalar(Symbol("<<"))` with an `addToJSMap` hook. `walkInto` sees `typeof key.value !== "string"`, records `<<` in `nonStringKeys` at line 179 and skips walking `pair.value`. However, `doc.toJS({ mapAsMap: true })` still runs `key.addToJSMap`, either copying the keys under `!!merge <<` into `value` (where `validate` checks them and reports errors at line 1 because their `keyLines`/`nodes` were skipped) or throwing at line 1 as `V20` instead of reporting `V02` at line 179.
Suggested fix: Pass `resolveKnownTags: false` to `parseDocument` (so `!!merge` is an unresolved tag V20, as it is outside YAML 1.2 core), or strip/ignore `addToJSMap` on non-string keys when building `value`.

### A-F5 (P1): Scalar non-string keys with explicit tags, quotes or anchors are not printed as written in the file (`!!int "1"` prints `"1"`, `!!null ""` prints `""`)
File: `src/rules/load.ts:226`, `node_modules/yaml/dist/compose/compose-scalar.js:36`
Breaks: "The message prints such a key as the file writes it, not as YAML reads it: `TRUE` stays `TRUE` and `0x10` stays `0x10`." (§1.1)
Shows it:
```bash
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
cli="$PWD/dist/cli.js"
d=$(mktemp -d)
cat examples/jane-doe/rules.yaml > "$d/rules"
printf '!!int "1": x\n!!null "": y\n&k 0x10: z\n' >> "$d/rules"
(cd "$d" && node "$cli" validate --rules rules 2>err)
```
Exits **3** with an empty `err` file and prints:
```text
rules:179: unknown key "1" in top level
rules:180: unknown key "" in top level
rules:181: unknown key "0x10" in top level
ERROR claims-lint: rules:179: unknown key "1" in top level (+2 more errors)
```
With a hash column named `"1"`, supplying `!!int "1"` under `source.hashes` produces contradictory diagnostics naming `"1"` as both unknown and missing:
```bash
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
cli="$PWD/dist/cli.js"
d=$(mktemp -d)
sed 's/hash_columns: \[Status,/hash_columns: ["1",/;s/{ Status:/{ !!int "1":/' examples/jane-doe/rules.yaml > "$d/rules"
(cd "$d" && node "$cli" validate --rules rules 2>err)
```
```text
rules:49: unknown key "1" in JD-002
rules:49: JD-002: ledger source lacks a hash for "1"
...
```
Why it matters: `keyName` returns `key.source ?? String(key.value)`, assuming `Scalar.source` is the raw text in the file. In `yaml`, `Scalar.source` is the decoded scalar value after removing quotes, decoding double-quoted escapes and discarding any tag (`!!int`, `!!null`, `!!bool`, `!!float`) or anchor (`&k` — whereas `[&x a, *x]` keeps `&x`). As a result, `!!int "1"` prints `"1"`, `!!null ""` prints `""`, and `&k 0x10` prints `"0x10"`, hiding the tag or syntax that made the key non-string.
Suggested fix: Keep source tokens (`keepSourceTokens: true`) or format/slice from the pair's key start (including any tag/anchor token in `srcToken.start`) through `key.range[1]` in `text`.

### A-F6 (P1): `keyAt()` misses duplicate keys inside `!!pairs` / `!!omap` sequences, printing `duplicate key """`
File: `src/rules/load.ts:89`, `src/rules/load.ts:102`, `src/rules/load.ts:210`
Breaks: `| V16 | duplicate key in a mapping | duplicate key "<key>" |` (§1.7)
Shows it:
```bash
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
cli="$PWD/dist/cli.js"
d=$(mktemp -d)
cat examples/jane-doe/rules.yaml > "$d/rules"
printf '? !!pairs [ a: 1, { b: 1, "b": 2 }: 3 ]\n: z\n' >> "$d/rules"
(cd "$d" && node "$cli" validate --rules rules 2>err)
```
Exits **3** with an empty `err` file and prints:
```text
rules:179: duplicate key """
ERROR claims-lint: rules:179: duplicate key """
```
(A spaced empty key duplicating `null` in a block map, `printf ': 1\n  : 2\n' >> "$d/rules"`, also misses `keyAt` because `emptyScalarPosition` places `pair.key.range[0]` before the spaces while `err.pos[0]` sits at `:`, printing `rules:180: duplicate key ":"`.)
Why it matters: Step 2 extended `keyAt` to recurse into `pair.key` on `isMap(node)`, and `isSeq(node)` loops over `node.items`. For `!!pairs` and `!!omap`, `isSeq(node)` is `true` and `node.items` holds `Pair` instances (`isPair(item)` is `true`, `isMap(item)` is `false`), so `search(item)` returns without inspecting `item.key` or `item.value` and falls back to the parser's one-character span (`"`).
Suggested fix: Handle `isPair(node)` inside `keyAt` (or traverse with `visit` from `yaml`), and check empty-key offsets when `pair.key.value === null`.

### A-F7 (P2): YAML comments on or inside a list or mapping key are spliced into V02's key name
File: `src/rules/load.ts:227`, `node_modules/yaml/dist/stringify/stringifyDocument.js:35`, `node_modules/yaml/dist/stringify/stringifyCollection.js:122`
Breaks: "A list or mapping is printed in YAML's flow form on one line, so `? [a, b]` prints as `[ a, b ]`." (§1.1)
Shows it:
```bash
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
cli="$PWD/dist/cli.js"
d=$(mktemp -d)
cat examples/jane-doe/rules.yaml > "$d/rules"
printf '? [a, b] # c\n: x\n? # d\n  [a, b]\n: y\n? - a # e\n  - b\n: z\n' >> "$d/rules"
(cd "$d" && node "$cli" validate --rules rules 2>err)
```
Exits **3** with an empty `err` file and prints:
```text
rules:179: unknown key "[ a, b ] # c" in top level
rules:182: unknown key "# d [ a, b ]" in top level
rules:184: unknown key "[ a, # e b ]" in top level
ERROR claims-lint: rules:179: unknown key "[ a, b ] # c" in top level (+2 more errors)
```
Why it matters: Work order step 1 specified `stringify(node, { collectionStyle: "flow", lineWidth: 0 })` with `.replace(/\n */g, " ")`. Because parsed collection and item nodes retain `commentBefore` and `comment`, `stringify` emits `# ...` comments (including outer comments that `012` did not include), and collapsing newlines onto one line turns an inner comment into `[ a, # e b ]`, where `# e b ]` comments out the rest of the key.
Suggested fix: Pass `commentString: () => ""` (or strip `commentBefore` and `comment` on a cloned key node) before stringifying.

---

## Questions

1. **Quoted keys with an explicit non-string tag (`!!int "1"`):**
   - DESIGN.md §1.1: `"Every key is a string. A key that YAML reads as something else is an unknown key (V02) ... Quoting a key makes it a string: \"1.0\": is the key 1.0."`
   - Work order, Build step 1: `"A key is a string when its node is a scalar whose value, as the core schema reads it, is a string: any quoted key, and a plain key such as foo or \"1.0\"."`
   - For `!!int "1"` or `!!bool "true"`, the key is quoted ("any quoted key", "Quoting a key makes it a string"), yet the core schema reads its explicitly tagged value as `1` or `true` (not a string). The code follows the resolved core-schema type (`typeof key.value !== "string"`), treating `!!int "1"` as V02. Should §1.1 say *"Quoting an untagged key makes it a string"*?
2. **YAML 1.1 known tags under "YAML 1.2 core schema":**
   - DESIGN.md §1.1: `"YAML 1.2 core schema, so no, on and yes stay strings and dates stay strings (T-VAL, V17)."` and `"A merge key (<<) is not part of the core schema, so it is an unknown key (V02)."`
   - `yaml`'s `parseDocument` with `{ version: "1.2", schema: "core" }` still resolves explicit YAML 1.1 tags (`!!omap`, `!!pairs`, `!!set`, `!!binary`, `!!timestamp`, `!!merge`) unless `resolveKnownTags: false` is set. Should those tags be rejected at load time as unresolved tags (`V20`, like `!nope`), or accepted by the parser and handled as non-string / non-mapping values? (`resolveKnownTags: false` would prevent A-F1, A-F4, the `!!binary` crash in A-F3, and the `!!pairs` case in A-F6.)
3. **Printed name of an omitted (empty) key (`: x` or `?` followed by `: x`):**
   - DESIGN.md §1.1: `"The message prints such a key as the file writes it, not as YAML reads it: TRUE stays TRUE and 0x10 stays 0x10."`
   - An omitted key is read as `null` by the core schema and has zero characters in the file, so printing its source text produces `unknown key "" in top level` — identical to an explicit quoted empty-string key `"": x`. Is `unknown key ""` intended for both?

---

## Where I looked and what I ran

### Files read
- Specification, task and prior review: `docs/tasks/013-key-fixes.md`, `docs/DESIGN.md` (in full, focusing on §§1.1, 1.2, 1.5, 1.7, 5.1, 5.5–5.7, 8, 9.3, 10), `docs/reviews/m0-012_verification.md`, `docs/reviews/m0-012_gpt-6.2-astra_A.md`.
- Source and compiled output: `src/rules/load.ts` (in full), `src/rules/validate.ts` (in full, to trace how `value`, `nodes`, `keyLines` and `nonStringKeys` are consumed), `src/cli.ts`, `src/commands/validate.ts`, `dist/rules/load.js`, `dist/rules/validate.js`.
- Tests, examples and config: `tests/unit/load/load.test.ts`, `tests/unit/validate/fixes.test.ts`, `tests/cli/validate.test.ts`, `tests/setup/build.ts`, `tests/invalid/V*.{yaml,expected}`, `examples/jane-doe/rules.yaml`, `examples/wrenfield-aq/rules.yaml`, `vitest.config.ts`, `package.json`, `.nvmrc`.
- Installed `yaml` 2.9.1 internals (`node_modules/yaml/`): `package.json`, `dist/public-api.js`, `dist/visit.js`, `dist/doc/{Document,anchors,createNode}.js`, `dist/nodes/{Scalar,YAMLMap,addPairToJSMap,Alias,toJS,identity}.js`, `dist/compose/{compose-node,compose-scalar,compose-collection,resolve-block-map,resolve-block-scalar,resolve-flow-collection,resolve-flow-scalar,resolve-props,util-map-includes}.js`, `dist/schema/{Schema,tags}.js`, `dist/schema/common/null.js`, `dist/schema/core/schema.js`, `dist/schema/yaml-1.1/{merge,omap,pairs,set,timestamp}.js`, `dist/stringify/{stringify,stringifyCollection,stringifyDocument,stringifyPair}.js`.

### Commands run

| Command | Exit | Last line |
|---|---:|---|
| `node -v` | 0 | `v24.22.3` |
| `which node` | 0 | `$HOME/.nvm/versions/node/v24.22.3/bin/node` |
| `npm run typecheck` | 0 | `> tsc -p tsconfig.json --noEmit` |
| `scripts/expect-all.sh tests/invalid` | 0 | `PASS expect-all: 16 cases in 1 directories` |
| `find node_modules/yaml/dist -name "*.js"` | 0 | `node_modules/yaml/dist/public-api.js` |
| `grep -rn "throw " node_modules/yaml/dist/` | 0 | `node_modules/yaml/dist/public-api.js:74:            throw doc.errors[0];` |
| `mktemp -d` | 0 | temporary directory `$d` outside the checkout |
| `cat << 'EOF' > "$d/probe.mjs"` and `node "$d/probe.mjs"` (aliases outside key, explicit tags, empty keys, comments, duplicate keys in keys) | 0 | `CLI code: 3 stderr: "" stdout: "...:1: duplicate key \"\"\"..."` |
| `cat << 'EOF' > "$d/probe_omap.mjs"` and `node "$d/probe_omap.mjs"` (`ledger: !!omap` with non-string keys) | 0 | `CLI EXIT: 0 STDERR: "" STDOUT: PASS claims-lint validate: 1 rules (0 approved, 1 candidate, 0 retired)` |
| `cat << 'EOF' > "$d/probe_omap2.mjs"` and `node "$d/probe_omap2.mjs"` (initial relative `yaml` import failed; rerun with resolved `node_modules/yaml/dist/index.js` path) | 1, then 0 | `ERROR claims-lint: ...:9: JD-001: approved.date must be "YYYY-MM-DD"` |
| `cat << 'EOF' > "$d/probe_item1.mjs"` and `node "$d/probe_item1.mjs"` (42 key spellings across top level and inside `JD-001`) | 0 | `multiline_tag_nonstring  TOP: LOADERR:[...] \| nonStr: - \| RULE: LOADERR:[...]` |
| `cat << 'EOF' > "$d/probe_aliaskey.mjs"` and `node "$d/probe_aliaskey.mjs"` (non-string alias keys `*n`, `*b`, `? *t` before and after `013`) | 0 | `(Use \`node --trace-warnings ...\` to show where the warning was created)` (from direct `doc.toJS()` baseline comparison; CLI `stderr` was empty) |
| `cat << 'EOF' > "$d/probe_deep.mjs"` and `node "$d/probe_deep.mjs"` (both example files, `__proto__`/`constructor`/`toString`, shared aliases under non-string key, non-string keys inside aliased values, flow maps, equal map keys, duplicate-key depths) | 0 | `CLI: 3 "...:181: duplicate key \":\"..."` |
| `cat << 'EOF' > "$d/verify_012.mjs"` and `node "$d/verify_012.mjs"` (all six 012 review A-F1..A-F5 reproductions) | 0 | `ERROR claims-lint: rules:179: duplicate key "a"` |
| `cat << 'EOF' > "$d/probe_012_compare.mjs"` and `node "$d/probe_012_compare.mjs"` (`doc.toJS()` pre-013 baseline on findings A-F3 to A-F7) | 0 | `8. !!int quoted: {"ok":true,"js":{"1":1}}` |
| `cat << 'EOF' > "$d/verify_scope_a.mjs"` and `node "$d/verify_scope_a.mjs"` (deep own-property comparison on `examples/`, all 16 `tests/invalid/` CLI stdout+stderr checks, alias identity sharing, placements, duplicate-key depths) | 0 | `ok: duplicate key search in key, in key in key, and in value` |
| `cat << 'EOF' > "$d/test_repros.sh"` and `bash "$d/test_repros.sh"` (exact reproduction scripts in A-F1 through A-F7 above) | 0 | `exit=3 err_bytes=0` |

### Commands I wanted to run but could not, and why
- `git rev-parse HEAD` (exited **128**, `fatal: not a git repository: (null)`), and therefore `git diff d5b2ba2 000a4e7` and `git log`: this checkout is a git worktree whose common `.git` directory sits outside the sandboxed worktree root. I verified directly that `dist/rules/load.js` and `dist/rules/validate.js` are freshly compiled from `src/rules/load.ts` and `src/rules/validate.ts`.
- `npm run build` (exited **2**, `error TS5033: Could not write file '.../dist/rules/validate.js': ... operation not permitted`) and `npm run check` / `npm test` (exited **1** after `npm run typecheck` passed, `Error: EPERM: operation not permitted, open '.../node_modules/.vite-temp/vitest.config.ts.timestamp-...mjs'`): the worktree directory is mounted read-only in this headless sandbox (`vitest.config.ts` also runs `tests/setup/build.ts`, which invokes `npm run build`). TypeScript typechecking (`npm run typecheck`), `scripts/expect-all.sh tests/invalid`, `node dist/cli.js`, and direct Node imports of `dist/rules/load.js` and `dist/rules/validate.js` all ran cleanly.

### Checked and found sound
- **String vs non-string key classification (untagged and `!!str` / `!`):** Plain strings (`foo`, `yes`, `no`, `on`, `2026-10-25`), single- and double-quoted strings (`'1.0'`, `"1.0"`), `! 1`, and `!!str 1` / `!!str case` are treated as string keys (matching known keys/columns or reporting V02 at their own line). Untagged `null`, `Null`, `NULL`, `~`, `true`, `True`, `TRUE`, `false`, `False`, `FALSE`, decimal/negative/octal (`0o10`)/hex (`0x10`) integers, floats (`1.0`, `.inf`, `-.inf`, `.nan`, `.NaN`, `1e3`), empty keys (`?\n: x`, `: x`, `{ : x }`) and untagged `<<` are classified and reported at their own line with their file spelling (`<<` stays a string in core schema and reports V02 `unknown key "<<"`).
- **Converted value fidelity on valid and invalid files without `!!omap` / alias keys:** Both `examples/jane-doe/rules.yaml` and `examples/wrenfield-aq/rules.yaml` produce `loadRulesFile().value` deeply identical (including prototypes and `Object.getOwnPropertyNames` order) to `doc.toJS()`, and pass `validate` with exit 0 and empty stderr. All 16 cases in `tests/invalid/` exit 3 with empty stderr and match their `.expected` lines. Own properties named `__proto__`, `constructor`, `toString` and `valueOf` keep `Object.prototype` intact and remain enumerable own properties. Anchors defined inside a non-string key (`? [&x a]`) or in the value under a non-string key (`? [a]\n: &y { k: *sc, ? [b]: 9 }`) resolve properly when aliased elsewhere, preserve shared object identity across multiple aliases (`use1 === use2`), omit inner non-string keys from the converted object, and do not report errors under the unreferenced non-string key itself.
- **Placements, lines, aliases, duplicates, and stderr:** Non-string list, mapping and scalar keys in top-level block and flow mappings, `ledger`, `defaults`, rules (block and flow), nested keys (`? {? [a]: b}`, `? [{? [a]: b}]`), repeated equal list/mapping keys (`? [a]` twice, `? {a: 1, b: 2}` twice), and mappings brought in via `*alias` (reported at the alias's line per §1.1) all report V02 with the right label and line and write zero bytes to stderr. All six 012 review reproductions (A-F1, both A-F2 scripts, A-F3, A-F4, A-F5) match the "Done when" expectations of `docs/tasks/013-key-fixes.md` with empty stderr. Duplicate keys inside ordinary mapping/list keys (`? {a: 1, "a": 2}`, `? [0, {? {b: 1, "b": 2}: 3}]`) and inside values report V16 with the key's name and line.
- **New Scope A tests:** Every new Scope A assertion in `tests/unit/load/load.test.ts`, `tests/unit/validate/fixes.test.ts` and `tests/cli/validate.test.ts` agrees with `docs/DESIGN.md` and `docs/tasks/013-key-fixes.md`; none pins wrong behaviour.
