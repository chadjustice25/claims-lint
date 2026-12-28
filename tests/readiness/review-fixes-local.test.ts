import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LOG, WORD, commit, git, makePrivate, ready, useRepo, write } from "./helpers.js";

// The findings of the outside review (scope C) that only `--local` shows: what
// P4, P5, P6 and P12 print, and what they search. The private words here are
// invented: WORD for the denylist and `qx<digits>path` for the patterns.
const { s, variant } = useRepo();
const PATH_WORD = "qx7path";

let pn = 0;
function run(dir: string, priv: Parameters<typeof makePrivate>[1] = {}, env: Record<string, string> = {}) {
  const p = makePrivate(join(s.work, `rp${++pn}`), priv);
  return ready(dir, "--local", { ...p, ...env });
}
function quiet(r: { stdout: string; stderr: string }, ...words: string[]) {
  for (const w of words) {
    expect(r.stdout).not.toContain(w);
    expect(r.stderr).not.toContain(w);
  }
}
const PASS13 = "PASS public-readiness: 13 items";

describe("what P4 and P6 print", () => {
  it("T-RDY-02 (C-F2): P4 does not name a file whose name the patterns of P6 match", () => {
    const dir = variant((d) => write(d, `${PATH_WORD}.txt`, `${WORD}\n`));
    const r = run(dir);
    expect(r.code).toBe(1);
    expect(r.last).toMatch(/^FAIL public-readiness: P4 /);
    expect(r.stdout).toContain("1 tracked files have a matching name and are not named here");
    quiet(r, PATH_WORD, WORD);
    // The neighbour: a name that neither list matches is printed.
    const plain = variant((d) => write(d, "notes.txt", `${WORD}\n`));
    expect(run(plain).stdout).toContain("tracked file: notes.txt (1 lines)");
  });

  it("T-RDY-03 (C-F3): a name with a tab, a quote, a line break or an accent is tested as it is, not as git writes it", () => {
    for (const name of [`\t${PATH_WORD}.txt`, `a"${PATH_WORD}".txt`, `a\n${PATH_WORD}.txt`, `é-${PATH_WORD}.txt`, `${PATH_WORD}\t.txt`]) {
      const dir = variant((d) => write(d, name, `${WORD}\n`));
      const r = run(dir);
      expect([JSON.stringify(name), r.code]).toEqual([JSON.stringify(name), 1]);
      quiet(r, PATH_WORD, WORD);
      expect(r.stdout).not.toContain("tracked file:");
    }
    // A name that holds a tab but no private word is printed, with `?` for the tab.
    const dir = variant((d) => write(d, "a\tb.txt", `${WORD}\n`));
    expect(run(dir).stdout).toContain("tracked file: a?b.txt (1 lines)");
  });

  it("T-RDY-03 (C-F3): the same holds for P6 and for a file that holds a pattern and a word of the denylist in its name", () => {
    const dir = variant((d) => {
      write(d, `\t${WORD}-notes.txt`, "clean\n");
      write(d, "other.txt", `${PATH_WORD}\n`);
    });
    const r = run(dir);
    expect(r.code).toBe(1);
    quiet(r, WORD, PATH_WORD);
    // A pattern written for one line of a name: the name as printed, on one line, would not match it.
    const line = variant((d) => write(d, `a\n${PATH_WORD}.txt`, `${WORD}\n`));
    const byLine = run(line, { PRIVATE_PATTERNS: `^${PATH_WORD}[.]txt$\n` });
    expect(byLine.last).toMatch(/^FAIL public-readiness: P4 /);
    quiet(byLine, PATH_WORD);
    // P4 passes when the denylist word is nowhere; then P6 names only what no list matches.
    const only6 = variant((d) => write(d, `\t${PATH_WORD}.txt`, `${PATH_WORD}\n`));
    const p6 = run(only6);
    expect(p6.last).toMatch(/^FAIL public-readiness: P6 /);
    quiet(p6, PATH_WORD);
  });

  it("T-RDY-04 (C-F4): an error about the harness log names neither its path nor its folder", () => {
    const folder = join(s.work, `logs-${PATH_WORD}`);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, `${PATH_WORD}.jsonl`), `{\n`);
    const r = run(s.base, { HARNESS_LOG: "" }, { HARNESS_LOG: folder });
    expect([r.code, r.last]).toEqual([3, "ERROR public-readiness: P12: log 1, line 1 is not JSON"]);
    quiet(r, PATH_WORD, "logs-");
    const file = join(s.work, `${PATH_WORD}-log`);
    writeFileSync(file, "{\n");
    const f = run(s.base, {}, { HARNESS_LOG: file });
    expect(f.last).toBe("ERROR public-readiness: P12: log 1, line 1 is not JSON");
    quiet(f, PATH_WORD);
  });

  it("T-RDY-07 (C-F7): P4 and P6 search the staged contents when the working file differs", () => {
    for (const [word, label] of [[WORD, "P4"], [PATH_WORD, "P6"]] as const) {
      const dir = variant((d) => write(d, "notes.txt", "clean\n"));
      write(dir, "notes.txt", `${word}\n`);
      git(dir, ["add", "notes.txt"]);
      write(dir, "notes.txt", "clean\n");
      const r = run(dir);
      expect([label, r.code]).toEqual([label, 1]);
      expect(r.last).toBe(`FAIL public-readiness: ${label} 1 matching lines: 0 in 0 tracked files, 0 in file names, 0 in history, 0 in ref names or tag messages, 1 in 1 staged files that differ from the working copy`);
      expect(r.stdout).toContain("staged file: notes.txt (1 lines)");
      quiet(r, word);
    }
  });

  it("T-RDY-07 (C-F7): a staged file that is the same on disk is counted once, and one whose name matches is not named", () => {
    const dir = variant(() => {});
    write(dir, `${PATH_WORD}.txt`, `${WORD}\n`);
    git(dir, ["add", "-A"]);
    const r = run(dir);
    expect(r.last).toMatch(/^FAIL public-readiness: P4 1 matching lines: 1 in 1 tracked files, 0 in file names, 0 in history, 0 in ref names or tag messages$/);
    // Staged, then changed on disk to something else that is also private.
    write(dir, `${PATH_WORD}.txt`, "clean\n");
    const d = run(dir);
    expect(d.last).toMatch(/1 in 1 staged files that differ from the working copy$/);
    expect(d.stdout).not.toContain("staged file:");
    expect(d.stdout).toContain("1 tracked files have a matching name and are not named here");
    quiet(d, PATH_WORD, WORD);
  });

  it("T-RDY-08 (C-F8): a tracked file that cannot be read is an ERROR, and a file that is gone from the disk is not", () => {
    if (process.getuid?.() === 0) return; // root reads everything
    const dir = variant(() => {});
    chmodSync(join(dir, "docs", "DESIGN.md"), 0);
    const r = run(dir);
    chmodSync(join(dir, "docs", "DESIGN.md"), 0o644);
    expect(r.code).toBe(3);
    expect(r.last).toMatch(/^ERROR public-readiness: P[34]: a tracked file cannot be read, so it was not searched$/);
    quiet(r, "DESIGN");
    const gone = variant((d) => write(d, "notes.txt", "clean\n"));
    rmSync(join(gone, "notes.txt"));
    expect(run(gone).last).toBe(PASS13);
  });

  it("T-RDY-09 (C-F9): P6 finds a file name that history holds, with a pattern written for that name alone", () => {
    const patterns = `^${PATH_WORD}[.]txt$\n`;
    const dir = variant((d) => write(d, `${PATH_WORD}.txt`, "x\n"), "add");
    git(dir, ["rm", "-q", `${PATH_WORD}.txt`]);
    commit(dir, "remove");
    const r = run(dir, { PRIVATE_PATTERNS: patterns });
    expect([r.code, r.last]).toEqual([1, "FAIL public-readiness: P6 1 matching lines: 0 in 0 tracked files, 1 in file names, 0 in history, 0 in ref names or tag messages"]);
    quiet(r, PATH_WORD);
    // The neighbour: a history that never held the name passes.
    expect(run(s.base, { PRIVATE_PATTERNS: patterns }).last).toBe(PASS13);
  });

  it("T-RDY-09 (C-F9): both names of a rename and a name only on another branch are searched", () => {
    const patterns = `^${PATH_WORD}[.]txt$\n`;
    const renamed = variant((d) => write(d, `${PATH_WORD}.txt`, "some text that stays the same over a rename\n"), "add");
    git(renamed, ["mv", `${PATH_WORD}.txt`, "moved.txt"]);
    commit(renamed, "rename");
    expect(run(renamed, { PRIVATE_PATTERNS: patterns }).last).toMatch(/^FAIL public-readiness: P6 1 matching lines: 0 in 0 tracked files, 1 in file names/);
    const into = variant((d) => write(d, "old.txt", "some text that stays the same over a rename\n"), "add");
    git(into, ["mv", "old.txt", `${PATH_WORD}.txt`]);
    commit(into, "rename to");
    git(into, ["rm", "-q", `${PATH_WORD}.txt`]);
    commit(into, "remove");
    expect(run(into, { PRIVATE_PATTERNS: patterns }).last).toMatch(/^FAIL public-readiness: P6 1 matching lines: 0 in 0 tracked files, 1 in file names/);
    const branch = variant(() => {});
    git(branch, ["checkout", "-q", "-b", "other"]);
    write(branch, `${PATH_WORD}.txt`, "x\n");
    commit(branch, "on a branch");
    git(branch, ["checkout", "-q", "main"]);
    expect(run(branch, { PRIVATE_PATTERNS: patterns }).last).toMatch(/^FAIL public-readiness: P6 1 matching lines/);
    // A name that only a merge brings in: neither of its parents has it.
    const merged = variant(() => {});
    const [head, tree] = [git(merged, ["rev-parse", "HEAD"]).trim(), git(merged, ["rev-parse", "HEAD^{tree}"]).trim()];
    write(merged, `${PATH_WORD}.txt`, "x\n");
    git(merged, ["add", "-A"]);
    const withName = git(merged, ["write-tree"]).trim();
    git(merged, ["reset", "-q", "--hard"]);
    const [a, b] = ["a", "b"].map((m) => git(merged, ["commit-tree", tree, "-p", head, "-m", m]).trim()) as [string, string];
    git(merged, ["update-ref", "refs/heads/merged", git(merged, ["commit-tree", withName, "-p", a, "-p", b, "-m", "merge"]).trim()]);
    expect(run(merged, { PRIVATE_PATTERNS: patterns }).last).toMatch(/^FAIL public-readiness: P6 \d+ matching lines: 0 in 0 tracked files, [12] in file names/);
  });

  it("T-RDY-09 (C-F9): a name with a line break is searched as its parts, and the denylist finds a word in a historical name", () => {
    const dir = variant((d) => write(d, `a\n${WORD}\nb.txt`, "x\n"), "add");
    git(dir, ["rm", "-q", "--", `a\n${WORD}\nb.txt`]);
    commit(dir, "remove");
    const r = run(dir);
    expect(r.last).toMatch(/^FAIL public-readiness: P4 \d+ matching lines: 0 in 0 tracked files, [1-9]\d* in file names/);
    quiet(r, WORD);
  });
});

describe("a byte order mark in a private list", () => {
  const bom = "\uFEFF";
  it("T-RDY-10 (C-F10): is refused for the denylist and for the patterns, at the start or inside", () => {
    for (const [name, text] of [
      ["DENYLIST", `${bom}${WORD}\n`],
      ["DENYLIST", `quux\n${bom}${WORD}\n`],
      ["PRIVATE_PATTERNS", `${bom}${PATH_WORD}\n`],
      ["PRIVATE_PATTERNS", `${PATH_WORD}\n${bom}other\n`],
    ] as const) {
      const dir = variant((d) => write(d, "notes.txt", `${WORD}\n`));
      const r = run(dir, { [name]: text });
      expect([name, r.code, r.last]).toEqual([name, 3, `ERROR public-readiness: ${name} holds a byte order mark; save it as UTF-8 without one`]);
      expect(r.stdout).not.toContain("ok P");
      quiet(r, WORD, PATH_WORD);
    }
  });

  it("T-RDY-10 (C-F10): the same list without the mark finds the word", () => {
    const dir = variant((d) => write(d, "notes.txt", `${WORD}\n`));
    const r = run(dir, { DENYLIST: `${WORD}\n` });
    expect(r.last).toMatch(/^FAIL public-readiness: P4 /);
  });
});
