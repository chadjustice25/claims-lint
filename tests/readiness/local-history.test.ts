import { rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WORD, commit, git, makePrivate, ready, useRepo, write } from "./helpers.js";

// P4 in the places that `git log -p` and `git grep` leave out unless they are
// told not to: the resolution of a merge, binary files, names with an accent,
// and a file that is staged and not yet committed.
const { s, variant } = useRepo();

let pn = 0;
function run(dir: string, priv: Parameters<typeof makePrivate>[1] = {}) {
  const r = ready(dir, "--local", { ...makePrivate(join(s.work, `p${++pn}`), priv) });
  for (const w of [WORD, "zoë", "Zoë", "\\303"]) expect(r.stdout + r.stderr).not.toContain(w);
  return r;
}
const counts = (tree: number, files: number, names: number, history: number): string =>
  `FAIL public-readiness: P4 ${tree + names + history} matching lines: ${tree} in ${files} tracked files, ${names} in file names, ${history} in history, 0 in ref names or tag messages`;

describe("P4 where git leaves things out by default", () => {
  it("finds a word that is only in the resolution of a merge", () => {
    const dir = variant((d) => write(d, "a.txt", "one\n"));
    git(dir, ["checkout", "-q", "-b", "other"]);
    write(dir, "b.txt", "two\n");
    commit(dir, "b");
    git(dir, ["checkout", "-q", "main"]);
    write(dir, "c.txt", "three\n");
    commit(dir, "c");
    git(dir, ["merge", "-q", "--no-commit", "--no-ff", "other"]);
    write(dir, "a.txt", `${WORD}\n`);
    commit(dir, "merge");
    write(dir, "a.txt", "one\n");
    commit(dir, "clean again");
    // Against each of the two parents, and once more where it is taken out.
    expect(run(dir).last).toBe(counts(0, 0, 0, 3));
  });

  it("finds a word in a binary file, tracked or only in history", () => {
    const dir = variant((d) => write(d, "data.bin", `\u0000\u0001\n${WORD}\n\u0000`));
    expect(run(dir).last).toBe(counts(1, 1, 0, 1));
    rmSync(join(dir, "data.bin"));
    commit(dir, "remove");
    expect(run(dir).last).toBe(counts(0, 0, 0, 2));
  });

  it("finds a word in the name of a file that is staged and not yet committed", () => {
    const dir = variant(() => {});
    write(dir, `${WORD}.txt`, "clean\n");
    git(dir, ["add", "-A"]);
    expect(run(dir).last).toBe(counts(0, 0, 1, 0));
  });

  it("finds a word with an accent in the name of a file that is only in history", () => {
    const dir = variant((d) => write(d, "zoë/notes.txt", "clean\n"), "add");
    rmSync(join(dir, "zoë"), { recursive: true });
    commit(dir, "remove");
    for (const priv of [{ DENYLIST: "Zoë\n" }, { DENYLIST: "quux berry\n", PRIVATE_PATTERNS: "zo.\\/notes\n" }]) {
      const r = run(dir, priv);
      expect(r.code).toBe(1);
      expect(r.last).toMatch(/^FAIL public-readiness: P[46] \d+ matching lines: 0 in 0 tracked files, 1 in file names, [1-9]\d* in history, 0 in ref names/);
      expect(r.stdout).toMatch(/commit [0-9a-f]{12}: \d+ matching lines/);
    }
  });

  it("does not name a tracked file whose name holds a word with an accent, in letters or in escape codes", () => {
    const dir = variant((d) => write(d, "zoë-notes.txt", "about Zoë\n"));
    const r = run(dir, { DENYLIST: "zoë\n" });
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("1 tracked files have a matching name and are not named here");
    expect(r.stdout + r.stderr).not.toContain("notes.txt");
  });
});
