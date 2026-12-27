import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WORD, argvSpy, commit, git, makePrivate, ready, tempDir, useRepo, write } from "./helpers.js";

// P4 (a denylist, whole words, any case) and P6 (grep -E patterns): a term that
// is only in an old commit, only in a commit message, only on another branch
// and only in an untracked file (which is not reported). The term, and the line
// that held it, are in none of the output.
const { s, variant } = useRepo();

let pn = 0;
function run(dir: string, priv: Parameters<typeof makePrivate>[1] = {}, env: Record<string, string> = {}) {
  const p = makePrivate(join(s.work, `p${++pn}`), priv);
  return ready(dir, "--local", { ...p, ...env });
}
function quiet(r: { stdout: string; stderr: string }, ...words: string[]) {
  for (const w of words) {
    expect(r.stdout).not.toContain(w);
    expect(r.stderr).not.toContain(w);
  }
}

describe("P4 denylist", () => {
  it("passes when the word is nowhere", () => {
    expect(run(s.base).last).toBe("PASS public-readiness: 13 items");
  });

  it("fails for a word in a tracked file, naming the file and counting the lines", () => {
    const dir = variant((d) => write(d, "notes.txt", `a line that holds ${WORD} and secretline\n`));
    const r = run(dir);
    expect(r.code).toBe(1);
    expect(r.last).toBe("FAIL public-readiness: P4 2 matching lines: 1 in 1 tracked files, 0 in file names, 1 in history, 0 in ref names or tag messages");
    expect(r.stdout).toContain("tracked file: notes.txt (1 lines)");
    quiet(r, WORD, "secretline");
  });

  it("fails for a word that is only in an old commit (added, then removed)", () => {
    const dir = variant((d) => write(d, "notes.txt", `${WORD}\n`), "add");
    rmSync(join(dir, "notes.txt"));
    commit(dir, "remove");
    const r = run(dir);
    expect(r.last).toBe("FAIL public-readiness: P4 2 matching lines: 0 in 0 tracked files, 0 in file names, 2 in history, 0 in ref names or tag messages");
    expect(r.stdout).toMatch(/commit [0-9a-f]{12}: 1 matching lines/);
    quiet(r, WORD);
  });

  it("fails for a word that is only in a commit message", () => {
    const dir = variant(() => {}, `work on ${WORD} things`);
    const r = run(dir);
    expect(r.last).toBe("FAIL public-readiness: P4 2 matching lines: 0 in 0 tracked files, 0 in file names, 1 in history, 1 in ref names or tag messages");
    quiet(r, WORD);
  });

  it("fails for a word that is only on another branch", () => {
    const dir = variant(() => {});
    git(dir, ["checkout", "-q", "-b", "other"]);
    write(dir, "x.txt", `${WORD}\n`);
    commit(dir, "x");
    git(dir, ["checkout", "-q", "main"]);
    const r = run(dir);
    expect(r.code).toBe(1);
    expect(r.last).toMatch(/^FAIL public-readiness: P4 \d+ matching lines: 0 in 0 tracked files, 0 in file names, \d+ in history/);
    quiet(r, WORD);
  });

  it("does not report a word that is only in an untracked file", () => {
    const dir = variant(() => {});
    write(dir, "untracked.txt", `${WORD}\n`);
    const r = run(dir);
    expect(r.code).toBe(0);
    expect(r.last).toBe("PASS public-readiness: 13 items");
    quiet(r, WORD);
  });

  it("fails for a word in a file name, and counts it without naming the file", () => {
    const dir = variant((d) => write(d, `${WORD}-notes.txt`, "clean\n"));
    const r = run(dir);
    expect(r.code).toBe(1);
    expect(r.last).toMatch(/^FAIL public-readiness: P4 \d+ matching lines: 0 in 0 tracked files, 1 in file names, /);
    quiet(r, WORD);
  });

  it("counts a tracked file whose name and content both match, and does not name it", () => {
    const dir = variant((d) => write(d, `${WORD}-notes.txt`, `${WORD}\n`));
    const r = run(dir);
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("1 tracked files have a matching name and are not named here");
    expect(r.stdout).not.toContain("tracked file:");
    quiet(r, WORD);
  });

  it("names a tracked file whose name only contains the word inside a longer word", () => {
    const dir = variant((d) => write(d, `un${WORD}ed-notes.txt`, `${WORD}\n`));
    const r = run(dir);
    expect(r.code).toBe(1);
    expect(r.stdout).toContain(`tracked file: un${WORD}ed-notes.txt (1 lines)`);
  });

  it("fails for a word in a branch name and in a tag message, and names neither", () => {
    const branch = variant(() => {});
    git(branch, ["branch", `${WORD}-work`]);
    const r = run(branch);
    expect(r.last).toBe("FAIL public-readiness: P4 1 matching lines: 0 in 0 tracked files, 0 in file names, 0 in history, 1 in ref names or tag messages");
    quiet(r, WORD);
    const tag = variant(() => {});
    git(tag, ["tag", "-a", "v1", "-m", `release for ${WORD}`]);
    const t = run(tag);
    expect(t.last).toMatch(/^FAIL public-readiness: P4 \d+ matching lines: .* in ref names or tag messages$/);
    quiet(t, WORD);
  });

  it("matches whole words without regard to case, and a phrase with a space", () => {
    const longer = variant((d) => write(d, "a.txt", `${WORD}y and un${WORD}\n`));
    expect(run(longer).last).toBe("PASS public-readiness: 13 items");
    const upper = variant((d) => write(d, "a.txt", `${WORD.toUpperCase()}\n`));
    expect(run(upper).last).toMatch(/^FAIL public-readiness: P4 /);
    const phrase = variant((d) => write(d, "a.txt", "we like Quux  Berry\n"));
    expect(run(phrase).last).toBe("PASS public-readiness: 13 items");
    const phrase1 = variant((d) => write(d, "a.txt", "we like Quux Berry\n"));
    expect(run(phrase1).last).toMatch(/^FAIL public-readiness: P4 /);
  });

  it("matches a non-ASCII word without regard to case", () => {
    const dir = variant((d) => write(d, "a.txt", "ZOË was here\n"));
    const r = run(dir, { DENYLIST: "zoë\n" });
    expect(r.last).toMatch(/^FAIL public-readiness: P4 /);
    quiet(r, "ZO", "zo");
  });

  it("never puts a pattern on a command line, and prints no line that matched", () => {
    const log = join(s.work, "argv.log");
    const dir = variant((d) => write(d, "a.txt", `${WORD}\nqx12path\n`));
    const p = makePrivate(join(s.work, `p${++pn}`));
    const spy = argvSpy(join(s.work, "spy"), log);
    const r = ready(dir, "--local", { ...p, PATH: spy });
    expect(r.code).toBe(1);
    const argv = readFileSync(log, "utf8");
    expect(argv).toContain("-f");
    expect(argv).not.toContain(WORD);
    expect(argv).not.toContain("qx[0-9]");
    expect(argv).not.toContain("quux");
    quiet(r, WORD, "qx12path");
  });
});

describe("P6 private patterns", () => {
  it("fails for a match in a tracked file, in an old commit, in a message and on another branch", () => {
    const tracked = variant((d) => write(d, "notes.txt", "see qx123path here\n"));
    const r = run(tracked);
    expect(r.last).toBe("FAIL public-readiness: P6 2 matching lines: 1 in 1 tracked files, 0 in file names, 1 in history, 0 in ref names or tag messages");
    quiet(r, "qx123path", "see ");
    const old = variant((d) => write(d, "notes.txt", "qx9path\n"), "add");
    rmSync(join(old, "notes.txt"));
    commit(old, "remove");
    expect(run(old).last).toBe("FAIL public-readiness: P6 2 matching lines: 0 in 0 tracked files, 0 in file names, 2 in history, 0 in ref names or tag messages");
    const msg = variant(() => {}, "touches qx77path");
    const m = run(msg);
    expect(m.last).toBe("FAIL public-readiness: P6 2 matching lines: 0 in 0 tracked files, 0 in file names, 1 in history, 1 in ref names or tag messages");
    quiet(m, "qx77path");
    const branch = variant(() => {});
    git(branch, ["checkout", "-q", "-b", "other"]);
    write(branch, "x.txt", "qx5path\n");
    commit(branch, "x");
    git(branch, ["checkout", "-q", "main"]);
    expect(run(branch).last).toMatch(/^FAIL public-readiness: P6 /);
  });

  it("does not report a match that is only in an untracked file, and is case-sensitive", () => {
    const dir = variant(() => {});
    write(dir, "untracked.txt", "qx1path\n");
    expect(run(dir).last).toBe("PASS public-readiness: 13 items");
    const upper = variant((d) => write(d, "a.txt", "QX1PATH\n"));
    expect(run(upper).last).toBe("PASS public-readiness: 13 items");
  });

  it("fails for a match in a file name, without naming the file", () => {
    const dir = variant((d) => write(d, "dir/qx42path.txt", "clean\n"));
    const r = run(dir);
    expect(r.last).toMatch(/^FAIL public-readiness: P6 \d+ matching lines: 0 in 0 tracked files, 1 in file names, /);
    quiet(r, "qx42path");
  });

  it("an item that fails first (P4) is reported before P6 runs", () => {
    const dir = variant((d) => write(d, "a.txt", `${WORD} qx1path\n`));
    const r = run(dir);
    expect(r.last).toMatch(/^FAIL public-readiness: P4 /);
    expect(r.stdout).not.toContain("P6");
  });
});
