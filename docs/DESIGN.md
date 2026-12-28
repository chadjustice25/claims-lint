# claims-lint: design, version 1.1

claims-lint checks any text that makes claims (a product page, a press release, release notes, a grant application, an investor update, a label, a résumé, a draft written by a person or a model) against the mechanical part of a **claims ledger**: a table, kept by whoever owns the claims, of what may and may not be said about a subject. The subject can be a product, a study, an organisation, a service or a person. The rules live in a YAML file beside the ledger and point back to its rows. The tool makes no model calls.

This is the only design document for claims-lint. Everything a builder needs is here or in the work order for the task. Every name in the examples (Jane Doe, Larkspur Analytics, Quillon Talent, Wrenfield Labs, the AQ-2) is invented (§9.3).

**Conventions**

- Every "must" ends with the check that enforces it: a test ID (`T-...`, listed in §8) or a public-readiness check (`P...`, §9.6). A statement no command can check is labelled **advisory**.
- **must_fail fixture:** text the rule must reject, with the exact reason asserted. **must_pass fixture:** text the rule must accept.
- Rule IDs in this repo's examples and tests start with `JD-` (the Jane Doe résumé example, §1.8) or `WL-` (the Wrenfield Labs product example, §1.9).
- Exit codes: `0` PASS, `1` FAIL, `3` ERROR. Nothing else, ever (T-EXIT-01 to T-EXIT-08).
- Design bias, applied everywhere below: **when the engine is unsure, it reports.** An ambiguous boundary widens a window rather than narrowing it; an unparseable input is ERROR rather than PASS. A false positive is visible and costs a reread; a false negative is invisible.

---

## 0. What it is, and what it does not do

claims-lint lints text against literal rules. Its four rule types are `forbid`, `require_with` and `ceiling`, all in this version, and `status_gate`, reserved for the next (§0.2). It has a `selftest` that runs every rule's own fixtures, a mutation check that proves the fixtures pin each part of each rule, and a "no silent zero" policy: a run that checked nothing is ERROR, never PASS. Every rule is approved by a person before `check` runs it.

### 0.1 Non-goals

Stated in the README under `## What this does not do`. L1 to L5, L8 and L9 are each backed by a `known_limits` fixture (§6.2); L6 and L7 by the tests named beside them.

- L1. It does not judge truth. It enforces the rules it has and misses every claim it has no rule for.
- L2. It does not understand negation. "I am not fluent in Spanish" fires the same rule as "I am fluent in Spanish".
- L3. It does not follow references across sentences. "I speak Spanish. I am fluent." passes.
- L4. It does not recognise paraphrase or synonyms ("by myself" is not "single-handedly").
- L5. It does not parse vague quantities ("many engineers", "a large team", "all-day"), currency amounts or magnitude suffixes ("$2M", "5k users"), and it takes some counts from 1900 to 2099 for years ("in 2000 private homes").
- L6. It reads `.txt`, `.md` and stdin only. `.docx` and `.pdf` are converted outside the tool (T-NSZ-07).
- L7. No model calls, no network, no telemetry, no rewriting (T-NET-01, a partial check, labelled as such).
- L8. It does not detect lookalike letters: a Cyrillic "о" inside a Latin word defeats a term (T-ADV-15).
- L9. Its built-in language knowledge is English: the number words of §4.10 and the abbreviation list of §4.6. Terms in any language match literally, and a rules file can extend the abbreviation list, but "seis engineers" is not read as a number.

### 0.2 Not in this version

Each is rejected or reserved so that using it is an error, never a silent no-op.

| Feature | Status in v1.1 |
|---|---|
| `status_gate` rule type | `type: status_gate` is V03 (§1.7). V11 is reserved for it. IDs JD-005 and JD-006 are left unused for its examples |
| `--between` (a delimiter pair as a scope) | Not a flag; an unknown flag is exit 3. NSZ-12 is reserved |
| `regex` patterns | A `regex` key is V05. V07, V09 and NSZ-13 are reserved |
| `ledger_section` as a `source.kind` | Not a valid kind (V03) |
| `section` and `file` windows | Not valid `window` values (V03) |
| A server mode for editors and agents | Not built |
| A JavaScript API for other programs to import | Not exported. Other programs run the CLI and read the JSON report (§5.4), which is the stable integration surface |

### 0.3 Domain neutrality

claims-lint knows nothing about any field. Everything specific to a domain, such as which words are forbidden, which qualifier a claim needs or which number is the ceiling, lives in the rules file, and a rule is approved by the person who owns the claims. The two shipped examples are deliberately from different fields: a person's résumé (§1.8) and a consumer product's marketing copy (§1.9). Every engine feature is tested on at least one of them, and the test plan (§8) uses neither field's vocabulary inside the engine.

Built-in knowledge is limited to text mechanics: Unicode normalisation (§4.2), Markdown structure (§4.3), sentence boundaries (§4.6), English number words (§4.10) and dated lines (§2.5). The English-only parts are limit L9. Column names in the ledger are configurable (§1.2), so a ledger kept by a compliance team, a lab or a product team does not have to use this document's headings. Proofline, the maintainer's portfolio project, will use claims-lint. It will run the CLI and read the JSON report like any other caller, and nothing in this repo is built for it alone.

**advisory:** no command can prove the engine holds no domain vocabulary; the README states this rule and a reviewer checks new code against it.

---

## 1. Rules-file schema (YAML)

### 1.1 Parsing

- YAML 1.2 core schema, so `no`, `on` and `yes` stay strings and dates stay strings (T-VAL, V17).
- Duplicate keys in any mapping are an error, not "last one wins" (V16; T-ADV-08).
- Unknown keys are an error, so a typo such as `ledger_rwo` cannot silently disable a field (V02).
- Every key is a string. A key that YAML reads as something else is an unknown key (V02) in any mapping that is checked, even where any name would do, as under `source.hashes`. It is reported at its own line or, inside an alias, at the alias's line. That covers a list or mapping used as a key (`? [a, b]`), an alias used as a key (`*name : x`) whatever it names, and a key that the core schema reads as null, a boolean or a number (`null`, `~`, `TRUE`, `0x10`, `1.0`). The message prints such a key as the file writes it, not as YAML reads it: `TRUE` stays `TRUE`, `0x10` stays `0x10` and an alias stays `*name`. An anchor, a tag or quotes on such a scalar key are not printed. A list or mapping is printed in YAML's flow form on one line and without comments, so `? [a, b]` prints as `[ a, b ]`. Such a key never matches a known key or a column name, two equal list or mapping keys are two V02s, and nothing under such a key is checked. Quoting a key that has no tag makes it a string: `"1.0":` is the key `1.0`, while `!!float "1.0":` is a number.
- The file is UTF-8. A BOM is accepted and ignored.
- Anchors and aliases are allowed. An alias (`*name`) is validated as if the value it names were written where the alias stands, and an error inside that value is reported at the alias's line. A merge key (`<<`) is not part of the core schema, so it is an unknown key (V02).
- The only tags are the core schema's own: `!!str`, `!!int`, `!!float`, `!!bool`, `!!null`, `!!seq` and `!!map`. Any other tag is V20, YAML 1.1's `!!binary`, `!!merge`, `!!omap`, `!!pairs`, `!!set` and `!!timestamp` included, and so is a core tag on a scalar it does not fit (`!!int "x"`, or `!!float 3`, which has no decimal point).
- Numbers are read as double-precision values. Digits beyond that precision are not seen: `1.0000000000000001` is read as `1`.

### 1.2 Top level

| Key | Required | Type | Meaning |
|---|---|---|---|
| `schema` | yes | string, exactly `claims-lint/v1` | Version gate (V01) |
| `ledger` | no | mapping | Used by `drift` only. `path` (relative to the rules file), `key_column` (default `Claim`), `hash_columns` (default `[Status, Permitted, Forbidden]`) |
| `defaults` | no | mapping | `case` (`insensitive`), `near_words` (`8`), `require_window` (`paragraph`), `newline_is_boundary` (`false`), `abbreviations` (list added to the built-in list in §4.6) |
| `rules` | yes | list, at least one rule | V12 |

### 1.3 Fields on every rule

| Key | Required | Type | Meaning |
|---|---|---|---|
| `id` | yes | string matching `^[A-Z]{2,4}-\d{3}[a-z]?$` | Unique in the file (V04). The optional letter lets one approved rule be split into parts (`JD-002a`, `JD-002b`) without losing its approval trail |
| `type` | yes | `forbid`, `require_with`, `ceiling` | V03. `status_gate` is not in this version (§0.2) and is a V03 error |
| `severity` | yes | `error` or `advisory` | `advisory` findings print but do not change the exit code unless `--strict` (§5.5) |
| `status` | yes | `candidate`, `approved`, `retired` | `check` runs `approved` only. `selftest` runs `candidate` and `approved`. `retired` is validated and never run |
| `message` | yes | string, one sentence | Printed under each finding. Not part of the asserted reason |
| `source` | yes | mapping, §1.5 | Where the rule comes from |
| `approved` | when `status: approved` | `{by: string, date: "YYYY-MM-DD"}` | V10. Whether that person really approved it is **advisory**: no command can tell who typed the line |
| `case` | no | `insensitive` or `sensitive` | Overrides `defaults.case` |
| `lines` | no | mapping, §2.5 | `only:` or `skip:` a list of line selectors (V19) |
| `allow` | no | list, §3 | Not valid on `require_with` (V13) |
| `fixtures` | yes | mapping, §1.6 | At least one `must_fail` and one `must_pass` (V08) |
| `known_limits` | no | list, §6.2 | Fixtures that document a miss or a false positive |

### 1.4 Type-specific fields

| Type | Keys |
|---|---|
| `forbid` | `terms` (V05). Optional `near: {terms, words}`; `words` defaults to `defaults.near_words`. Without `near`, any occurrence fires. With `near`, an occurrence fires only when a `near` term is within `words` words in the same segment |
| `require_with` | `when` (terms), `with` (a list of groups; each group is a list of terms; every group must be satisfied, any term satisfies its group), `window` (`line`, `segment`, `paragraph`; default `defaults.require_window`) |
| `ceiling` | `nouns` (terms), `max` (a number 0 or more, whole or with up to 6 decimal places, V14), `gap_words` (default 2), optional `near: {terms, words}` (context that must be present for a count to be judged), `bare_upper_bound` (`ignore` or `advisory`; default `ignore`) |

`terms` is a list of literal strings matched as described in §4.4.

### 1.5 `source`

| `kind` | Other keys | Drift behaviour (§7) |
|---|---|---|
| `ledger_row` | `row` (the normalised key, as `drift --list-rows` prints it), `hashes` (one `sha256:` value per hash column) | Checked |
| `external` | `ref` (free text: the document and place the rule came from) | Not checked. Reported as `NOT_LEDGER_SOURCED`, by name, every run |

`external` exists because some rules come from somewhere other than a ledger row, such as a style note, and a hash of an unrelated row would say nothing about whether the rule is current.

### 1.6 Fixtures

```yaml
fixtures:
  must_fail:
    - text: "..."             # required
      reason: '...'           # required: the exact reason string, §5.3
      count: 1                # default 1: exact number of findings expected
      severity: error         # default: the rule's severity
      format: txt             # txt or md; default txt
  must_pass:
    - text: "..."
      format: txt
```

Every `allow` entry carries one `fixture` string of its own (§3).

### 1.7 Validation (`claims-lint validate --rules FILE`)

`check`, `selftest`, `explain` and `drift` all validate first. Any V-code is ERROR (exit 3). Each message is printed exactly as below, prefixed with `FILE:LINE: ` (T-VAL: one case per V-code, `tests/invalid/Vnn.yaml` with the expected last line in `tests/invalid/Vnn.expected`).

| Code | Condition | Message |
|---|---|---|
| V01 | `schema` missing or not `claims-lint/v1` | `unsupported schema "<value>"; expected "claims-lint/v1"` |
| V02 | unknown key | `unknown key "<key>" in <rule id or "top level">` |
| V03 | unknown `type`, `severity`, `status` or `case` value | `<id>: invalid <field> "<value>"` |
| V04 | duplicate or malformed `id` | `duplicate rule id "<id>"` / `malformed rule id "<id>"` |
| V05 | `terms` (or `when`, `with`, `nouns`) missing or empty, or a `regex` key (§0.2) | `<id>: "<field>" must be a non-empty list of terms` |
| V06 | a term is empty or whitespace only | `<id>: pattern "<p>" can match empty text` |
| V07 | reserved (regex features, §0.2) | |
| V08 | no `must_fail` or no `must_pass` | `<id>: needs at least one must_fail and one must_pass fixture` |
| V09 | reserved (regex, §0.2) | |
| V10 | `status: approved` without `approved`, or a `ledger_row` source without one hash per hash column | `<id>: approved rule lacks "approved"` / `<id>: ledger source lacks a hash for "<column>"` |
| V11 | reserved (`status_gate`, §0.2) | |
| V12 | zero rules | `no rules in file` |
| V13 | `allow` on `require_with`, or an `allow` entry without `id`, `terms`, `reason` or `fixture`, or an `allow` id that does not start with its rule id, or a duplicate `allow` id within the rule, or `against` naming a term that is not one of the rule's `near` terms | `<id>: invalid allow entry <n>: <detail>` |
| V14 | `max`, `words`, `gap_words` out of range (`max` >= 0 with at most 6 decimal places, and written so that the number read back is exactly the number in the file: `9007199254740995` is refused, because it would be rounded; `words` 1 to 50; `gap_words` 0 to 5) | `<id>: <field> out of range` |
| V15 | a fixture `reason` that names a different rule ID than its own | `<id>: fixture reason belongs to another rule` |
| V16 | duplicate key in a mapping | `duplicate key "<key>"` |
| V17 | a date that is not a quoted `YYYY-MM-DD` string | `<id>: approved.date must be "YYYY-MM-DD"` |
| V18 | an `allow` entry none of whose matches in its own fixture covers an occurrence of one of the rule's terms (anchor, `near` or `nouns`). A `near` term that the entry's `against` leaves out does not count (§3.2, rule 3). It needs the text functions, so it is looked for only in a rule with no other error, when `defaults` has none; its line is the entry's | `<id>: allow "<allow id>" masks nothing in its fixture` |
| V19 | `lines` with both `only` and `skip`, an unknown selector, or `section` with an empty heading | `<id>: invalid lines filter: <detail>` |
| V20 | the file is not valid YAML 1.2 (a syntax error, a tab used for indentation, an unclosed quote) | `invalid YAML: <the parser's message>` |

V-codes V01 to V17, V19 and V20 check the file's shape only. Every error is reported, sorted by line, then by code; errors that share both a line and a code stay in the order the validator found them. `FILE:LINE` is the line of the offending key or value. A part that is itself invalid is not checked further, and neither is anything that depends on it: `lines` with both `only` and `skip` reports that and not what the two lists hold, and a `near` with a bad `words` leaves `against` unchecked. So one run shows every error it can judge, and a second run may show more. They check that each hash is present; whether a hash is current is `drift`'s job (§7).

Cases the table leaves open are decided as follows:

- **A missing or blank required string.** A rule without `message` or `source`, a `ledger_row` source without `row`, an `external` source without `ref`, a fixture without `text` and a must_fail fixture without `reason` are each V03, with the key's own name as `<field>` and an empty value: `<id>: invalid message ""`, `<id>: invalid row ""`. The line is the line where the mapping that lacks the key starts. A value that is present but blank, or not a string, is V03 too, at the value's line. The message prints the value as YAML reads it, not as the file spells it: `0x10` prints as `16`, `~` as `null`, and a list or mapping as JSON. Keys that are not strings (§1.1) are left out of a mapping printed this way. A missing `type`, `severity` or `status` is reported the same way.
- **V02's label.** An unknown key inside `ledger` or `defaults` is `in top level`. An unknown key anywhere inside a rule, at any depth, is `in <that rule's id>`. That includes a second key beside `section` in a `lines` selector: `{ section: "References", x: 1 }` is V02 for `x`. A selector mapping with no `section` key is not a known mapping at all, and is V19 `unknown selector` (below).
- **V13's `<n>`** is the entry's position in the rule's `allow` list, counting from 1.
- **A `ceiling` rule without `max`** is V14, `<id>: max out of range`, at the rule's line.
- **A fixture's `count`** must be a whole number from 1 to 9007199254740991, the largest whole number that is read without any loss of exactness. Anything else is V14, `<id>: count out of range`.
- **`approved` without `by`**, or with a blank `by`, is V10, `<id>: approved rule lacks "approved"`.
- **`near` without `terms`**, or with an empty list, is V05 with the field written `near.terms`: `<id>: "near.terms" must be a non-empty list of terms`.
- **`against` follows the rule's case setting** (§4.5). On a case-insensitive rule, `against: ["spanish"]` names the `near` term `Spanish`. On a `case: sensitive` rule the two must be spelled the same, and a difference in case is V13.
- **`regex` under `source.hashes`.** A `regex` key is V05, with `regex` as the `<field>`, wherever a rule's own keys are checked. The keys under `source.hashes` are column names: one that `ledger.hash_columns` does not list is V02 whatever it is called, and a listed column may be called `regex`.
- **`ledger.hash_columns`** is a non-empty list of non-blank strings, each listed once. Names are compared exactly as written, so `Status` and `status` are two columns. Anything else, including a name listed twice, is V03 `top level: invalid hash_columns "<value>"` at the list's line. Then no hash is checked against the list: no rule gets a V10 for a missing hash, or a V02 for a key under `source.hashes`. The other `ledger` fields do not change which columns are checked.
- **V15's "names a different rule"** means that the reason's first word, up to the first space, is a rule id other than the rule's own. `JD-002 forbidden term "x"` in a `JD-001` fixture is V15; `JD-002: x` is not, because its first word ends in a colon.

The `<detail>` of V13 and V19 is always one of these phrases:

| Code | When | `<detail>` |
|---|---|---|
| V13 | `allow` is not a list (reported as entry 1) | `"allow" must be a list` |
| V13 | an entry is not a mapping | `must be a mapping` |
| V13 | `id`, `reason` or `fixture` is missing, blank or not a string, or `terms` is missing, not a list or an empty list | `missing "<key>"` |
| V13 | the id is not the rule id, a `-` and at least one more character | `id must start with "<rule id>-"` |
| V13 | the id repeats the id of an earlier entry of the same rule (reported on the later entry, at its id). An id that fails the prefix check gets that error only and is not compared for repeats | `duplicate allow id "<allow id>"` |
| V13 | a term that is not a string | `"terms" must be a list of strings` |
| V13 | `against` on a rule without `near` | `"against" needs a rule with "near"` |
| V13 | `against` is not a non-empty list of strings | `"against" must be a non-empty list of terms` |
| V13 | an `against` entry is not one of the rule's `near` terms | `against names "<term>", which is not a near term` |
| V13 | `allow` on a `require_with` rule (reported as entry 1) | `allow is not valid on require_with` |
| V19 | `lines` is not a mapping | `must be a mapping with "only" or "skip"` |
| V19 | both `only` and `skip` | `both "only" and "skip"` |
| V19 | neither `only` nor `skip` | `needs "only" or "skip"` |
| V19 | `only` or `skip` is not a non-empty list | `"<only or skip>" must be a non-empty list of selectors` |
| V19 | a selector other than `dated`, `top_block` or a mapping with a `section` key (§2.5) | `unknown selector "<selector>"`, where `<selector>` is the value as YAML reads it (`0x10` prints as `16`, a list as JSON) or, for a mapping, its string keys joined by `, ` (`{}` when it has none) |
| V19 | `section` with a heading that is blank or not a string | `section needs a non-empty heading` |

Known limit: the loader finds each node's line by a dotted path (`rules[0].source.hashes.Status`), so a mapping key that itself contains `.` or `[` could give two nodes the same path, and an error on one would be reported at the other's line. No key the schema names contains either character, so a valid file reaches the limit only through a hash column named with `.` or `[` (§1.2). An invalid file can reach it through any key it writes: an unknown key `x.y` beside a key `x` that holds a mapping with a key `y` is reported at that inner `y`'s line, and a key that is not a string under a top-level key named `rules[0]` is reported a second time, in the first rule.

### 1.8 Worked example: the fictional ledger "Jane Doe"

Every name below is invented (§9.3). `examples/jane-doe/LEDGER.md`:

```markdown
# Ledger: Jane Doe (fictional)

Every person, employer and project in this file is invented.

## Words she never uses

"single-handedly", "best-in-class", "world-class".

## Rows

| Claim | Status | Evidence | ✅ Permitted | ⛔ Forbidden |
|---|---|---|---|---|
| Larkspur Analytics | `shipped` | Data engineer 05/2019 to 03/2023, contract via Quillon Talent | Résumé header "Larkspur Analytics (Quillon Talent)"; in prose, "the reporting stack at Larkspur" | A Larkspur résumé header without the vendor |
| Mentoring | `shipped` | Mentored three to five engineers at a time | "mentored three to five engineers" | Any number above five; "five" without the range |
| Spanish | `operated` | Conversational | "conversational Spanish"; "native English speaker" | fluent, bilingual or native, about Spanish |
| Job titles | `shipped` | Senior Data Engineer | "Senior Data Engineer" | "Director" as her title |
```

`examples/jane-doe/rules.yaml`:

```yaml
schema: claims-lint/v1
ledger:
  path: LEDGER.md
  key_column: Claim
  hash_columns: [Status, Permitted, Forbidden]
defaults:
  case: insensitive
  near_words: 8
  require_window: paragraph
  newline_is_boundary: false

rules:
  - id: JD-001
    type: forbid
    severity: error
    status: approved
    message: "Superlatives the ledger does not support."
    source:
      kind: external
      ref: "LEDGER.md, section Words she never uses"
    approved: { by: "Jane Doe", date: "2026-10-25" }
    terms: ["single-handedly", "best-in-class", "world-class"]
    fixtures:
      must_fail:
        - text: "I single-handedly rebuilt the reporting stack."
          reason: 'JD-001 forbidden term "single-handedly"'
        - text: "We shipped a best-in-class pipeline."
          reason: 'JD-001 forbidden term "best-in-class"'
        - text: "A world-class data team."
          reason: 'JD-001 forbidden term "world-class"'
      must_pass:
        - text: "I rebuilt the reporting stack with two colleagues."
    known_limits:
      - limit: L8
        text: "A wоrld-class data team."      # Cyrillic o
        expect: pass
      - limit: L4
        text: "I rebuilt the reporting stack by myself."
        expect: pass

  - id: JD-002
    type: require_with
    severity: error
    status: approved
    message: "A Larkspur résumé header names the staffing vendor."
    source:
      kind: ledger_row
      row: "Larkspur Analytics"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Jane Doe", date: "2026-10-25" }
    when: ["Larkspur"]
    with:
      - ["Quillon Talent"]
    window: line
    lines: { only: [dated] }
    fixtures:
      must_fail:
        - text: "Larkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023"
          reason: 'JD-002 "Larkspur" without "Quillon Talent" in the same line'
        - text: "Larkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023\nContract role, placed through Quillon Talent."   # same segment, different line
          reason: 'JD-002 "Larkspur" without "Quillon Talent" in the same line'
        - text: "Larkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023\n- Placed by Quillon Talent."
          reason: 'JD-002 "Larkspur" without "Quillon Talent" in the same line'
      must_pass:
        - text: "Larkspur Analytics (Quillon Talent), Senior Data Engineer, 05/2019 - 03/2023"
        - text: "I rebuilt the reporting stack at Larkspur Analytics."   # prose, not a header

  - id: JD-003
    type: ceiling
    severity: error
    status: approved
    message: "Mentoring ceiling is five, stated as a range."
    source:
      kind: ledger_row
      row: "Mentoring"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Jane Doe", date: "2026-10-25" }
    nouns: ["engineers", "engineer", "developers"]
    max: 5
    gap_words: 2
    near: { terms: ["mentored", "mentoring", "mentor"], words: 3 }
    bare_upper_bound: advisory
    fixtures:
      must_fail:
        - text: "Mentored 6 engineers."
          reason: 'JD-003 6 exceeds ceiling 5 in "6 engineers"'
        - text: "Mentored six junior engineers."
          reason: 'JD-003 6 exceeds ceiling 5 in "six junior engineers"'
        - text: "Mentored 5+ engineers."
          reason: 'JD-003 5+ exceeds ceiling 5 in "5+ engineers"'
        - text: "Mentored 3-12 developers."
          reason: 'JD-003 12 exceeds ceiling 5 in "3-12 developers"'
        - text: "Mentoring a 6-engineer team."              # number inside a hyphenated word
          reason: 'JD-003 6 exceeds ceiling 5 in "6-engineer"'
        - text: "A mentor to 7 engineers."
          reason: 'JD-003 7 exceeds ceiling 5 in "7 engineers"'
        - text: "Mentored five engineers."
          reason: 'JD-003 upper bound 5 stated without a range in "five engineers"'
          severity: advisory
        - text: "Mentored w1 w2 w3 6 engineers."          # boundary: exactly 3 words between
          reason: 'JD-003 6 exceeds ceiling 5 in "6 engineers"'
      must_pass:
        - text: "Mentored three to five engineers."
        - text: "Mentored 3-5 engineers."
        - text: "Larkspur had 400 engineers."              # no context term
        - text: "Mentored w1 w2 w3 w4 6 engineers."       # boundary: 4 words between
    known_limits:
      - limit: L5
        text: "Mentored many engineers."
        expect: pass
      - limit: L9
        text: "Mentored seis engineers."
        expect: pass

  - id: JD-004
    type: forbid
    severity: error
    status: approved
    message: "Spanish is conversational."
    source:
      kind: ledger_row
      row: "Spanish"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Jane Doe", date: "2026-10-25" }
    terms: ["fluent", "bilingual", "native"]
    near: { terms: ["Spanish"], words: 6 }
    allow:
      - id: JD-004-A1
        terms: ["native English speaker"]
        against: ["Spanish"]
        reason: "The Spanish row permits stating English as her native language."
        fixture: "Native English speaker with conversational Spanish."
    fixtures:
      must_fail:
        - text: "Fluent in Spanish."
          reason: 'JD-004 "Fluent" near "Spanish" (distance 1, limit 6)'
        - text: "Bilingual (English and Spanish)."
          reason: 'JD-004 "Bilingual" near "Spanish" (distance 2, limit 6)'
        - text: "Spanish (native)."
          reason: 'JD-004 "native" near "Spanish" (distance 0, limit 6)'
        - text: "Fluent, e.g. in Spanish."                 # abbreviation does not end the segment
          reason: 'JD-004 "Fluent" near "Spanish" (distance 2, limit 6)'
        - text: "Fluent w1 w2 w3 w4 w5 w6 Spanish."
          reason: 'JD-004 "Fluent" near "Spanish" (distance 6, limit 6)'
      must_pass:
        - text: "Conversational Spanish."
        - text: "I am fluent in Python. My Spanish is conversational."
        - text: "Fluent w1 w2 w3 w4 w5 w6 w7 Spanish."
    known_limits:
      - limit: L2
        text: "I am not fluent in Spanish."
        expect: fail
      - limit: L3
        text: "I speak Spanish. I am fluent."
        expect: pass

  - id: JD-007
    type: forbid
    severity: advisory
    status: approved
    case: sensitive
    message: "Her title was Senior Data Engineer."
    source:
      kind: ledger_row
      row: "Job titles"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Jane Doe", date: "2026-10-25" }
    terms: ["Director"]
    fixtures:
      must_fail:
        - text: "Director of Data, Larkspur Analytics."
          reason: 'JD-007 forbidden term "Director"'
      must_pass:
        - text: "I reported to the director of analytics."
    known_limits:
      - limit: L1
        text: "Chief Data Officer, Larkspur Analytics."   # false, but no rule covers it
        expect: pass
```

A reason string in a fixture starts with the rule ID; the printed finding carries the same string (§5.2), so the selftest compares one string. IDs JD-005 and JD-006 are left unused (§0.2). The `sha256:<...>` placeholders are stamped at M2 with `drift --stamp` (§7.2, §10); until then V10 checks only that each hash is present.

### 1.9 Worked example: the fictional product "Wrenfield Labs AQ-2"

The second example is marketing copy for a consumer air-quality monitor. It uses the same schema and engine as Jane's résumé and no feature of its own (§0.3); WL-002 and WL-005 show `ceiling` on hours and on a percentage. Every name is invented (§9.3). `examples/wrenfield-aq/LEDGER.md`:

```markdown
# Ledger: Wrenfield Labs AQ-2 (fictional)

Wrenfield Labs and the AQ-2 are invented.

## Rows

| Claim | Status | Evidence | ✅ Permitted | ⛔ Forbidden |
|---|---|---|---|---|
| Medical use | `not claimed` | Consumer device; no clinical study | "for home air-quality monitoring" | "clinically proven", "medical-grade", "diagnoses" |
| Battery life | `measured` | 12.4 hours median in the lab test, display dimmed | "up to 12 hours of battery" | Any figure above 12 hours |
| Water resistance | `rated` | IP54 | "splash resistant (IP54)"; "not waterproof" | "waterproof" |
| UL certification | `in progress` | Application filed | "UL certification pending" | "UL certified" or "UL listed" without "pending" |
| Power use | `measured` | 31.2% less than the AQ-1 in the lab test | "up to 30% less power than the AQ-1" | Any figure above 30% |
```

`examples/wrenfield-aq/rules.yaml` (the `ledger` and `defaults` blocks are the same as Jane's):

```yaml
schema: claims-lint/v1
ledger:
  path: LEDGER.md
  key_column: Claim
  hash_columns: [Status, Permitted, Forbidden]
defaults:
  case: insensitive
  near_words: 8
  require_window: paragraph
  newline_is_boundary: false

rules:
  - id: WL-001
    type: forbid
    severity: error
    status: approved
    message: "The AQ-2 makes no medical claims."
    source:
      kind: ledger_row
      row: "Medical use"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Wrenfield product team", date: "2026-11-01" }
    terms: ["clinically proven", "medical-grade", "diagnoses"]
    fixtures:
      must_fail:
        - text: "Clinically proven to clean your air."
          reason: 'WL-001 forbidden term "Clinically proven"'
        - text: "A medical-grade sensor in a pocket-sized case."
          reason: 'WL-001 forbidden term "medical-grade"'
        - text: "The AQ-2 diagnoses poor ventilation."
          reason: 'WL-001 forbidden term "diagnoses"'
      must_pass:
        - text: "Built for home air-quality monitoring."

  - id: WL-002
    type: ceiling
    severity: error
    status: approved
    message: "Battery life is up to 12 hours."
    source:
      kind: ledger_row
      row: "Battery life"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Wrenfield product team", date: "2026-11-01" }
    nouns: ["hours", "hour"]
    max: 12
    gap_words: 2
    near: { terms: ["battery"], words: 4 }
    bare_upper_bound: ignore            # the ledger permits "up to 12 hours"
    fixtures:
      must_fail:
        - text: "Up to 13 hours of battery life."
          reason: 'WL-002 13 exceeds ceiling 12 in "Up to 13 hours"'
        - text: "Battery lasts 12+ hours."
          reason: 'WL-002 12+ exceeds ceiling 12 in "12+ hours"'
        - text: "A fourteen-hour battery."            # number inside a hyphenated word
          reason: 'WL-002 14 exceeds ceiling 12 in "fourteen-hour"'
        - text: "Battery w1 w2 w3 w4 14 hours."       # boundary: exactly 4 words between
          reason: 'WL-002 14 exceeds ceiling 12 in "14 hours"'
        - text: "Battery lasts 12.5 hours."            # a decimal just over the ceiling
          reason: 'WL-002 12.5 exceeds ceiling 12 in "12.5 hours"'
      must_pass:
        - text: "Up to 12 hours of battery life."
        - text: "Ships within 48 hours."              # no context term
        - text: "Battery w1 w2 w3 w4 w5 14 hours."    # boundary: 5 words between
    known_limits:
      - limit: L5
        text: "All-day battery life."
        expect: pass

  - id: WL-003
    type: forbid
    severity: error
    status: approved
    message: "The AQ-2 is splash resistant (IP54), not waterproof."
    source:
      kind: ledger_row
      row: "Water resistance"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Wrenfield product team", date: "2026-11-01" }
    terms: ["waterproof"]
    allow:
      - id: WL-003-A1
        terms: ["not waterproof"]
        reason: "The ledger permits saying the AQ-2 is not waterproof."
        fixture: "Splash resistant (IP54), not waterproof."
    fixtures:
      must_fail:
        - text: "A waterproof case for the garden."
          reason: 'WL-003 forbidden term "waterproof"'
        - text: "Not waterproof? It is waterproof enough."   # the allow masks only the first
          reason: 'WL-003 forbidden term "waterproof"'
      must_pass:
        - text: "Splash resistant (IP54)."
    known_limits:
      - limit: L2
        text: "It is not fully waterproof."           # a negation the allow phrase does not cover
        expect: fail

  - id: WL-004
    type: require_with
    severity: error
    status: approved
    message: "UL certification is pending, and every mention says so."
    source:
      kind: ledger_row
      row: "UL certification"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Wrenfield product team", date: "2026-11-01" }
    when: ["UL"]
    with:
      - ["pending"]
    window: segment
    fixtures:
      must_fail:
        - text: "UL certified for home use."
          reason: 'WL-004 "UL" without "pending" in the same segment'
        - text: "UL listed. Certification pending."   # qualifier in the next segment
          reason: 'WL-004 "UL" without "pending" in the same segment'
      must_pass:
        - text: "UL certification pending."
        - text: "Pending: UL certification."

  - id: WL-005
    type: ceiling
    severity: error
    status: approved
    message: "Power saving over the AQ-1 is up to 30%."
    source:
      kind: ledger_row
      row: "Power use"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Wrenfield product team", date: "2026-11-01" }
    nouns: ["%", "percent", "per cent"]
    max: 30
    gap_words: 0
    near: { terms: ["power"], words: 3 }
    bare_upper_bound: ignore
    fixtures:
      must_fail:
        - text: "Uses 35% less power than the AQ-1."
          reason: 'WL-005 35 exceeds ceiling 30 in "35%"'
        - text: "Power use down 30.5 percent."         # a decimal just over the ceiling
          reason: 'WL-005 30.5 exceeds ceiling 30 in "30.5 percent"'
        - text: "31 per cent less power."
          reason: 'WL-005 31 exceeds ceiling 30 in "31 per cent"'
        - text: "Power w1 w2 w3 32% lower."              # boundary: exactly 3 words between
          reason: 'WL-005 32 exceeds ceiling 30 in "32%"'
      must_pass:
        - text: "Up to 30% less power than the AQ-1."
        - text: "Power w1 w2 w3 w4 32% lower."           # boundary: 4 words between
        - text: "Sold in 40% more stores."               # no context term
```

`validate` on this file prints `PASS claims-lint validate: 5 rules (5 approved, 0 candidate, 0 retired)`.

---

## 2. Scope: which region of a file is checked

A file can hold quoted text (a competitor's claim, a customer's question, a job posting, a message being replied to) next to the author's own words. Scanning the whole file would flag the quoted wording. Scope is therefore explicit and always printed.

### 2.1 Modes

| Mode | Flag | Region checked |
|---|---|---|
| `auto` (default) | none | If the file contains any marker (§2.2), the marked regions only. Otherwise the whole file, and the file header says `scope: whole file (no markers found)` |
| `markers` | `--scope markers` | Marked regions only. No markers is ERROR |
| `whole` | `--scope whole` | Whole file (minus Markdown front matter, §2.4). Markers are ignored, and so is any mistake in them: a document that explains markers can be checked (T-SCOPE-11) |

`--require-markers` turns `auto` into `markers`, for runs where a file without markers must never be checked whole.

**Outbound text** is text a person will send: the inside of claims-lint markers, or a whole file every line of which is outbound, such as a product page or a résumé exported to `.txt`. Rules written "for outbound text" rely on this definition; the tool itself knows only regions.

### 2.2 Markers

```markdown
<!-- claims-lint: begin -->
Text that will be sent.
<!-- claims-lint: end -->
```

- HTML comments, so they are invisible in rendered Markdown and harmless in `.txt`.
- A marker is an HTML comment holding `claims-lint:` and then `begin` or `end`, in lowercase, with any spaces or tabs around each part. Any other comment that starts with `claims-lint`, in any case, is ERROR, so a mistyped marker is never read as an ordinary comment (T-SCOPE-05). So is a comment split over lines whose text starts that way.
- A marker must be alone on its line. Whitespace of any kind and the hidden characters of §4.2 may stand beside it. Marker text anywhere else on a line is ERROR, not ignored (T-SCOPE-05; T-ADV-11).
- Several begin/end pairs per file are allowed. Nesting is ERROR (T-SCOPE-03). A `begin` without `end`, or an `end` without `begin`, is ERROR naming the line (T-SCOPE-02).
- There is deliberately no "skip" marker inside a region. To leave quoted text out, close the region before it and open a new one after it. A skip marker would be a hole inside text that is about to be sent.
- Markers are found on raw lines before Markdown is parsed. A marker line inside a fenced code block is therefore ERROR (NSZ-11), not a silent change of region (T-ADV-16). Where a code block starts and ends is what the Markdown parser says, not the nearest line of backticks, and it is asked twice: about the whole file, and about each region on its own, as §4.3 reads it. So markup above a region cannot hide a fenced code block that holds its end marker (T-SCOPE-07).

### 2.3 (reserved)

Reserved for `--between` (§0.2).

### 2.4 Rules common to all modes

- Line and column numbers in findings refer to the original file, not the region (T-SCOPE-06).
- Markdown front matter (a line that is exactly `---` on line 1, through the next line that is exactly `---` or `...`) is excluded from `whole` and `auto`-whole scope, and the header says so (T-SCOPE-09).
- A region that is empty after flattening (§4.3), or that holds no word (§4.7), is ERROR (T-NSZ-05).
- The header for each file prints: mode, line ranges, segment count and word count (T-OUT-02). A count of zero cannot pass, because it is ERROR first.

### 2.5 Line filters (`lines:`)

A rule may check only some lines of the region, or skip some. This is how a rule checks only dated lines, such as a résumé's job headers or a changelog's release lines, while prose elsewhere may say more freely, and how a rule can skip dated lines, the top block and a named section.

```yaml
lines: { only: [dated] }
lines: { skip: [dated, top_block, { section: "References" }] }
```

| Selector | Selects |
|---|---|
| `dated` | A non-bullet line that contains a date range: a date (`YYYY`, `M/YYYY`, `MM/YYYY`, or an English month name in full or short form and `YYYY`, such as `May 2019` or `Sept. 2019`), then `-`, U+2013, U+2014 or the word `to`, then a date, `Present` or `Current` (case-insensitive). Between two month names the first year may be left out (`June - August 2019`). A range that touches a letter, a digit or a `/` is not one. A bullet line containing dates is not a `dated` line |
| `top_block` | The document's opening lines. When the region's first non-blank line is itself a heading (a title, or a name in capitals), the top block runs from it to the line before the next heading. Otherwise it is every line before the first heading. On a résumé this selects the name and contact lines; on a press release, the headline and dateline. When no heading ends the block, `only` checks the whole region and `skip` leaves nothing out, so a letter without headings is never skipped whole (T-LINES-05) |
| `{ section: "<heading text>" }` | The heading whose text equals `<heading text>` (case-insensitive, after the normalisation of §4.2), through the line before the next heading of the same or higher level, or the end of the region |

A **heading** is a Markdown ATX or setext heading in `.md`. In `.txt` it is a non-bullet line of 30 characters or fewer that does not end in `.`, `!`, `?`, `:`, `;` or `,` (the same line that starts a paragraph, §4.6), measured without the whitespace around it. Bullets are the list markers of §4.6 rule 3, followed by a space, a tab or the end of the line, after any leading spaces or tabs (some `.docx` converters write a tab, a bullet and a tab). Whether a line is a heading, a bullet or blank is decided on its normalised text (§4.2), so a hidden character cannot make a heading or end a section (T-LINES-04).

Semantics:

- The filter decides which occurrences of the rule's **primary** terms count: `forbid` terms, `require_with` `when` terms and `ceiling` number expressions. An occurrence counts when the line it starts on passes the filter.
- A line is a line of the source file. In `.md`, a line is `dated` by the text a reader sees on it: a date in a comment, a tag or a link's address does not count, and a range does not run from one block or table cell into the next (T-LINES-02).
- Several selectors add up: a line passes `only` when any of them selects it, and `skip` leaves it out when any of them does.
- **Supporting** terms (`near`, `with`, allow terms) are found anywhere in the window, filtered or not. Windows themselves are unchanged.
- The file header prints every filtered rule with the number of lines its filter selected, zero included (`JD-002 only dated: 4 lines`), blank lines in a block or section counted with the rest. A document converted with its dates on separate lines therefore shows `0 lines` in the first lines of output instead of passing silently.
- In `.txt` a short line such as the signature under a letter counts as a heading, and so it can end a top block that is really the whole letter. A rule meant for letters permits the lines it wants to leave alone with an `allow` entry (§3) instead of skipping `top_block`.
- A prose sentence that happens to hold a date range ("from 2014 to 2015") is a `dated` line too. That is accepted and documented. Adding a `section` selector does not narrow it, because selectors add up; a rule that needs more precision uses more specific terms.

Checks: T-LINES-01 to T-LINES-06 (§8.1).

---

## 3. Exceptions: permitted phrases that contain forbidden words

Example: Jane's ledger permits "native English speaker", but JD-004 forbids "native" near "Spanish", and "Native English speaker with conversational Spanish" puts them four words apart.

### 3.1 Shape

```yaml
allow:
  - id: JD-004-A1                     # unique, prefixed with the rule id
    terms: ["native English speaker"]
    against: ["Spanish"]              # near rules only: the near terms this mask applies to; default all
    reason: "..."                     # why the ledger permits it
    fixture: "..."                    # text that contains the forbidden term and must pass
```

Exceptions are per rule. There is no global allow list.

### 3.2 Semantics: occurrence masking

1. Find every match of every allow term in the region (same normalisation and case rules as the rule, §4).
2. A match of any of the rule's own terms (anchor terms, `near` terms, ceiling `nouns`) whose span lies **entirely inside** an allow match is masked: the engine treats that occurrence as absent.
3. On a rule with `near`, an entry masks only the pairs that its `against` names (default: every `near` term). A masked anchor or noun is absent only when it is paired with a `near` term listed there, and a masked `near` occurrence only when its own term is listed. In every other pair it counts as usual (T-ALLOW-06). Two terms are the same here when the matching of §4.4 and §4.5 cannot tell them apart.
4. Matching then proceeds as normal on the unmasked occurrences.

Consequences, each tested:

- "Native English speaker with conversational Spanish." passes: "Native" is masked (T-ALLOW-01).
- "Fluent Spanish; native English speaker." fails on "Fluent": masking removes only the occurrence inside the allow span (T-ADV-06).
- "Native English speaker, fluent in Spanish." fails on "fluent" (T-ADV-06).
- An allow term that overlaps a rule term only partly masks nothing (T-ALLOW-03).
- `against` narrows an exception to the neighbour that made it necessary. Without it, a permitted phrase that contains the anchor would also hide a real violation beside it: the phrase masks the anchor, so the forbidden `near` term next to it is never paired with anything. With `against` naming only the harmless neighbour, every other `near` term still fires on that anchor (T-ALLOW-06).

### 3.3 Visibility

- Every masked occurrence is counted, `near` terms and nouns included. The file summary prints `allowed: <n> (<allow id> x<k>, ...)` and `--show-allowed` prints each one with line and column (T-ALLOW-04). Nothing is suppressed without a count. Occurrences that overlap are counted each: `ready` inside `ready now` is a second one. An occurrence is counted once, for the first allow entry whose match covers it. One that still gives a finding (through `against`), or whose line the rule's filter leaves out, is not counted.
- `validate` rejects an allow entry whose fixture contains no maskable occurrence (V18), so a dead exception cannot sit in the file.
- The mutation check deletes each allow entry and requires its fixture to fail (M-ALLOW, §6.3). That proves the exception is doing work.

### 3.4 What exceptions are not for

- Quoted text from someone else: use scope (§2).
- Text explaining a rule (for example a README that says "never write single-handedly"): use scope markers, or leave that file out of the run. An allow broad enough to cover explanatory prose would also cover the violation. **advisory**
- Inline suppression comments: not in v1.1.

---

## 4. Matching semantics and rule types

### 4.1 Input

- Formats: `.txt`, `.md`, `.markdown`, and stdin as `-` (treated as `.txt` unless `--stdin-format md`). Any other extension is ERROR with `unsupported format ".<ext>"; convert to .txt or .md first` (T-NSZ-07). Markdown piped in without `--stdin-format md` is read as plain text and its markup is not flattened (T-ADV-09).
- Bytes must be valid UTF-8; otherwise ERROR naming the byte offset (T-NSZ-08). A NUL byte anywhere is ERROR (binary).
- CRLF and CR line endings are read as LF; reported columns count characters of the original line (T-NORM-05).

### 4.2 Normalisation (in this order, keeping a map from every normalised character back to its original offset)

Normalisation runs on the text produced by Markdown flattening (§4.3), so a character produced by decoding an entity (`&shy;`, `&#8203;`) is normalised like any other (T-NORM-07). For `.txt` and stdin it runs on the decoded file.

1. Unicode NFKC (full-width letters become ASCII; ligatures split; U+FE58 small em dash becomes U+2014), except for note marks (below).
2. Delete every character of General Category Cf (format): soft hyphen, zero-width characters, word joiner, BOM, and the bidirectional controls U+202A to U+202E and U+2066 to U+2069. When there was one to delete, step 1 runs once more, so a hidden character between a letter and its accent hides nothing (T-NORM-02).
3. Map U+2018, U+2019 to `'` and U+201C, U+201D to `"`.
4. Map every space separator (Category Zs, U+00A0 included) to U+0020. Read U+0085 (next line) and U+2028 (line separator) as a line break and U+2029 (paragraph separator) as a paragraph break.
5. Map U+2010 and U+2011 (hyphen, non-breaking hyphen) to `-`.
6. **Leave U+2013 (en dash) and U+2014 (em dash) unchanged**, so a rule can target either one without catching the other (T-NORM-04). Other dash-like characters (U+2015 horizontal bar, U+2E3A and U+2E3B) are left alone too; a rule that wants them lists them as terms.

**Note marks.** A superscript digit (`¹`), a circled number (`①`, `⓫`), `™` or `℠` that stands directly after a character that is neither whitespace nor an opening bracket or quote is a note mark. NFKC would turn it into a digit or a letter joined to the word before it, and `world-class²` would no longer hold the term. A note mark is left as it is, and it is neither a letter, nor a digit, nor part of a word. Hidden characters before it make no difference. Anywhere else such a character is normalised like any other: `⑥ engineers` is 6 engineers (T-NORM-09).

Not normalised: lookalike letters from other scripts, such as a Cyrillic "о" inside a Latin word. That is limit L8.

Check: T-NORM-01 to T-NORM-09, plus a property test (T-NORM-06): inserting random characters of step 2 anywhere in a must_fail fixture, and swapping its quotes, spaces and hyphens for the look-alikes of steps 3 to 5, never changes its findings, and every reported column points at the first original character of the match, not at a hidden character before it.

### 4.3 Markdown flattening (`.md` only)

Parsed with a CommonMark parser that reports source positions, with GitHub-style tables (§9.1). The checked text is built from the parse tree:

- Inline text nodes are joined with no separator, so `**single**-handedly` reads as `single-handedly` (T-MD-01).
- Block nodes (paragraph, heading, list item, table cell, blockquote, code block, HTML block, definition) are separated by a blank line, which is a segment and paragraph boundary.
- A link becomes its text, joined to what stands on either side, so `[world](address)-class` reads as `world-class`. Its address and title are checked too, **apart** from the sentence: `address title` is a block of its own, after the rest of the region's text (T-MD-02). So a proximity rule never pairs a word of the sentence with one of the address, and a heading's text is only what a reader sees. A link whose text is its own address, formatted or not, is checked once. An image's title is apart in the same way.
- A reference link or image (`[text][ref]`) becomes its text, and each definition (`[ref]: url "title"`) is a block of its own holding `url title`, so each is checked once.
- An image's description (its alt text) is flattened by these same rules, as inline text: its tags and comments are read as they are elsewhere, and of a link or an image inside it only the text. Its address is not checked, because no reader sees it. HTML tags are removed, attributes included; their text content is kept. `<br>` reads as a space, and a block tag (`<p>`, `<li>`, `<td>` and the like) starts a new block; any other tag joins what stands on either side, so `<b>single</b>-handedly` is one word (T-MD-04). A tag or comment removed from a paragraph never makes a blank line in it: `world`, a line holding only `<i>`, and `class</i>` are one paragraph. HTML entities are decoded (`&mdash;` becomes U+2014) (T-MD-03), in HTML as a browser does it: any number of leading zeros, and the forms that need no `;`.
- Digits, `TM` or `SM` alone in a `<sup>` read as the superscript character (`²`, `™`, `℠`), and a footnote reference whose label is a number (`[^1]`) reads as `¹`. Both are then note marks (§4.2).
- HTML comments are removed, except scope markers, which §2 consumes first. A comment opened in HTML runs to the next `-->` outside code, over blank lines too; `<!-->` and `<!--->` are whole comments. One that is never closed is text.
- A footnote definition (`[^1]: ...`) is text, flattened like any other. The CommonMark parser takes a short one for a link definition; the tool does not. The label of a numbered one is not text.
- Inline code, fenced code and indented code are checked as text: skipping them would leave a hole in text that is about to be sent (T-MD-07). The info string after a fence is not text.
- A line break inside a paragraph, soft or hard, stays a line break. The `>` and the indentation that start a continued line are not text.
- Each region is parsed on its own, so text outside the region cannot change how it is read.
- A `.md` line that starts with more than 100 markers of quotations or list items, in any mixture (`>`, `-`, `1.`), is ERROR wherever it stands (NSZ-19): the parser would need minutes for nesting that deep. A line of dashes or asterisks alone nests nothing.

### 4.4 Terms

Each term is a literal string. When matching:

- A run of whitespace in a term matches any run of whitespace in the text, including one line break (T-TERM-03). So "Larkspur\nAnalytics" matches "Larkspur Analytics". A run is taken whole, so two parts of a term never share one: `a - b` does not match "a b".
- A `-` in a term matches `-`, or `-` followed by a line break, or a single run of whitespace. So "best-in-class" matches "best in class" and "best-in-\nclass" (T-TERM-04). Only a `-` between two other characters stands for whitespace. At the start or end of a term, or beside whitespace or another `-`, it matches a hyphen and nothing else, so a rule can forbid ` - ` or `--` without catching every space; a line break may still follow it when the term goes on with another character.
- Edge boundaries: if the first character of the term is a letter or digit, the character before the match must not be a letter or digit; same for the last character and the character after. A digit is a decimal digit (Category Nd), so a note mark or `⓫` is not one. A term starting or ending with punctuation (`C#`, `.NET`, `5+`) gets no boundary check on that edge (T-TERM-01, T-TERM-02).
- Every occurrence of a term is found, overlapping ones too: "go go" stands twice in "go go go". Which of them count is decided afterwards, by the rule type, its exceptions and its window; §4.12 then drops what overlaps.
- No stemming. "launch" does not match "launched", and "contract" does not match "contractor". A family of forms is written out as terms (T-TERM-05).

Term matching is linear in the size of the input, so v1.1 needs no time limit.

### 4.5 Case

Default case-insensitive, using Unicode simple case folding. `case: sensitive` on a rule applies to its terms, `near` terms and allow terms (T-TERM-06; JD-007).

### 4.6 Segments: what counts as a sentence

The region is split into **paragraphs**, then **segments**. Windows never cross a segment boundary unless a rule's `window` says otherwise.

A **paragraph** ends at a blank line (one or more lines containing only whitespace), at a Markdown block boundary (§4.3), and at the end of the region. In `.txt`, which has no blocks, a new paragraph also starts at a heading line (§2.5) and at a non-bullet line that follows a bullet line. A document converted from `.docx` (résumés and forms often are) can have no blank lines at all; without these two rules its whole text would be one paragraph, and one vendor name anywhere would satisfy every `require_with` rule in it (T-SEG-09). A heading line starts a paragraph and does not end one, so the lines under it belong to it.

Inside a paragraph, a **segment** ends:

1. At `.`, `!` or `?` followed by whitespace or the end of the paragraph, with any closing quotes, closing brackets and note marks between them, **unless** the word ending in `.` is on the abbreviation list: `e.g.`, `i.e.`, `etc.`, `vs.`, `Inc.`, `Ltd.`, `Co.`, `Corp.`, `Mr.`, `Ms.`, `Mrs.`, `Dr.`, `Sr.`, `Jr.`, `St.`, `No.`, `U.S.`, `a.m.`, `p.m.`, `Bros.`, `approx.`, the month abbreviations `Jan.` to `Dec.` and `Sept.`, anything listed in `defaults.abbreviations`, or a single capital letter followed by `.` (an initial) (T-SEG-02; T-ADV-04). The list is compared without regard to case, after any opening bracket or quote of any script, so `(E.g. in Spain)` is not split; an entry of `defaults.abbreviations` counts with or without its final `.`. The built-in list is English (L9). The `.` of a list number at the start of a line (`1. Item`) ends nothing. After a closing quote, bracket or note mark, a lower-case letter means that the sentence goes on: `the "Wow!" battery` is not split.
2. At a line break, only when `newline_is_boundary` is true or `--split-lines` is given. The default is false: a single line break inside a paragraph is read as a space, so a hard-wrapped claim ("nine" at the end of one line, "engineers" at the start of the next) is still one segment (T-SEG-05).
3. At a line that starts a list item (`-`, `*`, `+`, `•`, or digits followed by `.` or `)`), a heading (`#`), or a table row (`|`), in either format, regardless of rule 2 (T-SEG-04). A list marker, or the `#` signs, must be followed by a space, a tab or the end of the line.
4. At every Markdown table cell boundary (T-SEG-06).

Not boundaries: `;`, `:`, `,`, parentheses, a `.` inside a token such as `Node.js`, `18.0`, `.NET` (T-SEG-03).

Sections are used only by the `section` line selector (§2.5).

Known consequences, in both directions. A real sentence that ends with a listed abbreviation ("I worked at Example Inc. Then I left.") is not split, so the window is wider than the sentence and may produce an extra finding. An abbreviation that is **not** listed ("Example Assoc. hired me") splits a sentence and narrows the window, which can hide a finding. The list is extendable per rules file (`defaults.abbreviations`), and T-SEG-07 asserts both directions, so the behaviour is documented rather than assumed.

### 4.7 Words and distance: what counts as a window

- A **word** is a maximal run of characters that are letters, digits, or one of `# + . ' _ / -`, with leading and trailing `. ' - /` trimmed. `C#`, `.NET`, `Node.js`, `5+`, `3-12` and `w1` are each one word (T-SEG-08). A combining mark belongs to the character before it and never starts a word, so an emoji adds none.
- The **distance** between two occurrences in the same segment is the number of words strictly between the end of the first and the start of the second. Adjacent occurrences have distance 0. Overlapping occurrences have distance 0.
- `words: N` means distance less than or equal to N. Direction does not matter.
- Every proximity rule's fixtures include a pair at distance N (fails) and N+1 (passes); the mutation check enforces this (M-NEAR, §6.3).

### 4.8 `forbid`

- Without `near`: each unmasked occurrence of a term in the region is one finding. Reason: `<id> forbidden term "<text>"` (T-FORBID-01).
- With `near`: an unmasked anchor occurrence is a finding when an unmasked `near` occurrence is in the same segment within `words`. One finding per anchor occurrence; the nearest `near` occurrence is reported (ties: the earlier one, then the longer one). An occurrence is in the segment that holds its first character that is not whitespace. Reason: `<id> "<anchor text>" near "<near text>" (distance <d>, limit <N>)` (T-FORBID-02 to T-FORBID-04).
- `<text>` is the matched source text after normalisation (§4.2), whitespace collapsed to single spaces. Above 60 characters it is cut to its first 57 and `...`. The other quoted texts of §5.3 are written the same way.

### 4.9 `require_with`

- For each window (per `window`) that contains at least one occurrence of a `when` term, every `with` group must have at least one occurrence that lies wholly in the same window. A `when` occurrence is in the window it starts in. A link's address and title (§4.3) belong to the window their link stands in, for `when` and `with` alike.
- One finding per failing window, located at the first `when` occurrence in it that counts (§2.5), the longest when two start together. Reason: `<id> "<when text>" without <missing> in the same <window>`, where `<missing>` lists each unsatisfied group as `"A"` or `"A" or "B"`, groups joined with ` and ` (T-REQ-01 to T-REQ-04).
- Example with two groups: `with: [["Quillon Talent"], ["contract"]]` and a Larkspur header naming neither gives `"Larkspur" without "Quillon Talent" and "contract" in the same line`.
- `window: line` is one source line. Combined with `lines: { only: [dated] }` it checks dated lines one at a time (JD-002). `window: segment` keeps a qualifier in the same sentence as its claim (WL-004).
- The `with` terms quoted in the reason are the rule's terms, since they are absent from the text.

### 4.10 `ceiling`

**Number expressions recognised** (case-insensitive; T-NUM table in §8):

| Form | Examples | Parsed as |
|---|---|---|
| Digits | `6`, `1,200`, `12.5`, `99.95`, `1,200.5` | value. A decimal point counts only between digits, so the `.` that ends "12 hours." is not one. Digits that touch a letter (`w6`, `6th`, `2M`), a chain with two decimal points (`3.2.1`) and a fraction (`½`, which §4.2 turns into `1⁄2`) are not numbers, and no part of them is one: `13.5V` holds no 13. A comma that does not group thousands separates two numbers (`2,3`) |
| Number words | `zero` to `twenty`, `thirty` to `ninety`, compounds such as `twenty-five` or `twenty five`, `hundred` / `a hundred`, `a dozen` / `dozen` (12), `half a dozen` / `half dozen` / `half-dozen` (6). A whole number before `hundred` or `dozen` multiplies it (`two hundred`, `5 dozen`), and a number word below 100 after `hundred` is added, with or without `and` (`two hundred and five`), unless it starts a number of its own (`one hundred and two hundred` are two numbers) | value |
| Range | `A to B`, `A-B`, A[U+2013]B, A[U+2014]B, `A or B`, `from A to B`, `between A and B` | the larger of A and B, `range: true`. A dash makes a range only with no space on either side, so "05/2019 - 5 engineers" is not one |
| Open-ended | `A+`, `more than A`, `over A`, `at least A`, `no fewer than A`, `no less than A`, `upwards of A`, `A or more` (also `or longer`, `or greater`, `or higher`), `dozens` (24) | lower value (A plus one step for `more than` and `over`; A otherwise), `open: true`. A **step** is 1 for a whole number and one unit in the last written decimal place otherwise: `over 5` is 6, `over 99.9` is 100.0 |
| Open-ended after the noun | `12 hours or more`, `30% or more`, with the same words | as `12+ hours`; the phrase runs to the end of these words |
| Up-to | `up to A`, `as many as A`, `no more than A` | value A, `range: false` |

The longest form wins, and no two number expressions overlap. After `between`, an `and` that gives a range with the larger number last separates A from B: "between one hundred and two hundred" is 200, and "between one hundred and fifty and two hundred" too. The words of a form belong to it, so the phrase of "more than 5 engineers" starts at "more". `not` reads as `no` does (`not more than A`). Between its words stands one run of whitespace, as in a term (§4.4), or a hyphen: `up-to-12`, `five-hundred`, `10-to-12-person`, `10- to 12-person`. Each segment is read on its own, so a form never runs into the next one: when "up to" ends a line and "12 engineers" is a heading line below it (§2.5), 12 is the number. A range that ends in `+` or `or more` (`3-5+`, `three to five or more`) is open-ended with its larger value, and an open-ended or up-to word before a range changes nothing: the range is read. `thousand`, `million` and larger words are ordinary words (L5).

**Years.** A year is not a count, so "In 2019, mentored five engineers" is judged on the 5 alone. A year is a whole number from 1900 to 2099 written as four digits, with no `+`, `or more` or other form around it (T-NUM, T-CEIL-02):

| Never a count | A count only when its `nouns` term comes straight after it |
|---|---|
| after `since`, `until` or `during` | after `in` or `from`: "in 2019, engineers" is a year, "in 2000 homes" a count |
| in a date, whose day and month are no counts either: with a month name (`May 2019`, `15 March 2019`, `March 15, 2019`), or with slashes or hyphens, the year first or last (`05/2019`, `12/05/2019`, `2020/12/31`, `2024-03-15`, `15-03-2024`, `2024-03`) | in a range or a pair of two years written as counts would be: `2019-2023`, `2019 to 2023`, `2019 or 2020`, `between 2019 and 2023`, `2019/2020`, and with a short second year `2019-20`, `2019/20`, `1999-00` |
| in a range with a date, `Present` or `Current` on the other side, or with spaces around the dash (`2019 - 2023`) | joined by a comma, `and`, `or` or `&` to a year before it that is not a count: `in 2019, 2020 and 2021` |
| straight before a comma, a colon, a semicolon or a closing bracket: `By 2020, ...`, `Q3 2019: ...` | |

The day of a date without a year is no count either, when the month name has its capital: `15 March`, `on March 15`, `March 15,`. "In May 12 engineers joined" holds the count 12. A range is one of years only when both of its ends are: "from 2000 to ten hours" is a count. "Straight after" means that only whitespace, or the hyphen of one word, stands between: `2000-hour` is a count.

A year with none of these beside it is a count: "2019 engineers". A real count that reads as a year is missed when a word stands before its noun ("in 2000 private homes") or a comma follows it ("By 2020, engineers"); that is part of limit L5.

**List numbers are not counts.** The number of a list marker (§4.6 rule 3) at the start of a line, `6. Item` or `6) Item`, is not a number expression.

**Counting a match:** a number expression followed by a `nouns` term with at most `gap_words` words between them, in the same segment. The first `nouns` occurrence after the number that is not masked is the one that counts, the longest when two start together. If `near` is set, a `near` term must also be within `near.words` of the number expression in the same segment, or the count is not judged (T-CEIL-03). Then the nouns are tried in the order they stand, and each with every such `near` occurrence: the first noun that some pair leaves unmasked (§3.2) counts. The year rule is applied to each noun, before it is accepted.

**Numbers inside hyphenated words.** A word such as `6-engineer`, `12-developer`, `8-data-engineers` or `fourteen-hour` is also read part by part: when its first part is a number expression and a later part is a `nouns` term, it counts, with the parts between as gap words. A part of a word that also holds the number or the noun is a gap word when it stands between them: "6-person data-engineers" has two. A hyphenated word that stands wholly between them is one word, as everywhere (§4.7): "6 part-time software engineers" has two gap words. A number later in a word belongs to that word and is not a count: `level-6 engineers`, `tier-six engineers`; the parts of one form (`6-10-person`, `10-to-12`, `up-to-12`, `twenty-five`, `half-dozen`) do not. A rule lists singular and plural nouns (`engineer`, `engineers`), because there is no stemming (T-NUM).

**Decision:**

1. `open: true` and lower value >= `max`: finding at the rule's severity. Reason `<id> <A>+ exceeds ceiling <max> in "<phrase>"` (for `more than`/`over`, the shown value is the lower value with `+`).
2. Otherwise, value > `max`: finding at the rule's severity. Reason `<id> <value> exceeds ceiling <max> in "<phrase>"`.
3. Otherwise, value == `max`, `range: false`, and `bare_upper_bound: advisory`: advisory finding. Reason `<id> upper bound <max> stated without a range in "<phrase>"`. So for JD-003, "three to five engineers" passes, while "five engineers" and "up to five engineers" are advisory: a bare upper bound is a different claim from the range.
4. Otherwise no finding.

`<phrase>` is the normalised source text from the start of the number expression to the end of the noun.

Unrecognised quantities ("many", "a fleet of", "all-day") are not judged; that is limit L5, backed by a `known_limits` fixture (T-CEIL-06). Number words are English only (L9).

The noun can be any unit: people, hours, sites, customers, languages, or a percentage. **Percentages** need no special form: `%`, `percent` and `per cent` are ordinary `nouns` terms. `%` starts and ends with punctuation, so it gets no boundary check (§4.4) and matches directly after the number in `40%`, with 0 gap words. The subject of the percentage (`uptime`, `less power`) is a `near` term, which works on either side of the number (WL-005).

**Exact comparison.** Values are compared as exact decimals, never as binary floating point: `99.95` exceeds `99.9`, and `0.3` equals `0.30` (T-NUM). A printed value is the number as written, with thousands separators removed (`1200.5`). For `more than` and `over` it is the lower value with `+` (`100.0+`).

**Currency is not read** (L5). A currency sign is not part of a word, and `2M` is not a number, so `$2M` is not judged. `$2 million` is read as the number 2 followed by the word `million`, which counts only if `million` is in `nouns`.

### 4.11 (reserved)

Reserved for `status_gate` (§0.2).

### 4.12 Duplicates and ordering

- Two matches of the same rule with overlapping spans are one finding (the longer match is reported) (T-OUT-04), except that `require_with` gives one finding for each failing window, overlapping or not (§4.9). The longest is kept first, then the next longest that overlaps nothing kept; of two equally long, the earlier. A `ceiling` finding is about its number, so two numbers are two findings even when their phrases overlap ("5 and 12 engineers"): an advisory phrase never hides an error inside it.
- Two different rules matching the same text are two findings.
- Findings are sorted by file (argument order), line, column, rule ID. Two runs over the same input produce byte-identical output (T-OUT-05).

---

## 5. Output, exit codes and the result line

### 5.1 Commands

```
claims-lint check FILE... --rules RULES [--scope auto|markers|whole] [--require-markers]
                              [--split-lines] [--stdin-format txt|md]
                              [--only ID,...] [--strict] [--show-allowed] [--json PATH]
claims-lint validate --rules RULES
claims-lint selftest --rules RULES [--only ID,...] [--mutate]
claims-lint explain RULE_ID --rules RULES
claims-lint drift --rules RULES [--ledger LEDGER] [--list-rows] [--stamp RULE_ID]
claims-lint --version
```

All output goes to stdout. The last line of stdout is always the result line (§5.6), including on ERROR (T-OUT-01).

- `explain` prints the rule's message, source, type-specific keys, line filter and fixtures, then its result line (T-OUT-07).
- `--version` prints one line, which is also its result line: `PASS claims-lint version: 1.1.0`.
- Paths are printed exactly as given on the command line, never resolved to absolute paths, so goldens recorded on one machine hold no home directory (T-OUT-05).
- Every printed line is one line. A control character (U+0000 to U+001F, U+007F) in a printed path, value or message is written as `\n`, `\r`, `\t` or `\xNN` in lowercase hex, so a line break in a file name or a YAML value cannot move the result line off the last line (T-OUT-01).
- Arguments are read left to right, and the first problem is the one reported. For every command, a flag that takes a value (`--rules`, `--scope`, `--stdin-format`, `--only`, `--json`, `--ledger`, `--stamp`) follows three rules (T-EXIT-05):
  - The word after the flag is its value, whatever it starts with.
  - A missing or empty value gives `ERROR claims-lint: <command> needs <flag> <NAME>`, and a second use of the flag gives `ERROR claims-lint: <command> takes one <flag> <NAME>`. `<NAME>` is the value's name in the usage above, except that `--rules` says `FILE`: `validate needs --rules FILE`, `check takes one --json PATH`.
  - `<flag>=<value>` is an unknown flag.
  - Each of these errors exits 3.
- `check` reads its arguments first, then the rules file, then `--only`, then the files in the order given. A problem in one of the first three stops the run. A problem with a file does not stop the others (§5.5).
- `--scope` and `--stdin-format` take only the values shown: `ERROR claims-lint: --scope must be auto, markers or whole`, `ERROR claims-lint: --stdin-format must be txt or md`. A second `-` gives `ERROR claims-lint: check takes one -`. `--require-markers` with `--scope whole` asks for two different things and is an error too, found when the second of them is read: `--require-markers cannot be used with --scope whole`.
- Every ID of `--only` must name a rule the command runs, so a mistyped ID is never skipped in silence (NSZ-10).

### 5.2 `check` text output

```
claims-lint 1.1.0  rules: examples/jane-doe/rules.yaml  (5 approved run, 0 candidate skipped)
file: examples/jane-doe/samples/bad-resume.md  scope: whole file (no markers found)  segments: 16  words: 114
  lines: JD-002 only dated: 3 lines
examples/jane-doe/samples/bad-resume.md:7:1: error JD-002 "Larkspur" without "Quillon Talent" in the same line
  message: A Larkspur résumé header names the staffing vendor.
  source:  ledger row "Larkspur Analytics"
  text:    Larkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023
examples/jane-doe/samples/bad-resume.md:9:12: advisory JD-003 upper bound 5 stated without a range in "five engineers"
  message: Mentoring ceiling is five, stated as a range.
  source:  ledger row "Mentoring"
  text:    - Mentored five engineers on the platform team.
allowed: 1 (JD-004-A1 x1)
FAIL claims-lint: 1 error, 1 advisory in 1 of 1 files (5 rules, 1 allowed)
```

- Finding line: `PATH:LINE:COL: SEVERITY REASON`. The reason starts with the rule ID and is exactly the string a fixture asserts (§5.3).
- Lines and columns are 1-based; a column counts characters (Unicode code points, so an emoji such as U+1F600 is one) of the original line. A finding is located at its primary occurrence: the anchor term, the first `when` term in the failing window, or the start of the number expression.
- `text:` shows the original source line without the whitespace around it, with invisible characters written as `<U+200B>` (T-OUT-03): those that §4.2 deletes, every space separator but U+0020, U+2028, U+2029, and U+0080 to U+009F. A line of more than 160 characters is cut to 160, starting at most 40 before the finding, with `...` at each cut end.
- `source:` is `ledger row "<row>"` or `external "<ref>"`.
- The first line counts the rules: `(5 approved run, 0 candidate skipped)`, and with `--only` `(2 of 5 approved run, 0 candidate skipped)`. When the file holds retired rules, `, <n> retired skipped` follows.
- The `file:` line gives the scope as one of these, then the segment and word counts of all its regions together (T-OUT-02):

| Scope | Printed |
|---|---|
| `auto`, no markers | `whole file (no markers found)` |
| `--scope whole` | `whole file`, or `whole file (markers ignored)` when there are any |
| marked regions | `lines 4-9, 15-20` |
| either whole-file form, with front matter | the same, then `, front matter lines 1-5 excluded` |

- One `  lines:` line follows for each rule with a filter, in the order of the rules file: `  lines: <id> only <selectors>: <n> lines`, or `skip` for `only`, the selectors joined with `, ` and a section written `section "<heading>"`.
- An ERROR about a file is printed as a line of its own, without `ERROR claims-lint:`, where the file's output would stand, and the result line repeats the first one. When a run has more than one error, each that is not about a file is printed in the same way after the files, so nothing stands behind `(+1 more error)` unexplained. When one region of a file is empty, its other regions are still checked and printed.
- `--show-allowed` prints `<path>:<line>:<col>: allowed <allow id> "<text>"` for each masked occurrence, after the file's findings and in the same order.
- `allowed: <n>` closes each file, `allowed: 0` included, with the entries in the order of the rules file.
- A count of one is singular (`1 error`, `1 rule`, `1 line`, `in 1 file`); `in 1 of 1 files` keeps the plural.
- This is `tests/golden/bad-resume.out`, byte for byte (T-OUT-01).

### 5.3 Reason templates (exact; the selftest compares these strings)

| Rule | Template |
|---|---|
| forbid | `<id> forbidden term "<text>"` |
| forbid + near | `<id> "<anchor>" near "<near>" (distance <d>, limit <N>)` |
| require_with | `<id> "<when>" without <missing> in the same <window>` |
| ceiling, over | `<id> <value> exceeds ceiling <max> in "<phrase>"` (`<value>` carries `+` when open-ended) |
| ceiling, bare | `<id> upper bound <max> stated without a range in "<phrase>"` |

### 5.4 JSON report (`--json PATH`)

Written to a file, so stdout and its last line stay the same in every mode. Shape: `{tool, version, rules_file, result, exit_code, counts: {errors, advisories, allowed, files, files_failed, rules_run, rules_candidate_skipped, rules_retired_skipped}, files: [{path, scope: {mode, ranges, front_matter}, segments, words, filters: [{rule, filter, lines}], findings: [{rule, severity, line, col, end_line, end_col, reason, message, source}], allowed: [{allow_id, rule, line, col}]}], errors: [string]}`. Schema file: `schema/report.v1.json`; T-OUT-06 validates every golden run's JSON against it. It is written for every run whose arguments and rules file are valid, ERROR runs included. `scope.mode` is `whole_no_markers`, `whole`, `whole_markers_ignored` or `markers`. A file that could not be judged at all has no entry in `files`; its message is in `errors`. `end_line` and `end_col` are the position just after the last character. `source` is `{kind, row}` or `{kind, ref}`. `rules_run` counts the rules that judged some text: 0 when no file could be judged. A path that names the rules file or an input file is refused before anything is read from it or written: `--json would overwrite "<path>"`. That holds through a hard link and through a symbolic link, one whose target does not exist yet included, and for a file given as standard input (`check - < letter.txt`). A path that names the file or pipe that standard output goes to is refused too: `--json and standard output are the same file "<path>"`.

### 5.5 Exit codes and precedence

| Code | When |
|---|---|
| 0 | No error findings (advisory findings allowed), no ERROR conditions |
| 1 | At least one error finding, or with `--strict` at least one advisory finding; and no ERROR condition |
| 3 | Any ERROR condition (§5.7), including invalid rules, unreadable input, bad flags and internal faults |

- Precedence: ERROR over FAIL over PASS. Findings for files that were readable are still printed before the ERROR result line (T-EXIT-04).
- Unknown flags and missing arguments are exit 3, never 2 (T-EXIT-05).
- Uncaught exceptions are caught by a top-level handler and exit 3 with `ERROR claims-lint: internal error: <message>`. Node's default for an uncaught exception is exit 1, which a caller would read as FAIL (T-EXIT-06, using the test-only fault switch `CLAIMS_LINT_TEST_FAULT`: `1` throws inside a command, `timer` and `reject` fail outside one). This also holds when Node is set to silence unhandled rejections.
- A process killed by a signal cannot set its own code. **advisory** for callers such as scripts and CI: treat any code other than 0, 1 and 3 as ERROR.

### 5.6 Result line (last line of stdout)

```
PASS claims-lint: 0 errors, 2 advisory in 3 files (5 rules, 1 allowed)
FAIL claims-lint: 3 errors, 0 advisory in 1 of 2 files (5 rules, 0 allowed)
ERROR claims-lint: "<file>": checked region is empty (lines 4-5) (+1 more error)
ERROR claims-lint: "JD-001 must_pass[0]": checked region is empty (lines 1-1); 5 rules, 36 fixtures, 0 failures
PASS claims-lint validate: 5 rules (5 approved, 0 candidate, 0 retired)
PASS claims-lint selftest: 5 rules, 36 fixtures, 0 failures
FAIL claims-lint selftest: 5 rules, 36 fixtures, 2 failures (first: JD-001 must_fail[0])
PASS claims-lint selftest: 5 rules, 36 fixtures, 0 failures; 58 mutants, 0 survived
FAIL claims-lint drift: 1 changed, 0 missing, 0 ambiguous, 0 malformed; 3 ok, 1 not ledger-sourced
PASS claims-lint explain: JD-004
PASS claims-lint version: 1.1.0
```

Fixture and mutant counts above are illustrative; the validate line is exact for Jane's rules (M0); Wrenfield's is in §1.9.

A count of one is singular in the lines of `validate` and `selftest` too (`1 rule`, `1 fixture`, `1 failure`).

A regex a caller can use: `^(PASS|FAIL|ERROR) claims-lint( [a-z]+)?: ` (T-OUT-01).

### 5.7 ERROR conditions ("no silent zero")

Each is exit 3 with the exact message (T-NSZ-01 to T-NSZ-19; 12 and 13 are reserved). A region that holds no lines is named by the two marker lines around it, or by the front matter's lines:

| ID | Condition | Message after `ERROR claims-lint: ` |
|---|---|---|
| NSZ-01 | rules file missing or unreadable | `cannot read rules file "<path>": <reason>` |
| NSZ-02 | rules file invalid | the V-code message (§1.7) |
| NSZ-03 | no `approved` rules (check) | `no approved rules in "<path>" (<n> candidate)` |
| NSZ-04 | input file is empty or whitespace only | `"<file>": no text to check` |
| NSZ-05 | region empty after flattening, or without a word | `"<file>": checked region is empty (lines <a>-<b>)`; `"<file>": checked region has no words (lines <a>-<b>)` |
| NSZ-06 | `--scope markers` or `--require-markers`, no markers | `"<file>": no claims-lint markers found` |
| NSZ-07 | unsupported extension (compared without regard to case), or none, which prints `""` | `"<file>": unsupported format ".<ext>"; convert to .txt or .md first` |
| NSZ-08 | invalid UTF-8 or NUL byte | `"<file>": not valid UTF-8 text at byte <n>` |
| NSZ-09 | no input files given, or stdin empty or whitespace only | `no input files` / `stdin is empty` |
| NSZ-10 | `--only` matches no rule; or one of its IDs matches none that the command runs | `--only matched no rules`; `--only matched no rule "<id>"` |
| NSZ-11 | unbalanced, nested or inline marker, or a marker inside a fenced code block (not with `--scope whole`) | `"<file>":<line>: <detail>` |
| NSZ-12 | reserved (`--between`, §0.2) | |
| NSZ-13 | reserved (regex, §0.2) | |
| NSZ-14 | drift: ledger unreadable, or zero rows parsed from it | `ledger "<path>": no table rows with key column "<col>"` |
| NSZ-15 | drift: every rule is `external`, so nothing was compared | `drift compared 0 rules` |
| NSZ-16 | an input file that is missing or cannot be read | `cannot read "<file>": <reason>`, the reasons as in NSZ-01 |
| NSZ-17 | the JSON report cannot be written | `cannot write "<path>": <reason>` |
| NSZ-18 | selftest: every rule is retired | `no rules to test in "<path>" (<n> retired)` |
| NSZ-19 | a `.md` line that nests quotations or lists more than 100 deep | `"<file>":<line>: quotations or lists nested more than 100 deep` |

The `<detail>` of NSZ-11 is one of these, and `<line>` is the line of the marker it names. The first one in the file is reported.

| When | `<detail>` |
|---|---|
| marker text that shares its line with anything else | `marker must be alone on its line` |
| a comment that starts with `claims-lint` and is not a marker | `unknown marker; expected "claims-lint: begin" or "claims-lint: end"` |
| `begin` inside an open region | `begin inside the region opened at line <n>` |
| `end` with no open region | `end without begin` |
| `begin` that is never closed | `begin without end` |
| a marker line inside a fenced code block | `marker inside a code block` |

---

## 6. `selftest`

### 6.1 Controls

The first line is `claims-lint 1.1.0  rules: <path>  (5 rules run, 0 retired skipped)`, and with `--only` `(2 of 5 rules run, 0 retired skipped)`. Then one line follows for each fixture, rule by rule in the order of the file, whatever the order of the IDs after `--only`: must_fail, must_pass, allow, known_limits. When no fixture is run (an invalid rules file, no rule to test), there is no such line and no first line either.

For each rule with `status` `candidate` or `approved` (filtered by `--only`):

1. Run every fixture through the full `check` pipeline (scope `whole`, the fixture's `format`), with **only that rule loaded**.
2. **must_fail:** the findings must be exactly `count` findings, each with the asserted `reason` string and `severity`. Anything else fails, with one of these lines, the first that applies, about the first finding that differs (T-SELF-02 to T-SELF-04):
   - `FAIL <id> must_fail[<i>]: expected <count> finding(s), got <n>`
   - `FAIL <id> must_fail[<i>]: reason mismatch: expected '<reason>', got '<actual>'`
   - `FAIL <id> must_fail[<i>]: severity mismatch: expected <s>, got <t>`
3. **must_pass:** zero findings, else `FAIL <id> must_pass[<i>]: expected 0 findings, got <n>: '<first reason>'`.
4. **allow fixtures** (always `txt`): zero findings, and at least one occurrence counted for this entry (§3.3), else `FAIL <id> allow <allow id>: fixture <detail>`, where `<detail>` is `gives <n> finding(s): '<first reason>'` or `counts no permitted occurrence`.
5. Passing fixtures print `ok <id> must_fail[<i>]`, `ok <id> must_pass[<i>]`, `ok <id> allow <allow id>` or `ok <id> known_limits[<i>] <Ln>`. The result line is in §5.6: it counts every fixture of the four kinds, a failure is a fixture that failed, and a FAIL names the first one.
6. A fixture that `check` could not judge (§5.7: empty text, no words, a NUL character) is an ERROR, never a pass, with the fixture in place of the file name: `"JD-001 must_fail[0]": checked region is empty (lines 1-1)`. It is printed on a line of its own, the other fixtures still run, and the run exits 3.

### 6.2 `known_limits`

Fixtures under `known_limits` assert the current imperfect outcome (`expect: pass` for a miss, no findings; `expect: fail` for a false positive, at least one finding of any severity) and name a README limit (`L1` to `L9`). If the engine improves and the outcome flips, the selftest fails with `FAIL <id> known_limits[<i>]: outcome changed; update README limit <Ln>`. The README's "What this does not do" stays true by test, not by memory (T-SELF-05; P1).

### 6.3 Mutation check (`selftest --mutate`)

For each rule, build mutants, rerun the rule's fixtures against each, and call a mutant **killed** when at least one fixture changes outcome or reason. A **surviving** mutant means the fixtures do not pin that part of the rule.

| Operator | Applies to | Mutation | Fixture it forces |
|---|---|---|---|
| M-TERM | every term | delete it | a must_fail that needs that exact term |
| M-NEVER | every rule | replace all terms with a never-matching pattern | any must_fail (baseline) |
| M-NEAR-DOWN | `near.words`, `words` | N to N-1 | a must_fail at distance exactly N |
| M-NEAR-UP | same | N to N+1 | a must_pass at distance N+1 |
| M-NEARTERM | every `near` term | delete it | a must_fail that needs that near term |
| M-WHEN / M-WITH | each `when` term; each `with` term | delete it | a must_fail per `when` term; a must_pass that relies on each `with` term |
| M-WINDOW | `require_with` with `line` or `segment` | widen one step (line to segment, segment to paragraph) | a must_fail where the `with` term sits just outside the window |
| M-LINES | every `lines` filter | remove it | a must_pass that passes only because of the filter (for `only`, a prose line; for `skip`, a skipped line) |
| M-AGAINST | every allow entry whose `against` lists fewer than all `near` terms | widen it to all `near` terms | a must_fail that pairs the allowed phrase with a `near` term outside `against` |
| M-CEIL-UP / M-CEIL-DOWN | `max` | `max` plus one step / minus one step (§4.10; 12 to 13 and 11, 99.9 to 100.0 and 99.8) | a must_fail at `max` plus one step, or any must_fail between `max` and it; a must_pass (or advisory must_fail) at `max` |
| M-CASE | rules with `case: sensitive` | flip to insensitive | a must_pass that differs only in case |
| M-ALLOW | every allow entry | delete it | the allow fixture must now fail |

Output for each survivor: `SURVIVED <id> <operator>: <detail>`, for example `SURVIVED JD-001 M-TERM: deleting term "world-class" changed no fixture outcome`. Any survivor makes `selftest --mutate` exit 1 (T-MUT-01 to T-MUT-06). A survivor from M-TERM on overlapping terms ("Larkspur" and "Larkspur Analytics") is a true report that one term is redundant.

### 6.4 No silent zero inside the selftest

- A selftest that loads zero rules is ERROR: after `--only`, NSZ-10; when every rule in the file is retired, NSZ-18, whatever `--only` says.
- The result line always prints the number of fixtures and mutants run, so "0 fixtures, 0 failures" is visible. An ERROR about a fixture prints them too, after a `;` (§5.6). Zero fixtures cannot occur: V08 rejects it first (T-SELF-06).

### 6.5 The selftest must be able to fail (meta-tests)

`tests/meta/` holds rules files that are wrong on purpose. Each has an `.expected` file holding the exact last line, which names the failing fixture, and the exit code. `scripts/expect-all.sh tests/meta` runs them. The tests also compare the whole output, so the line in this table is checked too (T-SELF-01):

| File | Defect | Expected |
|---|---|---|
| `fixture-never-fires.yaml` | must_fail text does not contain the term | exit 1, `FAIL JD-901 must_fail[0]: expected 1 finding(s), got 0` |
| `wrong-reason.yaml` | reason text differs by one word | exit 1, `reason mismatch` line |
| `pass-fixture-fires.yaml` | must_pass contains the term | exit 1 |
| `dead-allow.yaml` | allow fixture with no forbidden term | exit 3, V18 |
| `known-limit-flipped.yaml` | known_limits expects pass, rule now fires | exit 1, `outcome changed` line |

`tests/mutation-meta/` holds the cases that need `--mutate`, so M1 can run `tests/meta` before the mutation check exists. `scripts/expect-all.sh tests/mutation-meta` runs them (M2):

| File | Defect | Expected |
|---|---|---|
| `untested-term.yaml` | three terms, two must_fail fixtures | `--mutate` exit 1, `SURVIVED JD-905 M-TERM` |
| `no-boundary.yaml` | near rule without distance-N fixture | `--mutate` exit 1, `SURVIVED JD-906 M-NEAR-DOWN` |
| `untested-filter.yaml` | `lines: { only: [dated] }` with no prose must_pass | `--mutate` exit 1, `SURVIVED JD-907 M-LINES` |

---

## 7. `drift`

A ledger changes legitimately: a fact becomes true, a wording is corrected. A rule approved against an older row text can go stale. `drift` reports it; it never edits anything.

### 7.1 Reading the ledger

- Markdown tables are read from the ledger file. A table is used when its header contains `key_column` (default `Claim`). Other tables (for example a status-vocabulary table) are ignored.
- Header cells are normalised for matching: emoji and other symbol characters (Unicode categories So and Sk, plus U+FE0F) removed, Markdown emphasis removed, whitespace collapsed, case-folded. So `✅ Permitted` matches `Permitted`.
- Row key: the key cell with Markdown emphasis, backticks, emoji and symbol characters removed, whitespace collapsed. `claims-lint drift --list-rows` prints every key exactly as a rule must spell it.
- Cell hash: `sha256` of the cell text after NFC, trimming and whitespace collapse. Decoration is **not** removed for hashing: adding a star to a ⛔ cell counts as a change. Loud by design.
- A row whose cell count differs from its header's is `MALFORMED`. The parser never guesses columns (T-DRIFT-06).
- A rule whose hash columns are missing from its row's table header is `MALFORMED` for that rule; drift never hashes a column it cannot find (T-DRIFT-07).
- drift does not parse the Status cell. A status change shows as `CHANGED Status`, because Status is a hash column.

### 7.2 Report

One line per rule, then the result line (§5.6):

| Status | Meaning | Exit effect |
|---|---|---|
| `OK` | every stored hash matches | none |
| `CHANGED <columns>` | named columns changed, for example `CHANGED Forbidden` | 1 |
| `MISSING` | no row with that key | 1 |
| `AMBIGUOUS` | two or more rows with that key | 1 |
| `MALFORMED` | the row exists but has the wrong cell count | 1 |
| `NOT_LEDGER_SOURCED <ref>` | `source.kind: external` | none, but listed by name |

- Exit 0 when every ledger-sourced rule is `OK`. Exit 1 on any other status above. Exit 3 on NSZ-14, or on NSZ-15 when every rule is `NOT_LEDGER_SOURCED` (T-DRIFT-01 to T-DRIFT-09).
- `--stamp RULE_ID` prints the current hashes as a YAML snippet for the rules' owner to paste after re-approving the rule. It does not write the rules file, so re-approval stays a human act (T-DRIFT-10).
- The ledger file is opened read-only. T-DRIFT-11 records the ledger's sha256 before and after a run and requires them equal.
- `check` does not read the ledger. Drift is a separate gate, so a user without a ledger can still run `check`. A user with one runs `drift` first and `check` only when it exits 0.

---

## 8. Test plan for the tool itself

Framework: `vitest`. CLI tests spawn the built binary and assert exit code, last line and, for goldens, the full stdout. A case is a command plus an `.expected` file holding the exit code and the exact last line. `scripts/expect.sh CASE.expected -- COMMAND...` runs one case; `scripts/expect-all.sh DIR...` runs every case in the directories. In an `.expected` file, `exit:` is one decimal number from 0 to 255, and a repeated `exit:`, `last:` or `command:` line is ERROR (exit 3), as is a case file whose name holds a control character. The words of a `command:` line are split on whitespace, with no quoting, so no argument in a case can hold a space (advisory: a limit, not a check).

### 8.1 Unit and CLI tests by area

| Area | IDs | What they assert |
|---|---|---|
| Validation | T-VAL (one per active V-code: V01 to V06, V08, V10, V12 to V20) | each invalid file exits 3 with its exact message |
| Normalisation | T-NORM-01 to 09 | NFKC; deleted Cf characters, bidi controls included (02); quotes; spaces, U+2028 and U+2029; hyphens; en dash and em dash left distinct (04); CRLF columns (05); property test for offsets (06); a soft hyphen produced by `&shy;` is deleted (07); step 1 equals NFKC of the whole text when it holds no note mark, with an offset map that never goes backwards (08); note marks (09) |
| Markdown | T-MD-01 to 07 | emphasis join (01); a link's text joins its sentence, its address and title stand apart (02); entities (03); HTML tags (04); block boundaries become paragraph breaks (05); front matter excluded (06); inline and fenced code checked (07) |
| Scope | T-SCOPE-01 to 11 | two regions (01); unbalanced (02); nested (03); `--require-markers` without markers (04); inline marker (05); original line numbers (06); marker inside a fenced code block (07); `auto` with no markers says so in the header (08); front matter excluded (09); header shows ranges (10); `--scope whole` ignores markers and mistakes in them (11) |
| Line filters | T-LINES-01 to 06 | `dated` selects a dated non-bullet line (01); date forms `2019 - 2023`, `05/2019` U+2013 `03/2023`, `5/2019 to Present`, `May 2019 - March 2023`, `June - Aug. 2019` (02); a dated bullet is not a `dated` line (03); `section` skip runs to the next heading of the same or higher level, or the end (04); `top_block` (05); the header prints selected line counts, zero included (06) |
| Segments | T-SEG-01 to 09 | sentence split (01); abbreviations and initials (02); `Node.js`, `18.0`, `.NET` not boundaries (03); list items (04); default line join and `--split-lines` (05); table cells (06); a listed abbreviation widens a window and an unlisted one narrows it, both asserted (07); word tokenisation (08); `.txt` paragraphs start at headings and after bullets, on a file converted from `.docx` with no blank lines (09) |
| Terms | T-TERM-01 to 06 | letter edges (01); punctuation edges `C#`, `.NET`, `5+` (02); whitespace and line-break flex (03); hyphen flex (04); no stemming: `launch` misses `launched`, `contract` misses `contractor` (05); case-sensitive rule (06) |
| forbid | T-FORBID-01 to 04 | single term; near both directions; nearest near term reported; one finding per anchor |
| allow | T-ALLOW-01 to 06 | masking passes (01); laundering still fails (02, same as T-ADV-06); partial overlap masks nothing (03); counts and `--show-allowed` (04); allow follows the rule's case (05); `against` leaves other `near` terms firing on a masked anchor (06) |
| require_with | T-REQ-01 to 05 | each window kind (`line`, `segment`, `paragraph`); two groups; one finding per window; a `with` term on a filtered-out line still counts (04); term outside window fails (05, same as T-ADV-07) |
| ceiling | T-CEIL-01 to 06 and T-NUM | decision rules 1 to 4; `near` context required (03); `gap_words`; known limit L5 (06). T-NUM: one row per form in §4.10, including `twenty-five`, `half a dozen`, `3-12`, `8+`, `more than 4`, `up to 5`, `between 3 and 5`, `1,200`, `12 hours or more`, `half-dozen`, the list markers `6.` and `6)`, `level-6`, the hyphenated words `6-engineer`, `12-developer`, `8-data-engineers`, `fourteen-hour`, the decimals `12.5`, `1,200.5` and `0.30` (equal to `0.3`), `over 99.9` (100.0+), `40%`, `30.5 percent`, `31 per cent`, a sentence-final `12 hours.` read as 12, and the years of §4.10 |
| Output | T-OUT-01 to 07 | golden stdout and last line (01); header line (02); hidden characters shown (03); dedup (04); byte-identical reruns, paths printed as given (05); JSON validates against schema (06); `explain` output and the `--version` result line (07) |
| Exit codes | T-EXIT-01 to 08 | 0, 1, 3 cases (01 to 03); ERROR outranks FAIL with findings still printed (04); unknown flag is 3 (05); injected fault is 3 (06); `--strict` (07); advisory-only run is 0 (08) |
| Selftest | T-SELF-01 to 06 | meta files (01); each failure message (02 to 04); known_limits flip (05); counts printed (06) |
| Mutation | T-MUT-01 to 06 | each operator family kills on the example rules (both files); each meta survivor is reported by name |
| Drift | T-DRIFT-01 to 11 | OK (01); CHANGED names the column (02); MISSING (03); AMBIGUOUS (04); a status change reported as `CHANGED Status` (05); MALFORMED: two rows on one line, and a row with an extra cell (06); a second table with the same key column but without the hash columns, `MALFORMED` for the rules citing it (07); NOT_LEDGER_SOURCED listed (08); zero compared is 3 (09); `--stamp` prints, writes nothing (10); ledger bytes unchanged (11) |
| No silent zero | T-NSZ-01 to 19 | one case per active row of §5.7 (12 and 13 reserved) |
| Zero model calls | T-NET-01 | `scripts/check-deps.js` asserts runtime dependencies are exactly the approved list (§9.1); `git grep -nE "fetch\(|require\(['\"](http|https|net|dns)|from ['\"](node:)?(http|https|net|dns)['\"]" src/` returns nothing. A partial check, labelled as such in the README |

### 8.2 Adversarial cases (invented to break the engine)

Each is one or more files under `tests/adversarial/`, with an `.expected` file (exit code and last line) and an `.out` file (the whole output). All but 08 and 17, which are rules files themselves, use Jane Doe's rules. T-ADV-09, 10 and 13 need stdin, a generated file and an environment variable, so they are tests in `tests/cli/check.test.ts`.

| ID | Attack | Input (abridged) | The tool must |
|---|---|---|---|
| T-ADV-01 | Hidden characters inside a term | `I single<U+00AD>-handedly rebuilt it.` (without the hyphen it reads "singlehandedly", which is another term); `best<U+2011>in<U+2011>class`; `ｗｏｒｌｄ-class` (full-width); `world<U+202E>-class` (bidi control) | FAIL with the normal reason for JD-001; the column points at the first original character; `text:` shows `<U+00AD>` |
| T-ADV-02 | Markdown splits a term | `**single**-handedly`; `[our team](https://example.com/world-class)` (term inside a URL); `best&#8209;in&#8209;class`; `single&shy;-handedly` | FAIL with JD-001 reasons |
| T-ADV-03 | Hard wrap through a claim | `Mentored nine\nengineers` in Markdown, and in `.txt` when the second line is not itself a heading line (one of 30 characters or fewer starts a new paragraph, §4.6); `best-in-\nclass` | FAIL (JD-003, with the default `newline_is_boundary: false`; JD-001) |
| T-ADV-04 | Abbreviation used to break a window | `Fluent, e.g. in Spanish.` | FAIL JD-004 at distance 2. The control `I am fluent in Python. My Spanish is conversational.` must PASS |
| T-ADV-05 | Number evasion | `Mentored a dozen engineers`; `Mentored 5+ engineers`; `Mentored six to eight engineers`; `Mentored more than 5 engineers`; `Mentoring a 6-engineer team` | FAIL with `12`, `5+`, `8`, `6+`, `6` respectively; `Mentored many engineers` PASS as known limit L5 |
| T-ADV-06 | Allow laundering | `Fluent Spanish; native English speaker.`; `Native English speaker, fluent in Spanish.` | FAIL on `Fluent` / `fluent`; masked count 1 in each |
| T-ADV-07 | Required term satisfied elsewhere | A résumé, no blank lines, whose Larkspur header lacks the vendor; Quillon Talent is named in a bullet below and in the Summary | FAIL JD-002 on the header line. A file-wide window would PASS this, and so would a paragraph window on a file with no blank lines |
| T-ADV-08 | Duplicate YAML key | a rule with two `terms:` keys, the second harmless | ERROR exit 3, V16, before any check runs |
| T-ADV-09 | Markdown piped as plain text | `**single**-handedly` on stdin, without and then with `--stdin-format md` | PASS without (the documented trap of §4.1); FAIL JD-001 with |
| T-ADV-10 | Large input | a 1 MB `.txt` with the Jane rules | completes; the test's own timeout is 60 seconds, generous enough not to flake on slow CI |
| T-ADV-11 | Marker smuggled mid-line | `Text <!-- claims-lint: end --> single-handedly` inside a region | ERROR NSZ-11, not a shortened region |
| T-ADV-12 | Case and boundary edges | `WORLD-CLASS`; `world-classy`; `Director-level`; `directors` | FAIL (JD-001 is case-insensitive); PASS by the word-boundary rule; FAIL (a hyphen is not a letter); PASS (case-sensitive, and boundary) |
| T-ADV-13 | Crash posing as a finding | `CLAIMS_LINT_TEST_FAULT=1` | exit 3 with `internal error`, never 1 |
| T-ADV-14 | Empty after flattening | a `.md` region holding only an HTML comment and an image with empty alt text | ERROR NSZ-05 |
| T-ADV-15 | Lookalike letter | `A w<U+043E>rld-class data team.` (Cyrillic o) | PASS, as known limit L8 |
| T-ADV-16 | Marker inside code | a fenced code block holding `<!-- claims-lint: end -->` inside a marked region | ERROR NSZ-11, not a shortened region |
| T-ADV-17 | Feature not in this version | a rule with a `regex:` key; a rule with `type: status_gate` | ERROR exit 3, V05; ERROR exit 3, V03 |

### 8.3 Goldens

`examples/jane-doe/samples/` holds three files: `clean-cover-letter.md` (PASS), `bad-resume.md` (FAIL, the output in §5.2), and `letter-with-quoted-posting.md` (markers around the candidate's text; the quoted posting contains "world-class" and "fluent in Spanish" and must not be flagged). `examples/wrenfield-aq/samples/` holds `product-page.md` (FAIL: one WL-002 and one WL-004 finding, with the WL-003 allow counted once). Each sample has a golden stdout in `tests/golden/` (T-OUT-01).

---

## 9. Repository, CI, licence and public readiness

### 9.1 Repo layout, scripts and dependencies

```
claims-lint/
  README.md                 # what it does, who will use it (Proofline), how to run, "What this does not do" (L1 to L9), how this was built
  LICENSE                   # MIT (9.5)
  package.json              # "private": true until a publish decision; bin: claims-lint
  package-lock.json
  tsconfig.json
  .nvmrc                    # current Node LTS, pinned
  .gitignore                # node_modules, dist, *.private.yaml, *.private.md
  src/
    cli.ts                  # argument parsing, exit-code handler
    rules/{schema,validate,load}.ts
    text/{decode,normalize,markdown,scope,segment,words,lines}.ts
    match/{terms,allow}.ts
    engine/{forbid,require-with,ceiling,numbers}.ts
    report/{text,json}.ts
    selftest/{run,mutate}.ts
    drift/{ledger,hash,report}.ts
  schema/{rules.v1.json,report.v1.json}
  examples/NAMES.md        # every invented name in examples and tests
  examples/jane-doe/{LEDGER.md,rules.yaml,samples/}
  examples/wrenfield-aq/{LEDGER.md,rules.yaml,samples/}
  tests/{unit,cli,adversarial,meta,mutation-meta,drift,invalid,no-silent-zero,golden,fixtures}/
  scripts/{expect.sh,expect-all.sh,check-deps.js,public-readiness.sh,check-provenance.js,term-overlap.js,triage-complete.js}
  docs/DESIGN.md            # this file
  .github/workflows/ci.yml
```

**Language and build.** TypeScript on Node, compiled by `tsc` to `dist/`; the `bin` entry points at `dist/cli.js`. ES modules (`"type": "module"`).

**npm scripts.** Every task's gate is `npm run check`, so it must exist from the first commit and stay meaningful:

| Script | Runs |
|---|---|
| `build` | `tsc -p tsconfig.json` |
| `typecheck` | `tsc -p tsconfig.json --noEmit` |
| `test` | `vitest run` (one run, no watch) |
| `check` | `typecheck`, then `test`; exits 0 only when both pass |

**Runtime dependencies, exactly this list** (checked by `scripts/check-deps.js`, T-NET-01): `yaml` (YAML 1.2 core schema, duplicate keys as errors, line positions); `mdast-util-from-markdown` (CommonMark with source positions on every node); and the GitHub-table pair `micromark-extension-gfm-table` and `mdast-util-gfm-table` (§4.3 and §4.6 need table cells). Development dependencies (`typescript`, `vitest`, `@types/node`) are not limited by the list. Adding a runtime dependency is a change to this section first. The check covers the package itself, not only its name: a version range from the npm registry, no alias, no address, and a lock entry that resolves to that same package.

### 9.2 (reserved)

Files that hold private inputs to the local checks (§9.6) live outside this repository and are never committed. `.gitignore` covers `*.private.yaml` and `*.private.md` as a second guard (P14).

### 9.3 How the public sample ledger stays fictional

1. **Names are invented and listed.** `examples/NAMES.md` lists every proper noun used in the repo's examples and tests (Jane Doe, Larkspur Analytics, Quillon Talent, Wrenfield Labs, AQ-1, AQ-2) and says they are invented. **advisory:** before M4, the maintainer searches each name to confirm no real organisation or product uses it in a way that could confuse.
2. **No real names, employers or projects anywhere in tree or history**, other than the maintainer's own name and GitHub handle, which appear as the author, in commit metadata and in the licence line. A term list held outside the repo is matched against every tracked file and the full patch history (P4). CI cannot run it because the list is private; the maintainer runs it locally before each push. The README says so.
3. **No rules from a real ledger.** `scripts/term-overlap.js <example rules file> <other rules file>` exits 1 if any term (`terms`, `when`, `with`), near term or allow term appears in both files, compared after the normalisation of §4.2 and without regard to case (P5). Both files are read by the tool's own loader, so a term means the same to both; one that the loader refuses is an ERROR with a fixed text. `nouns` are left out: two unrelated ledgers may both count hours. It names the rule and the term of the first file only, and says no more about the second than that it holds the same term.
4. **No structural transposition.** Sample rows are written fresh for each example, not adapted row by row from a real ledger. The types necessarily match (vendor contract, ceiling, language level). **advisory:** the maintainer reads each `LEDGER.md` before M4 with that question in mind.
5. **No private paths or file names.** P6, whose patterns live in a file held outside the repo, so the check itself names nothing.

### 9.4 CI (`.github/workflows/ci.yml`, one job)

```
- checkout (full history, fetch-depth: 0)
- setup-node from .nvmrc
- npm ci
- npm audit --omit=dev --audit-level=high             # runtime dependencies only
- npm run build
- npm run check
- npx --no-install claims-lint validate --rules examples/jane-doe/rules.yaml
- npx --no-install claims-lint validate --rules examples/wrenfield-aq/rules.yaml
- npx --no-install claims-lint selftest --rules examples/jane-doe/rules.yaml --mutate
- npx --no-install claims-lint selftest --rules examples/wrenfield-aq/rules.yaml --mutate
- scripts/expect-all.sh tests/meta                      # the selftest can fail
- scripts/expect.sh tests/golden/bad-resume.expected -- \
    npx --no-install claims-lint check examples/jane-doe/samples/bad-resume.md --rules examples/jane-doe/rules.yaml
- scripts/expect.sh tests/golden/product-page.expected -- \
    npx --no-install claims-lint check examples/wrenfield-aq/samples/product-page.md --rules examples/wrenfield-aq/rules.yaml
- npx --no-install claims-lint drift --rules examples/jane-doe/rules.yaml
- npx --no-install claims-lint drift --rules examples/wrenfield-aq/rules.yaml
- node scripts/check-deps.js
- secret scan over full history, merges included (gitleaks, version and SHA-256 of the download pinned)
- scripts/public-readiness.sh --ci                      # P1, P2, P3, P7, P9, P11, P13, P14
                                                        # (P4, P5, P6, P12, P16 need private inputs: local only)
```

- gitleaks is installed before `npm run check`, because the tests of the readiness scripts run it.
- `scripts/public-readiness.sh --ci` runs on pushes only. On a pull request GitHub checks out a merge commit that it makes itself, so P7 could never pass there.
- It runs on every pull request and on every push to `main`, with `permissions: contents: read` and nothing more.
- Every `uses:` is pinned to a full commit SHA (P13).
- Every `npx` step has `--no-install`, so CI runs this project's own `bin` and never downloads a registry package of the same name. The build makes `dist/cli.js` executable: npx does so only when it first links the package, not when the npm cache is restored from an earlier run.
- The CI job starts at M0 with the steps whose commands exist then (checkout, setup-node, `npm ci`, the audit, build, `npm run check`, the two `validate` commands) and grows by milestone.
- The expected-FAIL step means CI shows the gate rejecting bad input on every run, not only passing.
- Steps for commands that do not exist yet are added in the milestone that builds them; CI never runs a command that is expected to be missing.

### 9.5 Licence

MIT, chosen by the maintainer on 2026-12-26. `LICENSE` holds the standard MIT text with the line `Copyright (c) 2026 Chad Justice`, and `package.json` says `"license": "MIT"`. P2 checks that the file holds that text, whatever its copyright line says.

### 9.6 Public-readiness checklist

`scripts/public-readiness.sh --ci` or `--local` runs its items in the order of the table and exits 1 at the first failure, printing the item ID. `--ci` runs P1, P2, P3, P7, P9, P11, P13 and P14; `--local` runs those and P4, P5, P6, P12 and P16. P8, P10 and P15 have no step in it.

- Each item prints `ok P<n> <item>`; the last line is `PASS public-readiness: <n> items`, `FAIL public-readiness: P<n> <what was found>` or `ERROR public-readiness: <reason>`, with exit codes 0, 1 and 3.
- A check that could not run is an ERROR, never a pass: a tool that is not installed, an unset or missing private input, a list with no usable line or with a byte order mark, a tracked file that cannot be read, a shallow clone.
- A list line that is blank is an ERROR, because an empty pattern matches everything or, in some versions of `grep`, nothing.
- P4 and P6 search the tracked files as they are on disk and as they are staged, their names, the message and patch of every commit on every ref (merges against each parent, binary files as text, names with accents as letters), every file name the history has held, and the names of refs and the messages of tags. The commands in the table are the short form.
- What a private pattern matched is never printed. P4 and P6 print the number of matching lines and the files or commits they are in. A file name is printed only when neither private list matches it, whichever item found the file; otherwise it is counted and not named. A private input is named by its variable, and a log by its number, never by its path.

| ID | Item | Check |
|---|---|---|
| P1 | README has `## What this does not do` with bullets L1 to L9, where a reader sees them. L1 to L5, L8 and L9 are each matched by a `known_limits` fixture of a rule that `selftest` runs; L6 by a test named T-NSZ-07 and L7 by one named T-NET-01 | the script reads the README as Markdown and matches each `L<n>` to its fixture or test |
| P2 | Licence chosen | `LICENSE` holds the MIT text (§9.5) |
| P3 | No secrets in tree or history | gitleaks finds nothing in the history of every ref, merges included, nor in the tracked files as they are on disk and as they are staged |
| P4 | No names other than the maintainer's own; no employers, vendors or projects (local) | `! git grep -nIiwF -f "$DENYLIST"` and `! git log -p --all \| grep -nIiwF -f "$DENYLIST"` |
| P5 | No rule terms shared with the private rules (local) | `node scripts/term-overlap.js examples/jane-doe/rules.yaml "$PRIVATE_RULES"` and the same for `examples/wrenfield-aq/rules.yaml` exit 0 |
| P6 | No private paths or file names (local) | `! git grep -nIE -f "$PRIVATE_PATTERNS"` and the same over `git log -p --all` |
| P7 | Commit identity | `git log --all --format='%an <%ae>%n%cn <%ce>' \| sort -u` prints only `Chad Justice <74884342+chadjustice25@users.noreply.github.com>` |
| P8 | Clean history | P3 to P7 run over `--all` history; a history that fails any of them is replaced by a fresh `git init` before the first push. **advisory:** the fresh-init decision is the maintainer's |
| P9 | Commit trailers | `git log --all --format=%B \| grep -c 'Claude-Session:'` returns 0 |
| P10 | CI green on the default branch (after the maintainer pushes) | `gh run list --branch main --limit 1 --json conclusion -q '.[0].conclusion'` prints `success` |
| P11 | Zero model calls, no network | T-NET-01 |
| P12 | Build provenance accurate (local) | `node scripts/check-provenance.js "$HARNESS_LOG"` checks the table under `## How this was built` against the work orders and the private log (below) |
| P13 | Actions pinned | every `uses` value in `.github/workflows/`, read as YAML, ends in `@` and 40 hex digits |
| P14 | No private files tracked; no accidental npm publish | `git ls-files \| grep -i private` prints nothing; `node -e "process.exit(require('./package.json').private===true?0:1)"` |
| P15 | Fictional names searched | **advisory** (§9.3 item 1) |
| P16 | The repo's own prose passes the maintainer's private rules (local) | `claims-lint check README.md docs/DESIGN.md --rules "$PRIVATE_RULES" --scope whole` exits 0. Advisory findings alone do not change the exit code (§5.5) |

**P12.** The table in the README has one row for each work order with status `merged`: its number, the tokens its workers used and the number of attempts. A row passes when the harness log holds that many attempt records for the order and their tokens add up to the figure. An order the orchestrator did itself has no attempt record and is written `0` attempts and `-` tokens. A total under the table must be the sum of its rows. A missing row, an extra row, a row that is not in this form, two orders with one number and a figure that differs are each a FAIL.

Making the repo public and setting its visibility are the maintainer's actions. Nothing in this design or its scripts changes a repository's visibility, creates a repository or pushes.

---

## 10. Milestones

**Order.** The maintainer decided on 2026-12-26 that the first public release is a working `check`. The milestones are built in the order M0, M1, M3, M4, and M2 follows as a later public release. The names stay, because work orders and reviews cite them. `ceiling` moves from M2 to M1: both shipped examples hold a `ceiling` rule, so without it `check` could not run either of them. Until M2, `--mutate`, `explain` and `drift` are unknown commands or flags (exit 3), the examples' hashes stay the `sha256:<...>` placeholders, and the README says so.

Every milestone after M0 also requires the commands of the milestones built before it to still pass. Each milestone is split into work orders in `docs/tasks/`; every work order's gate is `npm run check`, and its "Done when" adds the milestone commands it makes true.

### M0: schema and `validate`

Scope: YAML loading (§1.1), JSON schema, V01 to V17, V19 and V20, `validate` command, exit-code handler, `expect.sh` / `expect-all.sh`. V18 moves to M1 because it needs the text pipeline. Hashes are checked for presence only; their values are stamped at M2.
Done when:
```
npm ci && npm run build && npm test -- tests/unit/validate
npx claims-lint validate --rules examples/jane-doe/rules.yaml        # exit 0; last line "PASS claims-lint validate: 5 rules (5 approved, 0 candidate, 0 retired)"
npx claims-lint validate --rules examples/wrenfield-aq/rules.yaml    # exit 0; last line "PASS claims-lint validate: 5 rules (5 approved, 0 candidate, 0 retired)"
scripts/expect-all.sh tests/invalid                                  # every active V-code but V18 exits 3 with its exact line
```

### M1: text pipeline, line filters, all three rule types, `allow`, `check`, `selftest`

Scope: §2 (line filters included), §3, §4, §5 without `explain` and `drift` (text and JSON output, exit codes, NSZ), §6.1, §6.2, §6.4, §6.5 (`tests/meta` only), V18, and the adversarial cases of §8.2. `selftest --only` runs only the rules it names.
Done when:
```
npm test
npx claims-lint validate --rules examples/jane-doe/rules.yaml        # still exit 0, V18 now included
npx claims-lint selftest --rules examples/jane-doe/rules.yaml        # exit 0
npx claims-lint selftest --rules examples/wrenfield-aq/rules.yaml    # exit 0
scripts/expect-all.sh tests/meta tests/no-silent-zero tests/adversarial
scripts/expect.sh tests/golden/bad-resume.expected -- \
  npx claims-lint check examples/jane-doe/samples/bad-resume.md --rules examples/jane-doe/rules.yaml
scripts/expect.sh tests/golden/product-page.expected -- \
  npx claims-lint check examples/wrenfield-aq/samples/product-page.md --rules examples/wrenfield-aq/rules.yaml
```

### M2: mutation check, `explain`, `drift` (after the first public release)

Scope: §6.3, §7, `explain`. Both examples' hashes are stamped here with `drift --stamp`, the first time a tool exists that computes them.
Done when:
```
npm test
npx claims-lint selftest --rules examples/jane-doe/rules.yaml --mutate     # exit 0; last line ends "0 survived"
npx claims-lint selftest --rules examples/wrenfield-aq/rules.yaml --mutate # exit 0; last line ends "0 survived"
scripts/expect-all.sh tests/mutation-meta tests/drift
npx claims-lint drift --rules examples/jane-doe/rules.yaml                 # exit 0
npx claims-lint drift --rules examples/wrenfield-aq/rules.yaml             # exit 0
npx claims-lint explain JD-004 --rules examples/jane-doe/rules.yaml        # exit 0; last line "PASS claims-lint explain: JD-004"
```

### M3: first private run

The maintainer runs the tool on private text with a private rules file, outside this repository. Nothing in this repo is built or changed for it, apart from `scripts/triage-complete.js`, whose job is given in its own work order.

### M4: public readiness (the first public release)

Scope: README, licence, CI, §9.6.
Done when:
```
DENYLIST=<private> PRIVATE_PATTERNS=<private> PRIVATE_RULES=<private> HARNESS_LOG=<private> \
  scripts/public-readiness.sh --local          # exit 0 (P1 to P7, P9, P11 to P14, P16)
gh run list --branch main --limit 1 --json conclusion -q '.[0].conclusion'   # "success", after the maintainer pushes (P10)
```
The private scans, the visibility change and the push are the maintainer's.
