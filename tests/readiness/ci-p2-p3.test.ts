import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BASE_PATH,
  ID_NET,
  ID_NSZ,
  NO_GITLEAKS_PATH,
  README,
  WORKFLOW,
  cloneRepo,
  commit,
  git,
  ready,
  readText,
  useRepo,
  write,
} from "./helpers.js";

// Items of `--ci`: each has a case that passes (the shared repository) and a
// case that fails, with the exact last line and exit code. A failing case is a
// clone of the shared repository with one change, so the others stay clean.
const { s, variant } = useRepo();
const PASS8 = "PASS public-readiness: 8 items";

describe("P2 licence", () => {
  it("fails with no LICENSE, an empty one, and the placeholder", () => {
    const none = variant((d) => rmSync(join(d, "LICENSE")));
    expect(ready(none, "--ci").last).toBe("FAIL public-readiness: P2 there is no readable LICENSE file");
    const empty = variant((d) => write(d, "LICENSE", ""));
    expect(ready(empty, "--ci").last).toBe("FAIL public-readiness: P2 LICENSE is empty");
    const placeholder = variant((d) => write(d, "LICENSE", "PLACEHOLDER: choose a licence\n"));
    const r = ready(placeholder, "--ci");
    expect([r.code, r.last]).toEqual([1, "FAIL public-readiness: P2 LICENSE is still the placeholder"]);
  });
});

describe("P3 secrets", () => {
  it("fails on a secret that is only in an old commit, built at run time", () => {
    const dir = variant((d) => {
      const token = "ghp_" + "aB3dE5gH7jK9mN1pQ3rS5tU7vW9xY1zA3bC5";
      write(d, "leak.txt", `token = "${token}"\n`);
    }, "add");
    // Remove it again: the history still holds it.
    rmSync(join(dir, "leak.txt"));
    commit(dir, "remove");
    const r = ready(dir, "--ci");
    expect(r.code).toBe(1);
    expect(r.last).toBe("FAIL public-readiness: P3 gitleaks found 1 possible secrets; run: gitleaks git --no-banner --redact --log-opts=\"--all -m\" .");
    expect(r.stdout + r.stderr).not.toContain("aB3dE5gH7jK9mN1pQ3rS5tU7vW9xY1zA3bC5");
  });

  it("fails on a secret that is only on another branch", () => {
    const dir = variant(() => {});
    git(dir, ["checkout", "-q", "-b", "other"]);
    write(dir, "leak.txt", `token = "ghp_${"aB3dE5gH7jK9mN1pQ3rS5tU7vW9xY1zA3bC5"}"\n`);
    commit(dir, "leak");
    git(dir, ["checkout", "-q", "main"]);
    expect(ready(dir, "--ci").last).toMatch(/^FAIL public-readiness: P3 gitleaks found \d+ possible secrets/);
  });

  it("is an ERROR with no gitleaks on PATH", () => {
    const r = ready(s.base, "--ci", { PATH: NO_GITLEAKS_PATH });
    expect(r.code).toBe(3);
    expect(r.last).toBe("ERROR public-readiness: P3: gitleaks is not installed, so the secret scan could not run");
    expect(r.stdout).toContain("ok P2");
  });

  it("is an ERROR in a shallow clone", () => {
    const dir = variant(() => {});
    write(dir, "more.txt", "more");
    commit(dir, "second");
    const shallow = join(s.work, "shallow");
    git(s.work, ["clone", "-q", "--depth", "1", `file://${dir}`, shallow]);
    // The clone has no scripts' dist or modules: link them as the s.base has.
    cloneRepo(dir, join(s.work, "unused"));
    for (const f of ["node_modules", "dist"]) symlinkSync(join(s.base, f), join(shallow, f));
    expect(git(shallow, ["rev-parse", "--is-shallow-repository"]).trim()).toBe("true");
    const r = ready(shallow, "--ci");
    expect(r.code).toBe(3);
    expect(r.last).toBe("ERROR public-readiness: P3: this is a shallow clone, so the history cannot be checked; fetch all of it first");
  });

  it("is an ERROR when gitleaks fails for another reason than a finding", () => {
    const fake = join(s.work, "fake-gitleaks");
    mkdirSync(fake);
    writeFileSync(join(fake, "gitleaks"), "#!/bin/sh\necho 'FTL something broke' >&2\nexit 1\n");
    chmodSync(join(fake, "gitleaks"), 0o755);
    const r = ready(s.base, "--ci", { PATH: `${fake}:${NO_GITLEAKS_PATH}` });
    expect(r.code).toBe(3);
    expect(r.last).toBe("ERROR public-readiness: P3: gitleaks failed without a finding");
  });

  it("is an ERROR when gitleaks says it scanned nothing", () => {
    const fake = join(s.work, "fake-gitleaks0");
    mkdirSync(fake);
    writeFileSync(
      join(fake, "gitleaks"),
      '#!/bin/sh\nwhile [ $# -gt 0 ]; do [ "$1" = "-r" ] && out=$2; shift; done\necho "[]" > "$out"\necho "0 commits scanned." >&2\nexit 0\n',
    );
    chmodSync(join(fake, "gitleaks"), 0o755);
    const r = ready(s.base, "--ci", { PATH: `${fake}:${NO_GITLEAKS_PATH}` });
    expect(r.last).toBe("ERROR public-readiness: P3: gitleaks scanned no commit, so nothing was checked");
  });

  it("is an ERROR when gitleaks exits 0 and its report holds something", () => {
    const fake = join(s.work, "fake-gitleaks1");
    mkdirSync(fake);
    writeFileSync(
      join(fake, "gitleaks"),
      '#!/bin/sh\nwhile [ $# -gt 0 ]; do [ "$1" = "-r" ] && out=$2; shift; done\necho "[{}]" > "$out"\necho "3 commits scanned." >&2\nexit 0\n',
    );
    chmodSync(join(fake, "gitleaks"), 0o755);
    const r = ready(s.base, "--ci", { PATH: `${fake}:${NO_GITLEAKS_PATH}` });
    expect(r.last).toBe("ERROR public-readiness: P3: gitleaks exited 0 but its report is not empty");
  });

  it("is an ERROR for a repository with no commit", () => {
    const dir = join(s.work, "nocommit");
    cloneRepo(s.base, dir);
    rmSync(join(dir, ".git"), { recursive: true, force: true });
    git(dir, ["init", "-q", "-b", "main"]);
    const r = ready(dir, "--ci");
    expect([r.code, r.last]).toEqual([3, "ERROR public-readiness: P3: the repository has no commits, so there is no history to check"]);
  });
});

