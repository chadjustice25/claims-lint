import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ID_NET, ID_NSZ, LICENSE, README, WORD, WORKFLOW, commit, git, ready, readText, useRepo, write } from "./helpers.js";

// The findings of the outside review (scope C) that `--ci` shows: P1, P2, P3,
// P11, P13 and P14, each with the case that must still pass beside it. A failing
// case is a clone of the shared repository with one change.
const { s, variant } = useRepo();
const PASS8 = "PASS public-readiness: 8 items";
// Built at run time, so no scanner finds a secret in this repository.
const SECRET = ["aB3dE5gH7j", "K9mN1pQ3rS", "5tU7vW9xY1", "zA3bC5"].join("");
const token = (): string => "ghp_" + SECRET;

/** A merge commit whose tree holds `leak.txt` while neither of its parents does; on a branch of its own. */
function addMerge(dir: string, withSecret: boolean): void {
  const head = git(dir, ["rev-parse", "HEAD"]).trim();
  const base = git(dir, ["rev-parse", "HEAD^{tree}"]).trim();
  let tree = base;
  if (withSecret) {
    write(dir, "leak.txt", `token = "${token()}"\n`);
    git(dir, ["add", "leak.txt"]);
    tree = git(dir, ["write-tree"]).trim();
    git(dir, ["reset", "-q"]);
    rmSync(join(dir, "leak.txt"));
  }
  const a = git(dir, ["commit-tree", base, "-p", head, "-m", "a"]).trim();
  const b = git(dir, ["commit-tree", base, "-p", head, "-m", "b"]).trim();
  const m = git(dir, ["commit-tree", tree, "-p", a, "-p", b, "-m", "merge"]).trim();
  git(dir, ["update-ref", "refs/heads/merged", m]);
}

describe("P3 secrets that only a merge, the working tree or the index holds", () => {
  it("T-RDY-05 (C-F5): fails on a secret that only a merge brings in, and passes the same merge without it", () => {
    const clean = variant(() => {});
    addMerge(clean, false);
    expect(ready(clean, "--ci").last).toBe(PASS8);
    const dir = variant(() => {});
    addMerge(dir, true);
    const r = ready(dir, "--ci");
    expect(r.code).toBe(1);
    expect(r.last).toMatch(/^FAIL public-readiness: P3 gitleaks found \d+ possible secrets; run: gitleaks git /);
    expect(r.stdout + r.stderr).not.toContain(SECRET);
  });

  it("T-RDY-06 (C-F6): fails on a secret that is staged, even when the working file is clean again", () => {
    const dir = variant(() => {});
    write(dir, "leak.txt", `token = "${token()}"\n`);
    git(dir, ["add", "leak.txt"]);
    write(dir, "leak.txt", "clean\n");
    const r = ready(dir, "--ci");
    expect([r.code, r.last]).toEqual([1, "FAIL public-readiness: P3 gitleaks found 1 possible secrets in the staged files"]);
    expect(r.stdout + r.stderr).not.toContain(SECRET);
  });

  it("T-RDY-06 (C-F6): fails on a secret that is in a tracked file on disk and not staged", () => {
    const dir = variant(() => {});
    write(dir, "src/main.ts", `export const x = 1;\nconst t = "${token()}";\n`);
    const r = ready(dir, "--ci");
    expect([r.code, r.last]).toEqual([1, "FAIL public-readiness: P3 gitleaks found 1 possible secrets in the tracked files as they are on disk"]);
  });

  it("T-RDY-06 (C-F6): does not scan a file that is untracked or ignored", () => {
    const dir = variant((d) => write(d, ".gitignore", "node_modules\ndist\nignored.txt\n"));
    write(dir, "ignored.txt", `token = "${token()}"\n`);
    write(dir, "untracked.txt", `token = "${token()}"\n`);
    expect(ready(dir, "--ci").last).toBe(PASS8);
  });

  it("T-RDY-08 (C-F8): is an ERROR for a tracked file that cannot be read, and not for one that is gone from the disk", () => {
    if (process.getuid?.() === 0) return; // root reads everything
    const gone = variant(() => {});
    rmSync(join(gone, "docs", "DESIGN.md"));
    expect(ready(gone, "--ci").last).toBe(PASS8);
    const dir = variant(() => {});
    chmodSync(join(dir, "docs", "DESIGN.md"), 0);
    const r = ready(dir, "--ci");
    chmodSync(join(dir, "docs", "DESIGN.md"), 0o644);
    expect([r.code, r.last]).toEqual([3, "ERROR public-readiness: P3: a tracked file cannot be read, so it was not searched"]);
    expect(r.stdout + r.stderr).not.toContain("DESIGN.md");
  });
});

describe("P1 reads what counts", () => {
  const examples = ["examples/jane-doe/rules.yaml", "examples/wrenfield-aq/rules.yaml"];

  it("T-RDY-14 (C-F14): a retired rule is not evidence of a limit; a candidate rule is", () => {
    const retired = variant((d) => {
      for (const f of examples) write(d, f, readText(d, f).replace(/status: approved/g, "status: retired"));
    });
    const r = ready(retired, "--ci");
    expect([r.code, r.last]).toEqual([1, "FAIL public-readiness: P1 no known_limits fixture in the example rules names L1"]);
    const candidate = variant((d) => {
      for (const f of examples) write(d, f, readText(d, f).replace(/status: approved/g, "status: candidate"));
    });
    expect(ready(candidate, "--ci").last).toBe(PASS8);
    // Only the rule that holds L4 and L8 is retired: those two limits lose their fixtures.
    const one = variant((d) => {
      for (const f of examples) {
        const text = readText(d, f);
        write(d, f, f.includes("jane") ? text.replace("status: approved", "status: retired") : text);
      }
    });
    expect(ready(one, "--ci").last).toBe("FAIL public-readiness: P1 no known_limits fixture in the example rules names L4");
  });

  it("T-RDY-15 (C-F15): a test ID in a comment, a string or a skipped test is not a test", () => {
    const ids = `${ID_NSZ}07 ${ID_NET}01`;
    const cases: Record<string, string> = {
      comment: `// it("${ID_NSZ}07: x", () => {});\n/* it("${ID_NET}01: y") */\n`,
      string: `const a = "${ID_NSZ}07";\nexpect(msg).toBe("no test names ${ID_NET}01");\n`,
      template: `const a = \`${ids}\`;\n`,
      skipped: `it.skip("${ID_NSZ}07: x", () => {});\ndescribe.skip("${ID_NET}01: y", () => {});\nit.todo("${ID_NSZ}07");\n`,
      "a call of another name": `foo.it("${ID_NSZ}07: x", () => {});\nmyit("${ID_NET}01: y", () => {});\n`,
      "a longer number": `it("${ID_NSZ}070: x", () => {});\nit("${ID_NET}010: y", () => {});\n`,
      "a regular expression with a quote": `const r = /"/; // "\nconst q = '${ids}';\n`,
    };
    for (const [what, text] of Object.entries(cases)) {
      const dir = variant((d) => write(d, "tests/unit.test.ts", text));
      const r = ready(dir, "--ci");
      expect([what, r.code, r.last]).toEqual([what, 1, "FAIL public-readiness: P1 no test file names T-NSZ-07 (the test for L6)"]);
    }
    const dir = variant((d) => write(d, "tests/unit.test.ts", `it("${ID_NSZ}07: x", () => {});\n// ${ID_NET}01 is only in a comment\n`));
    expect(ready(dir, "--ci").last).toBe("FAIL public-readiness: P1 no test file names T-NET-01 (the test for L7)");
  });

  it("T-RDY-15 (C-F15): a test ID in the title of a declared test counts, in any of its forms", () => {
    const text = [
      'import { describe, it, test } from "vitest";',
      `describe.only(\`${ID_NET}01 \${"x"} network\`, () => {});`,
      `test(`,
      `  "${ID_NSZ}04, 05, 06, 07: one line per file",`,
      `  () => {},`,
      `);`,
      "const noise = /'/; const more = '\"';",
    ].join("\n");
    const dir = variant((d) => write(d, "tests/unit.test.ts", text));
    expect(ready(dir, "--ci").last).toBe(PASS8);
  });

  it("T-RDY-16 (C-F16): fails when the section is hidden in a comment, a code block or a quote that hides it", () => {
    const body = README.slice(README.indexOf("## What this does not do"), README.indexOf("## How this was built"));
    const hidden: Record<string, string> = {
      comment: README.replace(body, `<!--\n${body}-->\n\n`),
      "code block": README.replace(body, "```\n" + body + "```\n\n"),
      "a heading of another level": README.replace("## What this does not do", "### What this does not do"),
      "indented code": README.replace(body, body.replace(/^/gm, "    ") + "\n"),
    };
    for (const [what, readme] of Object.entries(hidden)) {
      const dir = variant((d) => write(d, "README.md", readme));
      const r = ready(dir, "--ci");
      expect([what, r.code, r.last]).toEqual([what, 1, 'FAIL public-readiness: P1 README.md has 0 lines "## What this does not do", not 1']);
    }
    // The bullets alone, hidden in a code block under a heading that shows.
    const bullets = body.slice(body.indexOf("- **L1."), body.indexOf("- **L9.") + "- **L9.** nine\n".length);
    const dir = variant((d) => write(d, "README.md", README.replace(bullets, "```\n" + bullets + "```\n")));
    expect(ready(dir, "--ci").last).toBe("FAIL public-readiness: P1 README.md has 0 bullets for L1 in that section, not 1");
  });

  it("T-RDY-16 (C-F16): passes the section as a reader sees it: other heading levels around it, a comment elsewhere, bullets with a star", () => {
    const readme = README.replace("## What this does not do", "<!-- a note -->\n\n## What this does not do").replace("- **L3.** three", "* **L3.** three");
    const dir = variant((d) => write(d, "README.md", readme));
    expect(ready(dir, "--ci").last).toBe(PASS8);
  });
});

describe("P2 licence text", () => {
  it("T-RDY-17 (C-F17): fails for a licence of white space only, or without the warranty text", () => {
    for (const text of [" \n", "\n\n\t\n", LICENSE.slice(0, LICENSE.indexOf("THE SOFTWARE IS PROVIDED")), LICENSE.replace(/The above copyright[^]*?Software\.\n/, ""), "MIT\n"]) {
      const dir = variant((d) => write(d, "LICENSE", text));
      const r = ready(dir, "--ci");
      expect([JSON.stringify(text), r.code]).toEqual([JSON.stringify(text), 1]);
      expect(r.last).toMatch(/^FAIL public-readiness: P2 (LICENSE is empty|LICENSE does not hold the MIT licence text \(DESIGN.md 9.5\))$/);
    }
    const blank = variant((d) => write(d, "LICENSE", " \n"));
    expect(ready(blank, "--ci").last).toBe("FAIL public-readiness: P2 LICENSE does not hold the MIT licence text (DESIGN.md 9.5)");
  });

  it("T-RDY-17 (C-F17): passes the MIT text with another year, another holder, other line breaks and CRLF", () => {
    const other = LICENSE.replace("2026 Chad Justice", "1999-2030 Somebody Else, and others");
    const oneLine = LICENSE.replace(/\n(?!\n)/g, " ");
    const crlf = LICENSE.replace(/\n/g, "\r\n");
    for (const text of [other, oneLine, crlf, `\n\n${LICENSE}\n\n`]) {
      const dir = variant((d) => write(d, "LICENSE", text));
      expect(ready(dir, "--ci").last).toBe(PASS8);
    }
  });
});

describe("P13 reads each uses value", () => {
  const sha = "3d3c42e5aac5ba805825da76410c181273ba90b1";

  it("T-RDY-12 (C-F12): an old pin left in a comment does not pin the action", () => {
    const dir = variant((d) => write(d, ".github/workflows/ci.yml", WORKFLOW.replace(`@${sha} # v7.0.1`, `@main # old pin @${sha}`)));
    const r = ready(dir, "--ci");
    expect([r.code, r.last]).toEqual([1, "FAIL public-readiness: P13 .github/workflows/ci.yml line 8 has a uses: that is not pinned to a full commit SHA"]);
  });

  it("T-RDY-12 (C-F12): a SHA in another key, in a name or in a run line does not pin it either", () => {
    for (const change of [
      (w: string) => w.replace(`@${sha} # v7.0.1`, `@v4\n        name: "pinned @${sha}"`),
      (w: string) => w.replace(`@${sha} # v7.0.1`, `@v4\n        with:\n          ref: ${sha}@${sha}`),
      (w: string) => w.replace(`@${sha} # v7.0.1`, `@${sha.slice(1)}`),
      (w: string) => w.replace(`@${sha} # v7.0.1`, `@${sha}0`),
      (w: string) => w.replace(`@${sha} # v7.0.1`, `@main@${sha}`),
      (w: string) => w.replace(`@${sha} # v7.0.1`, `@${sha.toUpperCase().replace(/[A-F]/g, "g")}`),
      (w: string) => w.replace("- uses: actions/checkout@" + sha + " # v7.0.1", `- uses: "actions/checkout@v4" # @${sha}`),
      (w: string) => w.replace("- uses: actions/checkout@" + sha + " # v7.0.1", `- uses: >-\n          actions/checkout@v4`),
    ]) {
      const dir = variant((d) => write(d, ".github/workflows/ci.yml", change(WORKFLOW)));
      const r = ready(dir, "--ci");
      expect(r.code).toBe(1);
      expect(r.last).toMatch(/^FAIL public-readiness: P13 \.github\/workflows\/ci\.yml line \d+ has a uses: that is not pinned to a full commit SHA$/);
    }
  });

  it("T-RDY-12 (C-F12): the pinned forms pass: a quoted value, a comment after it, a path inside the action, a reusable workflow, a local action", () => {
    for (const change of [
      (w: string) => w.replace(`actions/checkout@${sha}`, `"actions/checkout@${sha}"`),
      (w: string) => w.replace(`actions/checkout@${sha}`, `'actions/checkout@${sha}'`),
      (w: string) => w.replace(`actions/checkout@${sha}`, `owner/repo/sub/path@${sha}`),
      (w: string) => w.replace("jobs:\n  check:", `jobs:\n  reuse:\n    uses: owner/repo/.github/workflows/x.yml@${sha}\n  check:`),
      (w: string) => w + "      - uses: ./.github/actions/local\n",
    ]) {
      const dir = variant((d) => write(d, ".github/workflows/ci.yml", change(WORKFLOW)));
      expect(ready(dir, "--ci").last).toBe(PASS8);
    }
    // A job that is a reusable workflow, unpinned.
    const dir = variant((d) => write(d, ".github/workflows/ci.yml", WORKFLOW.replace("jobs:\n  check:", "jobs:\n  reuse:\n    uses: owner/repo/.github/workflows/x.yml@main\n  check:")));
    expect(ready(dir, "--ci").last).toMatch(/^FAIL public-readiness: P13 .* line \d+ has a uses: that is not pinned/);
  });

  it("T-RDY-12 (C-F12): a workflow that does not parse is an ERROR", () => {
    const dir = variant((d) => write(d, ".github/workflows/ci.yml", "jobs: [unclosed\n"));
    expect(ready(dir, "--ci").last).toBe("ERROR public-readiness: P13: .github/workflows/ci.yml does not parse as YAML");
  });
});

describe("a file name is printed only when no private list matches it", () => {
  const priv = (dir: string, list: string) => {
    mkdirSync(dir, { recursive: true });
    const path = join(dir, "denylist");
    writeFileSync(path, list);
    return path;
  };

  it("T-RDY-02 (C-F2): P14 names a tracked file with `private` in its name, unless the denylist or the patterns match it", () => {
    const dir = variant((d) => write(d, "private-notes.txt", "x\n"));
    const plain = ready(dir, "--ci");
    expect(plain.last).toBe('FAIL public-readiness: P14 1 tracked files have "private" in their name');
    expect(plain.stdout).toContain("tracked: private-notes.txt");
    const deny = ready(dir, "--ci", { DENYLIST: priv(join(s.work, "pa"), "notes\n") });
    expect(deny.last).toBe('FAIL public-readiness: P14 1 tracked files have "private" in their name');
    expect(deny.stdout).not.toContain("notes");
    expect(deny.stdout).not.toContain("tracked: ");
    const pats = ready(dir, "--ci", { PRIVATE_PATTERNS: priv(join(s.work, "pb"), "^private-n.*\\.txt$\n") });
    expect(pats.stdout).not.toContain("private-n");
    // A list that is set and cannot be used: no name is printed.
    const broken = ready(dir, "--ci", { DENYLIST: join(s.work, "no-such-list") });
    expect(broken.last).toBe('FAIL public-readiness: P14 1 tracked files have "private" in their name');
    expect(broken.stdout).not.toContain("private-n");
    const bom = ready(dir, "--ci", { DENYLIST: priv(join(s.work, "pc"), "\uFEFFzzz\n") });
    expect(bom.stdout).not.toContain("private-n");
  });

  it("T-RDY-03 (C-F3): a name with a tab, a quote, a line break or an accent is tested as raw bytes, and then written with `?` for a control character", () => {
    for (const name of [`private\t${WORD}.txt`, `private"${WORD}".txt`, `private\n${WORD}.txt`, `private-é-${WORD}.txt`, `${WORD}\tprivate.txt`]) {
      const dir = variant((d) => write(d, name, "x\n"));
      const r = ready(dir, "--ci", { DENYLIST: priv(join(s.work, "pd"), `${WORD}\n`) });
      expect([JSON.stringify(name), r.code]).toEqual([JSON.stringify(name), 1]);
      expect(r.stdout + r.stderr).not.toContain(WORD);
    }
    // Neighbour: a name that no list matches is printed, with a control character shown as `?`.
    const dir = variant((d) => write(d, "private\tnotes.txt", "x\n"));
    const r = ready(dir, "--ci", { DENYLIST: priv(join(s.work, "pe"), `${WORD}\n`) });
    expect(r.stdout).toContain("tracked: private?notes.txt");
  });

  it("T-RDY-02 (C-F2): P13 and P11 do not name a file that a list matches", () => {
    const workflow = variant((d) => write(d, `.github/workflows/${WORD}.yml`, WORKFLOW.replace(/@[0-9a-f]{40}/g, "@main")));
    const r = ready(workflow, "--ci", { DENYLIST: priv(join(s.work, "pf"), `${WORD}\n`) });
    expect(r.last).toMatch(/^FAIL public-readiness: P13 /);
    expect(r.stdout + r.stderr).not.toContain(WORD);
    const shown = ready(workflow, "--ci");
    expect(shown.last).toContain(`${WORD}.yml`);

    const net = variant((d) => write(d, `src/${WORD}.ts`, 'export const f = () => fetch("u");\n'));
    const n = ready(net, "--ci", { DENYLIST: priv(join(s.work, "pg"), `${WORD}\n`) });
    expect(n.last).toMatch(/^FAIL public-readiness: P11 /);
    expect(n.stdout + n.stderr).not.toContain(WORD);
    expect(ready(net, "--ci").last).toContain(`src/${WORD}.ts`);
  });

  it("T-RDY-02 (C-F2): the output of gitleaks and git is never passed on", () => {
    const dir = variant(() => {});
    write(dir, "leak.txt", `token = "${token()}"\n`);
    git(dir, ["add", "leak.txt"]);
    const r = ready(dir, "--ci");
    expect(r.stdout + r.stderr).not.toContain("leak.txt");
    expect(r.stdout + r.stderr).not.toContain(SECRET);
    commit(dir, "leak");
    const c = ready(dir, "--ci");
    expect(c.stdout + c.stderr).not.toContain("leak.txt");
  });
});
