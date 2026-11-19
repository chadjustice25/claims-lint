> Reviewer's reply, saved as given. It contains no link or path into the maintainer's checkout, so nothing was replaced. The raw run file is kept in the maintainer's private notes.

Scope A — reviewed commit `7ad2e95cf923694af96d213cf3df680013f0674a`.
Files read: `docs/DESIGN.md`, `docs/tasks/007-validate-fixes.md`, `docs/reviews/m0-001-003_verification.md`, `src/rules/{validate,load,schema}.ts`, `tests/unit/validate/{fixes,validate}.test.ts`, `schema/rules.v1.json` (count definition), `package.json`, `.nvmrc`, `checks/npm-check.sh`.

### A-F1 (P0): A positive whole-number fixture count is rejected by an undocumented upper bound

File: `src/rules/validate.ts:610`, `docs/DESIGN.md:166`, `schema/rules.v1.json:261`

Breaks: “**A fixture's `count`** must be a whole number, 1 or more. Anything else is V14, `<id>: count out of range`.” (§1.7)

Shows it:

```sh
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
D="$(mktemp -d)" node --input-type=module -e '
import {writeFileSync} from "node:fs";
import {loadRulesFile} from "./dist/rules/load.js";
import {validateRules} from "./dist/rules/validate.js";
const yaml = `schema: claims-lint/v1
rules:
  - id: JD-001
    type: forbid
    severity: error
    status: candidate
    message: m
    source: {kind: external, ref: r}
    terms: [a]
    fixtures:
      must_fail:
        - text: a
          reason: JD-001 x
          count: 9007199254740992
      must_pass: [{text: b}]
`;
const path = `${process.env.D}/rules.yaml`;
writeFileSync(path, yaml);
const loaded = loadRulesFile(path);
console.log(JSON.stringify(loaded.ok ? validateRules(loaded) : loaded));
'
```

Exit 0; printed:

```json
{"ok":false,"errors":[{"code":"V14","line":14,"message":"JD-001: count out of range"}]}
```

`9007199254740992` is a positive integer exactly representable as a JavaScript number. The validator nevertheless caps `count` at `Number.MAX_SAFE_INTEGER`. The JSON schema specifies `minimum: 1` and no maximum.

Why it matters: A file meeting the documented shape is rejected. This is an existing implementation discrepancy exposed by the new §1.7 text, not a regression introduced by 007. P0 follows the brief’s valid-file-rejection definition; the practical impact is confined to unusually large counts.

Suggested fix: Make the contract consistent: explicitly specify and schema-enforce a safe-integer maximum, or remove the undocumented upper bound.

### A-F2 (P1): An unknown key inside a section selector does not receive the promised V02

File: `src/rules/validate.ts:376`, `src/rules/validate.ts:383`, `docs/DESIGN.md:163`

Breaks: “An unknown key anywhere inside a rule, at any depth, is `in <that rule's id>`.” (§1.7, V02’s label)

Also: “Every error is reported, sorted by line, then by code” (§1.7).

Shows it:

```sh
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
D="$(mktemp -d)" node --input-type=module -e '
import {writeFileSync} from "node:fs";
import {loadRulesFile} from "./dist/rules/load.js";
import {validateRules} from "./dist/rules/validate.js";
const yaml=`schema: claims-lint/v1
rules:
  - id: JD-001
    type: forbid
    severity: error
    status: candidate
    message: m
    source: {kind: external, ref: r}
    terms: [a]
    lines:
      only:
        - section: a
          x: 1
    fixtures:
      must_fail: [{text: a, reason: JD-001 x}]
      must_pass: [{text: b}]
`;
const path=`${process.env.D}/rules.yaml`;
writeFileSync(path,yaml);
const loaded=loadRulesFile(path);
console.log(JSON.stringify(loaded.ok?validateRules(loaded):loaded));
'
```

Exit 0; printed:

```json
{"ok":false,"errors":[{"code":"V19","line":12,"message":"JD-001: invalid lines filter: unknown selector \"section, x\""}]}
```

The promised diagnostic is absent:

```text
V02, line 13, unknown key "x" in JD-001
```

Unlike the other nested mappings, `selectorsAt` never calls `checkKeys`; it converts the entire malformed mapping into V19.

Why it matters: The new “at any depth” contract does not describe the implementation. The file is rejected, but its unknown key is not reported with the specified code, message or location. This behavior also predates 007.

Suggested fix: Validate selector mapping keys, or explicitly document that malformed selector mappings are an exception to V02 and receive only V19.

### A-F3 (P2): The folding tests accept both UTF-16 splitting and unescaped regex matching

File: `tests/unit/validate/fixes.test.ts:196`, `tests/unit/validate/fixes.test.ts:200`, `src/rules/validate.ts:105`

Breaks: “On an `insensitive` rule, an entry names a `near` term when the two are equal under Unicode simple case folding. No other normalisation applies.” (007, Build step 3)

Shows it: Each of these changes, applied alone, passed typechecking and all 83 tests.

**Mutation 1 — before:**

```ts
const x = Array.from(a);
const y = Array.from(b);
```

**After:**

```ts
const x = a.split("");
const y = b.split("");
```

**Mutation 2 — before:**

```ts
const hex = (c.codePointAt(0) as number).toString(16);
return new RegExp(`^\\u{${hex}}$`, "iu").test(d);
```

**After:**

```ts
return new RegExp(`^${c}$`, "iu").test(d);
```

The following reproduces the isolated mutation runs, restoring the temporary source between them:

```sh
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
B="$(mktemp -d)/cl" && mkdir -p "$B" \
  && rsync -a --exclude .git --exclude node_modules --exclude dist ./ "$B/" \
  && ln -s "$PWD/node_modules" "$B/node_modules"

B="$B" python3 - <<'PY'
import os, pathlib, subprocess

b = pathlib.Path(os.environ["B"])
p = b / "src/rules/validate.ts"
original = p.read_text()
changes = [
    (
        "utf16-fold",
        'const x = Array.from(a);\n  const y = Array.from(b);',
        'const x = a.split("");\n  const y = b.split("");',
    ),
    (
        "unescaped-fold",
        'const hex = (c.codePointAt(0) as number).toString(16);\n'
        '    return new RegExp(`^\\\\u{${hex}}$`, "iu").test(d);',
        'return new RegExp(`^${c}$`, "iu").test(d);',
    ),
]
try:
    for name, before, after in changes:
        assert original.count(before) == 1
        p.write_text(original.replace(before, after))
        r = subprocess.run(
            "npx tsc -p tsconfig.json --noEmit && npx vitest run",
            shell=True, cwd=b, text=True,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        )
        print(name, "exit", r.returncode, "\n" + r.stdout)
        p.write_text(original)
finally:
    p.write_text(original)
PY
```

Observed tails:

```text
utf16-fold exit 0
 Test Files  4 passed (4)
      Tests  83 passed (83)
   Start at  21:49:34
   Duration  564ms (tests 69%, import 17%, transform 13%, worker 2%)

unescaped-fold exit 0
 Test Files  4 passed (4)
      Tests  83 passed (83)
   Start at  21:49:35
   Duration  574ms (tests 68%, import 17%, transform 13%, worker 2%)
```

Why it matters: The first mutation breaks folding of supplementary-plane letters such as `"\u{10400}"` and `"\u{10428}"`. The second makes `"."` match `"a"` and can throw when compiling `"["`. Neither the sigma test nor the full-folding rejection test distinguishes these implementations from correct literal simple folding.

Suggested fix: Add validator-level cases for supplementary-plane case pairs, `"."` versus `"a"`, and `"["` versus `"]"`. Assert the complete V13 error for rejected pairs.

### A-F4 (P2): The allow-id tests cannot distinguish the entry’s line from its id’s line

File: `tests/unit/validate/fixes.test.ts:91`, `tests/unit/validate/fixes.test.ts:101`, `tests/unit/validate/fixes.test.ts:115`

Breaks: “The line is the line of that entry's `id` value.” (007, Build step 1)

Shows it: Both mutations below passed independently.

**Duplicate-id mutation — before:**

```ts
bad(valueLine(join(ePath, "id"), eLine), n, `duplicate allow id "${id}"`);
```

**After:**

```ts
bad(eLine, n, `duplicate allow id "${id}"`);
```

**Prefix-error mutation — before:**

```ts
bad(valueLine(join(ePath, "id"), eLine), n, `id must start with "${ruleId}-"`);
```

**After:**

```ts
bad(eLine, n, `id must start with "${ruleId}-"`);
```

Command:

```sh
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
B="$(mktemp -d)/cl" && mkdir -p "$B" \
  && rsync -a --exclude .git --exclude node_modules --exclude dist ./ "$B/" \
  && ln -s "$PWD/node_modules" "$B/node_modules"

B="$B" python3 - <<'PY'
import os, pathlib, subprocess

b = pathlib.Path(os.environ["B"])
p = b / "src/rules/validate.ts"
original = p.read_text()
changes = [
    (
        "duplicate-id-entry-line",
        'bad(valueLine(join(ePath, "id"), eLine), n, `duplicate allow id "${id}"`);',
        'bad(eLine, n, `duplicate allow id "${id}"`);',
    ),
    (
        "prefix-entry-line",
        'bad(valueLine(join(ePath, "id"), eLine), n, `id must start with "${ruleId}-"`);',
        'bad(eLine, n, `id must start with "${ruleId}-"`);',
    ),
]
try:
    for name, before, after in changes:
        assert original.count(before) == 1
        p.write_text(original.replace(before, after))
        r = subprocess.run(
            "npx tsc -p tsconfig.json --noEmit && npx vitest run",
            shell=True, cwd=b, text=True,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        )
        print(name, "exit", r.returncode, "\n" + r.stdout)
        p.write_text(original)
finally:
    p.write_text(original)
PY
```

Observed tails:

```text
duplicate-id-entry-line exit 0
 Test Files  4 passed (4)
      Tests  83 passed (83)
   Start at  21:49:32
   Duration  613ms (tests 60%, import 21%, transform 17%, worker 1%)

prefix-entry-line exit 0
 Test Files  4 passed (4)
      Tests  83 passed (83)
   Start at  21:49:37
   Duration  574ms (tests 68%, import 17%, transform 13%, worker 2%)
```

Why it matters: Every duplicate fixture places `id` first, so entry and id locations coincide. The prefix-exclusion test additionally discards code and line with `e.map((x) => x[2])`. Errors would point to the wrong line when another field precedes `id`.

Suggested fix: Put the later entry’s `id` after another field, preferably with its value on a separate line, and assert complete `[code, line, message]` tuples for both duplicate and prefix errors.

### A-F5 (P2): “V08 once per rule” tests allow suppression across different rules

File: `tests/unit/validate/fixes.test.ts:124`, `src/rules/validate.ts:560`

Breaks: “**V08 is reported at most once per rule**” (007, Build step 2), together with “Every error is reported” (DESIGN.md §1.7).

Shows it: Move the flag from inside `fixturesAt` to its enclosing `validateRules` scope.

**Before:**

```ts
  const fixturesAt = (
```

and, inside that function:

```ts
    let v08 = false;
```

**After:**

```ts
  let v08 = false;
  const fixturesAt = (
```

Delete the inner declaration.

Command:

```sh
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
B="$(mktemp -d)/cl" && mkdir -p "$B" \
  && rsync -a --exclude .git --exclude node_modules --exclude dist ./ "$B/" \
  && ln -s "$PWD/node_modules" "$B/node_modules"

B="$B" python3 - <<'PY'
import os, pathlib, subprocess

b = pathlib.Path(os.environ["B"])
p = b / "src/rules/validate.ts"
original = p.read_text()
mutated = original.replace(
    "    let v08 = false;\n", ""
).replace(
    "  const fixturesAt = (",
    "  let v08 = false;\n  const fixturesAt = (",
)
try:
    p.write_text(mutated)
    r = subprocess.run(
        "npx tsc -p tsconfig.json --noEmit && npx vitest run",
        shell=True, cwd=b, text=True,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
    )
    print("shared-v08 exit", r.returncode, "\n" + r.stdout)
finally:
    p.write_text(original)
PY
```

Observed tail:

```text
shared-v08 exit 0
 Test Files  4 passed (4)
      Tests  83 passed (83)
   Start at  21:51:23
   Duration  610ms (tests 67%, import 17%, transform 14%, worker 2%)
```

Why it matters: After the first rule emits V08, another rule’s empty fixture mapping no longer produces its V08. The new tests use one rule per validation call, so they verify deduplication but not its scope.

Suggested fix: Validate two distinct rules with empty fixture mappings in one file and assert both complete errors.

## Questions

1. **Must valid-input controls fail before the fix?**  
   007 says: “Each new test fails on the code as it was before your change.” Running `fixes.test.ts` against `90c545f` produced **8 failed, 6 passed**. The six passing tests cover distinct allow ids, prefix exclusion, one empty fixture list, sensitive-rule matching, sensitive defaults, and rejection of full folding. These are useful controls whose behavior should remain unchanged. Should the requirement instead apply to regression tests for newly corrected behavior?

2. **Does V19 replace or accompany V02 inside selector mappings?**  
   The “unknown key anywhere inside a rule, at any depth” sentence overlaps the V19 row for “a selector other than `dated`, `top_block` or `{ section: ... }` (§2.5).” A-F2 applies the unconditional V02 wording. If V19 is intended to replace it, the exception needs stating.

3. **What represents a non-string `<selector>`?**  
   The exact-message table specifies `unknown selector "<selector>"`, but does not define rendering for mappings. The implementation prints their keys—`"section, x"` in A-F2—rather than the mapping or offending value. Which representation is contractual?

4. **Which detail covers present but wrongly typed allow fields?**  
   The table associates `missing "<key>"` with “`id`, `reason` or `fixture` is missing or blank, or `terms` is missing or an empty list.” The code also uses that phrase for numeric ids and scalar `terms`. Should those conditions be added explicitly?

## Where I looked and what I ran

**Inspection**

- Read the files listed at the start; examined `git diff 90c545f 67dc209` in full and `git diff bdc223f 90c545f -- docs/DESIGN.md`.
- Used `cat`, `sed`, `nl -ba` and `rg` for source, specification and line references. These reads exited 0 except the initial `rg --files -g AGENTS.md …`, which exited 1 because it found no matching file.
- Initial `node -v`: exit 0, `v22.23.1`. All builds, tests and validator probes subsequently used the prescribed PATH and Node `v24.22.3`.
- Checked the checkpoint-handoff skill; created no handoff because the review expressly prohibited file output.

**Execution**

| Command/run | Exit | Result / last output |
|---|---:|---|
| `npm run build && npm run check` | 0 | 4 files, 83 tests passed; `Duration 574ms (tests 72%, import 22%, transform 4%, worker 2%)` |
| Count reproduction in A-F1 | 0 | V14 at line 14 |
| Selector reproduction in A-F2 | 0 | V19 at line 12; no V02 |
| §1.7 bullet/detail matrix via `node --input-type=module -e` | 0 | `DETAIL MATRIX COMPLETE` |
| V08, Unicode and case-precedence probes via `node --input-type=module -e` | 0 | `CASE MATRIX 32 passed` |
| Five isolated mutations, each with `npx tsc -p tsconfig.json --noEmit && npx vitest run` | 0 each | **All five survived; 83/83 tests passed each time** |
| `npx vitest run tests/unit/validate/fixes.test.ts` against temporary pre-007 source | 1 | 8 failed, 6 passed; `Duration 492ms (tests 40%, transform 33%, import 25%, worker 2%)` |
| `npx tsc -p tsconfig.json && npx vitest run` against temporary pre-007 source | 1 | 8 failed, 75 passed; `Duration 564ms (tests 73%, import 19%, transform 6%, worker 2%)` |
| Initial 73-input differential probe | 1 | Review-script assertion failed: it incorrectly treated the earliest **sorted** V08 as the original first-emitted V08 |
| Corrected differential probe, checking V08 locations separately | 0 | `DIFFERENTIAL 73 inputs; 38 changed; only requested diagnostic changes found (V08 lines checked separately)` |
| Final `git status --porcelain && git diff --exit-code && git rev-parse HEAD` | 0 | Status/diff empty; HEAD `7ad2e95cf923694af96d213cf3df680013f0674a` |

**Checks that found no additional defect**

- Every V13/V19 detail-table row was exercised. No unlisted detail template was found.
- Missing required strings, blank/non-string values, missing `max`, missing/blank `approved.by`, and missing/empty `near.terms` produced the prescribed diagnostics in the tested cases.
- Unknown-key labels matched the new wording at the tested mapping levels except section selectors.
- Duplicate ids: adjacent and nonadjacent duplicates, later-entry numbering, distinct-id acceptance and exclusion of invalid prefixes behaved correctly.
- All nine missing/empty/present fixture-list combinations behaved correctly. With a compact probe layout, reported V08 lines were:

  | `must_fail` \ `must_pass` | Missing | Empty | Present |
  |---|---:|---:|---:|
  | Missing | 10 | 11 | 11 |
  | Empty | 11 | 11 | 11 |
  | Present | 11 | 12 | Valid |

  The fixtures mapping began at line 10 for `{}`, otherwise its first child began at line 11. A malformed present fixture still emitted V03 alongside V08.

- Thirty-two case-precedence combinations covered both `forbid` and `ceiling`, including invalid rule/default case values and their fallback behavior.
- Seventeen Unicode/literal probes covered supplementary-plane letters, sigma, sharp-s, dotted capital I, Kelvin sign, long-s, combining marks, full-width characters, regex metacharacters, unequal lengths and embedded newlines. The current implementation matched the expected results.
- The 73-input differential check found no unintended acceptance or diagnostic changes outside the three requested fixes. This was bounded coverage, not exhaustive input enumeration.
- No command remained blocked or unrun. No checkout file was changed except permitted build output in `dist/`.