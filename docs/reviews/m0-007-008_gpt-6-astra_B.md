> Reviewer's reply, saved as given. It contains no link or path into the maintainer's checkout, so nothing was replaced. The raw run file is kept in the maintainer's private notes.

Scope B — reviewed `7ad2e95cf923694af96d213cf3df680013f0674a`.
Files read: `docs/DESIGN.md` (§§1.1–1.7, 4.5, 5.1, 9.3); `docs/tasks/{007-validate-fixes,008-test-hardening}.md`; `docs/reviews/m0-001-003_verification.md`; `src/cli.ts`; `src/rules/{load,validate,schema}.ts`; `schema/rules.v1.json`; `tests/cli/skeleton.test.ts`; `tests/unit/load/load.test.ts`; `tests/unit/validate/{validate.test,fixes.test,examples}.ts`; `tests/setup/build.ts`; `checks/npm-check.sh`; `package.json`; `.nvmrc`; `tsconfig.json`; `vitest.config.ts`.

### B-F1 (P2): Missing `must_fail` still has no independent rejection test

File: `tests/unit/validate/validate.test.ts:289`, `src/rules/validate.ts:562`

Breaks: “no `must_fail` or no `must_pass`” (DESIGN.md §1.7, V08 condition).

Shows it: The following exact replacement survives type checking and all **83 tests**:

```diff
 const l = v[k];
+if (k === "must_fail" && !has(v, k) && has(v, "must_pass")) continue;
```

It skips validation only when `must_fail` is absent and `must_pass` exists. The new empty-list test cannot reach this branch; the `fixtures: {}` test still gets its V08 from missing `must_pass`.

All mutation commands below use this shared reproduction setup. It creates a throwaway copy, runs the required command, and restores each changed file before returning:

```bash
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
ROOT="$PWD"
B="$(mktemp -d)/cl"
mkdir -p "$B"
rsync -a --exclude .git --exclude node_modules --exclude dist ./ "$B/"
ln -s "$ROOT/node_modules" "$B/node_modules"

try_change() (
  file="$1"
  before="$2"
  after="$3"
  old_test="${4:-}"
  cp "$ROOT/$file" "$B/$file"

  python3 - "$B/$file" "$before" "$after" <<'PY'
from pathlib import Path
import sys
p = Path(sys.argv[1])
s = p.read_text()
assert sys.argv[2] in s
p.write_text(s.replace(sys.argv[2], sys.argv[3]))
PY

  test_file=tests/unit/validate/validate.test.ts
  if [ "$old_test" = old ]; then
    git -C "$ROOT" show "67dc209:$test_file" > "$B/$test_file"
  fi

  (cd "$B" && npx tsc -p tsconfig.json --noEmit && npx vitest run)
  result=$?

  cp "$ROOT/$file" "$B/$file"
  if [ "$old_test" = old ]; then
    cp "$ROOT/$test_file" "$B/$test_file"
  fi
  return "$result"
)
```

The mutation invocation is:

```bash
try_change src/rules/validate.ts \
  'const l = v[k];' \
  'const l = v[k];
      if (k === "must_fail" && !has(v, k) && has(v, "must_pass")) continue;'
```

Observed exit **0**; final summary:

```text
 Test Files  4 passed (4)
      Tests  83 passed (83)
   Duration  547ms (tests 70%, import 17%, transform 12%, worker 1%)
```

A direct probe also confirmed that the mutant returns `ok: true` with `must_fail: []` for the missing-key case; unchanged source returns V08. The complete probe script appears under the audit below.

Why it matters: A change that accepts a malformed rules file remains invisible to the suite. This is a test defect, not a claim that the reviewed validator currently accepts that file.

Suggested fix: Add a case deleting only the `must_fail` key and its list while retaining a valid `must_pass`. Assert the entire V08 error list. Add the symmetric missing-`must_pass` case.

### B-F2 (P2): Replacing the validator sort test removed coverage of line precedence

File: `tests/unit/validate/validate.test.ts:496`, `src/rules/validate.ts:980`

Breaks: “Every error is reported, sorted by line, then by code” (DESIGN.md §1.7).

Shows it: Both following replacements survive all 83 current tests.

First, remove ordering between different lines entirely:

```bash
try_change src/rules/validate.ts \
  'errors.sort((a, b) => a.line - b.line || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));' \
  'errors.sort((a, b) => a.line === b.line ? (a.code < b.code ? -1 : a.code > b.code ? 1 : 0) : 0);'
```

Exit **0**:

```text
 Test Files  4 passed (4)
      Tests  83 passed (83)
   Duration  560ms (tests 69%, import 17%, transform 12%, worker 1%)
```

Second, sort two-error results by code regardless of their lines:

```bash
try_change src/rules/validate.ts \
  'errors.sort((a, b) => a.line - b.line || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));' \
  'errors.sort((a, b) => (errors.length === 2 ? 0 : a.line - b.line) || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));'
```

Exit **0**:

```text
 Test Files  4 passed (4)
      Tests  83 passed (83)
   Duration  579ms (tests 66%, import 19%, transform 12%, worker 2%)
```

I then applied that same second mutation with the previous version of `validate.test.ts`:

```bash
try_change src/rules/validate.ts \
  'errors.sort((a, b) => a.line - b.line || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));' \
  'errors.sort((a, b) => (errors.length === 2 ? 0 : a.line - b.line) || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));' \
  old
```

Exit **1**:

```text
 FAIL  tests/unit/validate/validate.test.ts > reporting > sorts errors on the same line by code
 Test Files  1 failed | 3 passed (4)
      Tests  1 failed | 78 passed (79)
   Duration  552ms (tests 70%, import 18%, transform 11%, worker 2%)
```

The old test was misnamed, but its expected `V04` before `V03` checked that an earlier line overrides code order. The replacement checks only a tie.

Why it matters: The suite now accepts a regression the previous test rejected. Its remaining cross-rule ordering test receives errors already discovered in line order.

Suggested fix: Keep the new same-line test, restore the old case under an accurate name, and add a rule whose fields produce errors in discovery order opposite to source-line order.

### B-F3 (P2): Schema comparison misses deleted enums and contradictory constraints

File: `tests/unit/validate/validate.test.ts:584`, `tests/unit/validate/validate.test.ts:605`, `schema/rules.v1.json:150`

Breaks: “Add a test that walks the whole schema, collects every `enum` with its path, and compares each with its constant in `schema.ts`, same members in any order:” (008, Build step 4); the required severity values are “`error` or `advisory`” (DESIGN.md §1.3).

Shows it: Each following change was applied alone; each passed type checking and **83/83 tests**.

Delete severity’s enum:

```bash
try_change schema/rules.v1.json \
  '"severity": { "enum": ["error", "advisory"] }' \
  '"severity": {}'
```

Retain the correct enum but prohibit `advisory` through an additional constraint:

```bash
try_change schema/rules.v1.json \
  '"severity": { "enum": ["error", "advisory"] }' \
  '"severity": { "enum": ["error", "advisory"], "const": "error" }'
```

Change the schema identifier:

```bash
try_change schema/rules.v1.json \
  '"schema": { "const": "claims-lint/v1" }' \
  '"schema": { "const": "claims-lint/v2" }'
```

Broaden the known-limit pattern:

```bash
try_change schema/rules.v1.json \
  '"pattern": "^L[1-9]$"' \
  '"pattern": "^L[0-9]$"'
```

Observed final summaries:

| Mutation | Exit | Test summary | Last nonblank line |
|---|---:|---|---|
| Deleted severity enum | 0 | `83 passed (83)` | `Duration 550ms (tests 75%, import 17%, transform 6%, worker 2%)` |
| Added severity const | 0 | `83 passed (83)` | `Duration 546ms (tests 75%, import 17%, transform 5%, worker 2%)` |
| Changed schema const | 0 | `83 passed (83)` | `Duration 542ms (tests 76%, import 17%, transform 5%, worker 2%)` |
| Broadened limit pattern | 0 | `83 passed (83)` | `Duration 547ms (tests 74%, import 18%, transform 6%, worker 2%)` |

There are 14 enums. Removing one leaves 13, satisfying `found.length > 10`; the remaining loop never visits the deleted constraint. A contradictory `const` does not change the collected enum at all.

The const and additional-pattern probes are adjacent coverage gaps requested by this review; step 4 explicitly requires only enum comparisons and the rule-ID pattern.

Why it matters: The schema can silently accept unsupported values or reject supported values while the schema-consistency suite remains green. These mutations affect the editor schema; they do not change the runtime validator.

Suggested fix: Assert the exact expected enum paths as well as their values. Check exported const/pattern constraints, and add schema acceptance/rejection cases so additional contradictory constraints cannot escape structural comparisons.

### B-F4 (P2): Loader sort tests accept lexical rather than numeric line ordering

File: `tests/unit/load/load.test.ts:342`, `src/rules/load.ts:202`

Breaks: “Every error is reported, sorted by line, then by code” (DESIGN.md §1.7).

Shows it:

```bash
try_change src/rules/load.ts \
  '(a.line ?? Infinity) - (b.line ?? Infinity)' \
  'String(a.line ?? Infinity).localeCompare(String(b.line ?? Infinity))'
```

Exit **0**:

```text
 Test Files  4 passed (4)
      Tests  83 passed (83)
   Duration  547ms (tests 70%, import 17%, transform 12%, worker 2%)
```

The new cross-line test uses lines 1 and 3. Both numerical and lexical sorting produce that order. The direct probe below places errors on lines 2 and 11:

```text
unchanged: V20 line 2, V16 line 11
mutant:   V16 line 11, V20 line 2
```

Why it matters: Sorting line numbers as strings produces incorrect diagnostics once line-number widths differ, without failing any test.

Suggested fix: Extend the out-of-order parser fixture to put its errors on lines such as 2 and 11, asserting the complete error list.

### B-F5 (P2): Rule-line assertions cover only approved rules

File: `tests/unit/validate/validate.test.ts:102`, `tests/unit/validate/validate.test.ts:124`, `src/rules/validate.ts:884`, `src/rules/validate.ts:926`, `src/rules/validate.ts:962`

Breaks: “Rule lines” (008, Build step 3). The underlying field is documented as “Line of the rule’s `- id:` item, for later error messages.” (`src/rules/schema.ts`, `RuleBase.line`).

Shows it: Replace all three typed-rule constructions:

```bash
try_change src/rules/validate.ts \
  'type, id, line,' \
  'type, id, line: status === "approved" ? line : 0,'
```

Exit **0**:

```text
 Test Files  4 passed (4)
      Tests  83 passed (83)
   Duration  553ms (tests 69%, import 17%, transform 12%, worker 2%)
```

Both examples whose lines are now asserted contain only approved rules. Candidate and retired rules are exercised elsewhere, but their returned lines are not checked. The direct probe returned `["JD-001", 0]` for a candidate rule beginning on line 3.

For comparison, changing only `WL-003`’s line to zero **was caught** by “records the line of every Wrenfield rule.” The requested example coverage is present; status coverage is the remaining gap.

Why it matters: Incorrect line metadata for candidate and retired rules can pass the suite and later misdirect diagnostics.

Suggested fix: Assert returned lines for candidate and retired rules too, preferably parameterizing one valid rule across all three statuses.

## Questions

- DESIGN.md §1.7 says “Every error is reported, sorted by line, then by code”. What order is required when both line and code tie? Existing assertions sometimes pin discovery order, but that third ordering criterion is not specified.
- DESIGN.md §5.1 says “`--version` prints one line, which is also its result line: `PASS claims-lint version: 1.1.0`.” Is the contract the literal version or the current package version? Replacing `return pkg.version;` with `return "1.1.0";` passes. I have **not** counted that as a defect: it produces the exact currently required output.

## Where I looked and what I ran

**Checkout and environment.** `git rev-parse HEAD` exited 0 and printed `7ad2e95cf923694af96d213cf3df680013f0674a`. Initial `node -v` printed `v22.23.1`; every build, suite and runtime probe subsequently used the prescribed PATH and Node `v24.22.3`. Initial and final `git status --porcelain` were empty. Final `git diff --exit-code` exited 0 with no output.

**Inspection.** Read every file listed on the second line. Examined the complete `git diff 67dc209 7ad2e95` and the previous validator and loader tests using `git show 67dc209:<path>`. Used `cat`, `sed`, `nl`, and `rg` to inspect the cited definitions and assertions. These reads exited 0; the initial `rg --files -g AGENTS.md` search exited 1 because it found no matching file. The ancestor-instruction check produced no content. No checkout file was edited, and no writing Git command was run.

**Baseline and restored checks:**

| Command | Exit | Last nonblank line |
|---|---:|---|
| `npm run check` | 0 | `Duration 567ms (tests 73%, import 20%, transform 4%, worker 2%)` |
| Gate command below | 0 | `PASS npm-check: type check clean, 83 tests passed in 4 files; ownership not checked (HARNESS_OWNED unset)` |
| Restored copy: `npx tsc -p tsconfig.json --noEmit && npx vitest run` | 0 | `Duration 580ms (tests 75%, import 18%, transform 6%, worker 1%)` |

Gate command:

```bash
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"
```

Every suite run rebuilt `dist/` through `tests/setup/build.ts`; CLI mutations therefore exercised freshly compiled code.

**Required mutations.** Each was applied alone and restored before the next. Every one type-checked; every suite exited **1**.

| Mutation | Exact change | Failing tests | Final test summary / duration |
|---|---|---|---|
| M1 | Validator comparator becomes `a.line - b.line` | Validator “sorts errors on the same line by code” | `1 failed \| 82 passed (83)` / 618ms |
| M2 | Validator code comparator becomes `(a.code < b.code ? 1 : a.code > b.code ? -1 : 0)` | Same validator test | `1 failed \| 82 passed (83)` / 576ms |
| M3 | Loader `errors.sort(` → `[...errors].sort(` | Both new loader sort tests | `2 failed \| 81 passed (83)` / 593ms |
| M4 | Loader code comparator becomes `(a.code < b.code ? 1 : a.code > b.code ? -1 : 0)` | Loader “sorts errors on the same line by code” | `1 failed \| 82 passed (83)` / 554ms |
| M5 | All three `type, id, line,` → `type, id, line: 0,` | “applies defaults after validation”; “records the line of every Wrenfield rule” | `2 failed \| 81 passed (83)` / 560ms |
| M6 | Severity enum → `["error", "bogus_severity"]` | “has the enum values schema.ts exports, wherever an enum appears” | `1 failed \| 82 passed (83)` / 559ms |
| M7 | Version template gains `claims-lint banner\n` before its existing text | “--version prints the package version” | `1 failed \| 82 passed (83)` / 557ms |
| M8 | `!Array.isArray(l) \|\| l.length === 0` → `!Array.isArray(l) \|\| (l.length === 0 && k === "must_pass")` | New “V08 empty must_fail”; existing “two empty lists give one error at the first list” | `2 failed \| 81 passed (83)` / 562ms |

For every row, the command was:

```bash
(cd "$B" && npx tsc -p tsconfig.json --noEmit && npx vitest run)
```

**Additional mutations:**

| Change tried independently | Exit | Result |
|---|---:|---|
| Skip absent `must_fail` when `must_pass` exists | 0 | 83 passed; B-F1 |
| Validator compares codes only when lines tie, otherwise returns zero | 0 | 83 passed; B-F2 |
| Validator sorts two-error results by code alone | 0 | 83 passed; B-F2 |
| Same mutation with previous validator test file | 1 | 1 failed, 78 passed; removed test catches it |
| Delete severity enum | 0 | 83 passed; B-F3 |
| Add severity `const: "error"` | 0 | 83 passed; B-F3 |
| Schema identifier const becomes `claims-lint/v2` | 0 | 83 passed; B-F3 |
| Limit pattern becomes `^L[0-9]$` | 0 | 83 passed; B-F3 |
| Loader compares stringified line numbers | 0 | 83 passed; B-F4 |
| Non-approved rules get line zero | 0 | 83 passed; B-F5 |
| Only `WL-003` gets line zero | 1 | Wrenfield line test fails; 82 pass; final duration 564ms |
| Version template gains a trailing `\n` | 1 | Version test fails; 82 pass; final duration 567ms |
| After stdout write, add `if (result.line.includes(" version:")) process.stderr.write("x\n");` | 1 | Version test fails; 82 pass; final duration 539ms |
| `return pkg.version;` → `return "1.1.0";` | 0 | 83 passed; currently equivalent output; final duration 556ms |

**Direct probes.** This is the complete runtime script used, first from the unchanged checkout and then from the relevant rebuilt mutation copy. YAML files were placed in a directory created by `mktemp -d`. Every invocation exited 0.

```bash
export PATH="$HOME/.nvm/versions/node/v24.22.3/bin:$PATH"
export PROBE_DIR="$(mktemp -d)"
node --input-type=module -e '
import { writeFileSync } from "node:fs";
import { loadRulesFile } from "./dist/rules/load.js";
import { validateRules } from "./dist/rules/validate.js";

const base = `schema: claims-lint/v1
rules:
  - id: JD-001
    type: forbid
    severity: error
    status: candidate
    message: m
    source: { kind: external, ref: r }
    terms: [a]
    fixtures:
      must_fail: [{ text: a, reason: "JD-001 x" }]
      must_pass: [{ text: b }]
`;

const cases = {
  order: base.replace("    severity: error", "    terms: []")
             .replace("    terms: [a]", "    severity: x"),
  line: base,
  missing: base.replace(
    "      must_fail: [{ text: a, reason: \"JD-001 x\" }]\n", ""
  ),
  loader: "\na: !nope 1\n" + "\n".repeat(7) + "b: 1\nb: 2\n",
};

for (const [name, yaml] of Object.entries(cases)) {
  const file = process.env.PROBE_DIR + "/" + name + ".yaml";
  writeFileSync(file, yaml);
  const loaded = loadRulesFile(file);
  const result = loaded.ok ? validateRules(loaded) : loaded;
  console.log(name, JSON.stringify(result.ok ? {
    ok: true,
    lines: result.rules.rules.map(r => [r.id, r.line]),
    must_fail: result.rules.rules[0].fixtures.must_fail
  } : result.errors));
}
'
```

Relevant observed results:

| Probe | Unchanged source | Corresponding surviving mutation |
|---|---|---|
| `order` | V05 line 5, then V03 line 9 | V03 line 9, then V05 line 5 |
| `line` | `["JD-001",3]` | `["JD-001",0]` |
| `missing` | V08 line 11, `JD-001: needs at least one must_fail and one must_pass fixture` | `ok: true`, `must_fail: []` |
| `loader` | V20 line 2, then V16 line 11 | V16 line 11, then V20 line 2 |

An initial probe used errors already in discovery order and loader lines 1 and 11; it did not distinguish the sort mutations. I corrected those inputs to the script above before drawing the conclusions.

**Expected values checked independently.** Splitting the example strings into physical lines, rather than asking the validator for its own expectations, produced:

```text
[["JD-001",14],["JD-002",42],["JD-003",69],["JD-004",116],["JD-007",158]]
[["WL-001",14],["WL-002",36],["WL-003",72],["WL-004",101],["WL-005",125]]
```

The command exited 0:

```bash
node --input-type=module -e '
import { JANE_DOE, WRENFIELD } from "./tests/unit/validate/examples.ts";
for (const s of [JANE_DOE, WRENFIELD])
  console.log(JSON.stringify(s.split("\n").flatMap((l, i) =>
    /^  - id: /.test(l) ? [[l.trim().slice(6), i + 1]] : []
  )));
'
```

I found no incorrect new expected value. Both loader error lists, the validator’s same-line V03/V04 order, the empty-`must_fail` expectation, and exact version output agree with 008. The version helper retains its empty-stderr assertion. No other removed assertion showed a demonstrated loss beyond B-F2.

No required command was blocked. I did not run `npm install` or `npm ci`, as prohibited, and did not review or mutate the process-level fault listeners.