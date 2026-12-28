# claims-lint

claims-lint checks your text against a list of claims you have decided you may and may not make.

You write the rules once, from a ledger of what is true: "mentored three to five engineers, never more", "splash resistant, not waterproof". Then you run it on every résumé, product page or report before it goes out. It finds the sentence that says more than the ledger does, and names the rule and the ledger row behind it.

It makes no model calls and uses no network. The same text and rules always give the same report.

Proofline, another project of mine, will use it.

AI agents wrote the code from 25 written work orders, and I ran the process. [How this was built](#how-this-was-built) has the checks, the outside reviews and what went wrong.

## See it work

Jane Doe is invented, and so is everything in her ledger. Her résumé names an employer without the staffing vendor, and rounds "three to five engineers" up to five:

```
$ node dist/cli.js check examples/jane-doe/samples/bad-resume.md --rules examples/jane-doe/rules.yaml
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

Look at `allowed: 1` too. "Native" near "Spanish" is forbidden, but her ledger lets her say "native English speaker", so one exception permits it. The report counts every exception it uses, so a pass never hides one.

## Try it

You need Node 24. It is not on npm yet, so clone this repository and run:

```
npm ci
npm run build
node dist/cli.js check examples/jane-doe/samples/bad-resume.md --rules examples/jane-doe/rules.yaml
node dist/cli.js selftest --rules examples/jane-doe/rules.yaml
```

| Command | What it does |
|---|---|
| `check FILE... --rules RULES` | Checks `.txt` and `.md` files, or stdin with `-`. `--json OUT` also writes a report for other programs |
| `selftest --rules RULES` | Runs every rule that isn't retired against its own examples, and fails if one does not give its stated result |
| `validate --rules RULES` | Checks the rules file itself |

`npm run check` runs the tests. Some of them need [gitleaks](https://github.com/gitleaks/gitleaks) on your PATH.

| Exit code | Meaning |
|---|---|
| 0 | PASS. The text was checked and no error was found |
| 1 | FAIL. At least one error was found, or an advisory with `--strict` |
| 3 | ERROR. Nothing can be said about the text: a missing file, a broken rule, an empty section, a crash |

Exit code 3 is there so that "nothing was checked" can never look like "nothing was wrong".

## What a rule looks like

```yaml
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
```

This is the first rule of [Jane Doe's file](examples/jane-doe/rules.yaml), without its known limits. Every rule carries text it must reject, with the exact reason, and text it must accept. `selftest` runs them all, except those of retired rules.

| Rule type | It finds | Example |
|---|---|---|
| `forbid` | a term, alone or near another term | "fluent" within six words of "Spanish" |
| `require_with` | a term without the words that must go with it | "UL" without "pending" |
| `ceiling` | a number above a limit | "a dozen engineers" when the limit is five |

It reads through what usually hides a claim from a plain search: Markdown inside a word, invisible characters, a line break in the middle of a phrase, numbers written as words. [`tests/adversarial/`](tests/adversarial) holds those attacks, each with its full expected output.

There are two worked examples: [a résumé](examples/jane-doe) and [a product page](examples/wrenfield-aq).

## What this does not do

- **L1.** It does not judge truth. It enforces the rules it has, and misses every claim it has no rule for.
- **L2.** It does not understand negation. "I am not fluent in Spanish" fires the same rule as "I am fluent in Spanish".
- **L3.** It does not follow references across sentences. "I speak Spanish. I am fluent." passes.
- **L4.** It does not recognise paraphrase. "By myself" is not "single-handedly".
- **L5.** It does not read vague quantities ("many engineers"), currency amounts or suffixes ("$2M", "5k users"). It also takes some counts from 1900 to 2099 for years ("in 2000 private homes").
- **L6.** It reads `.txt`, `.md` and stdin only. Convert `.docx` and `.pdf` first.
- **L7.** It makes no model calls, uses no network, sends no telemetry and rewrites nothing. The check for this is partial: it looks at the dependency list and searches the source for network modules.
- **L8.** It does not detect lookalike letters. A Cyrillic "о" inside a Latin word defeats a term.
- **L9.** Its number words and abbreviations are English. Terms in any language match literally, but "seis engineers" is not read as a number.

Each limit has a test that fails if it stops being true, so this list cannot go stale quietly.

Three parts of the [design](docs/DESIGN.md) are not built yet: `explain`, `drift` (which reports when the ledger has changed since a rule was approved) and `selftest --mutate` (which breaks each rule on purpose to prove its examples notice). Until then, the `sha256:<...>` values in the example rules are placeholders, and a rule of yours that cites a ledger row needs the same ones.

## How this was built

AI agents wrote the code, and I ran the process. I set the scope, settled the design questions that were mine to settle, and approved the token estimate before each worker started and each push.

1. **One specification.** [`docs/DESIGN.md`](docs/DESIGN.md) says what the tool must do. When code and design disagreed, one of them was corrected on purpose.
2. **Work orders.** An orchestrating agent (Claude Opus or Claude Fable) cut the work into the orders in [`docs/tasks/`](docs/tasks). Each names the files a worker may change, the checks it must pass and what is out of scope.
3. **Usually one worker per order.** A smaller model (Claude Sonnet 5.5) built most of them, each in its own copy of the repository. The orchestrator did three small ones itself.
4. **A gate.** A script decided whether the work passed: type check, every test, and no file changed that the order does not list.
5. **A reading after the gate.** The orchestrator read the code and broke it on purpose to see whether a test noticed. It changed something in every order that a worker built from 014 on, after the gate had passed, sometimes only the tests and sometimes real bugs: `nine<br>engineers` was read as one word, and "no more than five" as six or more.
6. **Reviews by other vendors' models.** Models from Google and OpenAI reviewed most of the orders up to 013, and an OpenAI model reviewed 014 to 021 together. That last review found 75 problems, and I had them all fixed before release. The fixes themselves, orders 022 to 025, have had no outside review. The orchestrator tried to reproduce each finding before anything was changed, and [`docs/reviews/`](docs/reviews) holds the reviews and what came of them.
7. **Checks before each push.** Some checks use private lists of names and paths, so they can't run on GitHub. I run them on my own machine before each push.

Each order's file ends with its result, including what went wrong. These are the workers' logged attempts and tokens:

| Order | What | Attempts | Tokens |
|---|---|---|---|
| [001](docs/tasks/001-skeleton.md) | Project skeleton | 1 | 80,604 |
| [002](docs/tasks/002-rules-loader.md) | Rules file loader | 1 | 99,181 |
| [003](docs/tasks/003-validate-rules.md) | Rules file validation | 1 | 153,578 |
| [004](docs/tasks/004-validate-command.md) | `validate` command | 2 | 353,067 |
| [005](docs/tasks/005-examples.md) | The two examples | 1 | 81,407 |
| [006](docs/tasks/006-ci.md) | CI | 1 | 75,775 |
| [007](docs/tasks/007-validate-fixes.md) | Fixes from a review | 1 | 98,120 |
| [008](docs/tasks/008-test-hardening.md) | Stronger tests, from a review | 2 | 237,946 |
| [009](docs/tasks/009-async-fault.md) | Crash handler tests, from a review | 0 | - |
| [010](docs/tasks/010-selector-keys.md) | Fix from a review | 1 | 83,280 |
| [011](docs/tasks/011-second-review-fixes.md) | Fixes from a review | 1 | 137,463 |
| [012](docs/tasks/012-loader-fixes.md) | Fixes from a review | 1 | 113,196 |
| [013](docs/tasks/013-key-fixes.md) | Fixes from a review | 3 | 408,520 |
| [014](docs/tasks/014-text-core.md) | Text core: normalising, sentences, terms | 1 | 156,371 |
| [015](docs/tasks/015-markdown-scope-lines.md) | Markdown, scope markers, line filters | 1 | 206,916 |
| [016](docs/tasks/016-rule-engine.md) | Rule engine | 1 | 298,443 |
| [017](docs/tasks/017-check-command.md) | `check` command | 1 | 241,106 |
| [018](docs/tasks/018-selftest.md) | `selftest` command | 1 | 254,772 |
| [019](docs/tasks/019-samples-adversarial.md) | Samples and adversarial cases | 0 | - |
| [020](docs/tasks/020-readiness-scripts.md) | Checks before going public | 1 | 274,873 |
| [021](docs/tasks/021-first-run-fixes.md) | Fixes from the first real runs | 0 | - |
| [022](docs/tasks/022-review-fixes-text.md) | Fixes from a review: reading text | 1 | 352,335 |
| [023](docs/tasks/023-review-fixes-rules.md) | Fixes from a review: judging text | 1 | 360,036 |
| [024](docs/tasks/024-review-fixes-readiness.md) | Fixes from a review: checks before going public | 1 | 321,308 |
| [025](docs/tasks/025-review-fixes-commands.md) | Fixes from a review: commands and reports | 1 | 161,229 |
| **Total** | | **26** | **4,549,526** |

Orders with no attempts were done by the orchestrator. Its own tokens, and those of the reviews, are not in the table.

## Licence

[MIT](LICENSE)
