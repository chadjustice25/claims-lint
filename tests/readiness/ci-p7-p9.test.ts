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

describe("P7 commit identity", () => {
  it("fails for a commit by another author that is only on another branch", () => {
    const dir = variant(() => {});
    git(dir, ["checkout", "-q", "-b", "other"]);
    write(dir, "x.txt", "x");
    commit(dir, "other", { GIT_AUTHOR_NAME: "Someone Else", GIT_AUTHOR_EMAIL: "else@example.test" });
    git(dir, ["checkout", "-q", "main"]);
    const r = ready(dir, "--ci");
    expect(r.code).toBe(1);
    expect(r.last).toMatch(/^FAIL public-readiness: P7 1 of \d+ commits have an author or committer other than the maintainer's noreply identity \(first: [0-9a-f]{12}\)$/);
    expect(r.stdout + r.stderr).not.toContain("else@example.test");
    expect(r.stdout + r.stderr).not.toContain("Someone Else");
  });

  it("fails for another committer, and for the right name with another e-mail", () => {
    const committer = variant(() => {});
    write(committer, "x.txt", "x");
    commit(committer, "c", { GIT_COMMITTER_EMAIL: "else@example.test" });
    expect(ready(committer, "--ci").last).toMatch(/^FAIL public-readiness: P7 1 of \d+ commits/);
    const mail = variant(() => {});
    write(mail, "x.txt", "x");
    commit(mail, "c", { GIT_AUTHOR_EMAIL: "chad@example.test" });
    expect(ready(mail, "--ci").last).toMatch(/^FAIL public-readiness: P7 1 of \d+ commits/);
  });
});

describe("P9 commit trailers", () => {
  it("fails for a trailer in an old commit, in any case, and for a session link", () => {
    const old = variant(() => {}, "work\n\nClaude-Session: https://example.test/s");
    write(old, "x.txt", "x");
    commit(old, "later");
    expect(ready(old, "--ci").last).toMatch(/^FAIL public-readiness: P9 1 lines name a Claude session in commit messages or tag messages \(1 commits\)$/);
    const lower = variant(() => {}, "work\n\nclaude-session: x");
    expect(ready(lower, "--ci").last).toMatch(/^FAIL public-readiness: P9 /);
    const link = variant(() => {}, "see https://claude.ai/code/session_abc");
    expect(ready(link, "--ci").last).toMatch(/^FAIL public-readiness: P9 /);
  });

  it("fails for a trailer only on another branch, and only in a tag message", () => {
    const branch = variant(() => {});
    git(branch, ["checkout", "-q", "-b", "other"]);
    commit(branch, "x\n\nClaude-Session: y");
    git(branch, ["checkout", "-q", "main"]);
    expect(ready(branch, "--ci").last).toMatch(/^FAIL public-readiness: P9 /);
    const tag = variant(() => {});
    git(tag, ["tag", "-a", "v1", "-m", "release\n\nClaude-Session: y"]);
    expect(ready(tag, "--ci").last).toMatch(/^FAIL public-readiness: P9 /);
  });

  it("does not fail for the word Claude alone, or a Co-Authored-By line", () => {
    const dir = variant(() => {}, "work\n\nCo-Authored-By: Claude <noreply@anthropic.com>");
    expect(ready(dir, "--ci").last).toBe(PASS8);
  });
});

