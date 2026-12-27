import { mkdirSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LOG, README, WORD, makePrivate, privateRules, ready, useRepo, write } from "./helpers.js";

// P5, P12 and P16 of `--local`, each with a case that passes (the shared
// repository, all private inputs valid) and cases that fail.
const { s, variant } = useRepo();

let pn = 0;
function run(dir: string, priv: Parameters<typeof makePrivate>[1] = {}) {
  return ready(dir, "--local", { ...makePrivate(join(s.work, `p${++pn}`), priv) });
}

describe("P5 term overlap with the private rules", () => {
  it("fails with the rule and the term of the example, and nothing of the private file", () => {
    const rules = privateRules("single-handedly") + `# ${WORD} private comment\n`;
    const r = run(s.base, { PRIVATE_RULES: rules });
    expect(r.code).toBe(1);
    expect(r.last).toBe(
      'FAIL public-readiness: P5 1 term also in the second file (first: JD-001: term "single-handedly" is also in the second file)',
    );
    expect(r.stdout + r.stderr).not.toContain(WORD);
    expect(r.stdout + r.stderr).not.toContain("XX-001");
    expect(r.stdout).toContain("ok P4");
    expect(r.stdout).not.toContain("ok P5");
  });

  it("fails on a term of the second example, written in another case", () => {
    const r = run(s.base, { PRIVATE_RULES: privateRules("Medical-Grade") });
    expect(r.code).toBe(1);
    expect(r.last).toMatch(/^FAIL public-readiness: P5 1 term also in the second file \(first: WL-\d+: term "medical-grade" /);
  });

  it("is an ERROR, saying nothing of the file, when the private rules do not parse or hold no terms", () => {
    const broken = run(s.base, { PRIVATE_RULES: `rules: [unclosed ${WORD}\n` });
    expect([broken.code, broken.last]).toEqual([3, "ERROR public-readiness: P5: the second file does not parse as YAML"]);
    expect(broken.stdout + broken.stderr).not.toContain(WORD);
    const none = run(s.base, { PRIVATE_RULES: `schema: claims-lint/v1\nrules:\n  - id: XX-001\n    type: forbid\n    note: ${WORD}\n` });
    expect([none.code, none.last]).toEqual([3, "ERROR public-readiness: P5: the second file holds no terms, so nothing was compared"]);
    expect(none.stdout + none.stderr).not.toContain(WORD);
  });

  it("is an ERROR, not a pass, when dist/ is missing", () => {
    const dir = variant((d) => {
      rmSync(join(d, "dist"));
      mkdirSync(join(d, "dist"));
      symlinkSync(join(s.base, "dist", "rules"), join(d, "dist", "rules"));
    });
    const r = run(dir);
    expect([r.code, r.last]).toEqual([3, "ERROR public-readiness: P5: dist/ is missing; run npm run build first"]);
  });
});

describe("P12 build provenance", () => {
  it("fails for a wrong token figure, with the figures and no line of the log", () => {
    const log = LOG.replace('"total_tokens":100}}\n{"record_type":"attempt","task_id":"003', '"total_tokens":101}}\n{"record_type":"attempt","task_id":"003');
    const r = run(s.base, { HARNESS_LOG: log });
    expect(r.code).toBe(1);
    expect(r.last).toBe("FAIL public-readiness: P12 1 problem (first: order 002: the README says 250 tokens, the log holds 251)");
  });

  it("is an ERROR for a log line that is not JSON, naming the line and not its text", () => {
    const r = run(s.base, { HARNESS_LOG: `${LOG}this is not json ${WORD}\n` });
    expect(r.code).toBe(3);
    expect(r.last).toBe("ERROR public-readiness: P12: log 1, line 6 is not JSON");
    expect(r.stdout + r.stderr).not.toContain(WORD);
    expect(r.stdout + r.stderr).not.toContain("this is not json");
  });

  it("is an ERROR, not a FAIL or a pass, when the script crashes or gives no result line", () => {
    for (const [body, code] of [['throw new Error("x");\n', 1], ["\n", 0]] as const) {
      const dir = variant((d) => write(d, "scripts/check-provenance.js", body));
      const r = run(dir);
      expect([r.code, r.last]).toEqual([
        3,
        `ERROR public-readiness: P12: scripts/check-provenance.js ended with exit code ${code} and no result line`,
      ]);
    }
  });

  it("is an ERROR when scripts/check-provenance.js is missing", () => {
    const dir = variant((d) => rmSync(join(d, "scripts", "check-provenance.js")));
    expect(run(dir).last).toBe("ERROR public-readiness: P12: scripts/check-provenance.js is missing");
  });
});

describe("P16 the repository's own prose against the private rules", () => {
  it("fails when README.md breaks a private rule, and prints nothing of the finding", () => {
    const dir = variant((d) => write(d, "README.md", README + "\nWe frobnicate it.\n"));
    const r = run(dir);
    expect(r.code).toBe(1);
    expect(r.last).toBe("FAIL public-readiness: P16 the repository's prose has errors against the private rules; run the check yourself to read them");
    expect(r.stdout + r.stderr).not.toContain("frobnicate");
    expect(r.stdout + r.stderr).not.toContain("XX-001");
  });

  it("reads docs/DESIGN.md too, and the whole of a file that has markers", () => {
    const bad = "FAIL public-readiness: P16 the repository's prose has errors against the private rules; run the check yourself to read them";
    expect(run(variant((d) => write(d, "docs/DESIGN.md", "# design\n\nWe frobnicate it.\n"))).last).toBe(bad);
    const marked = "\n<!-- claims-lint: begin -->\nClean text.\n<!-- claims-lint: end -->\n\nWe frobnicate it.\n";
    expect(run(variant((d) => write(d, "README.md", README + marked))).last).toBe(bad);
  });

  it("is an ERROR when claims-lint cannot judge the prose, and prints nothing of the private rules", () => {
    const r = run(s.base, { PRIVATE_RULES: privateRules("xylophone").replace("schema: claims-lint/v1", `schema: nope-${WORD}`) });
    expect([r.code, r.last]).toEqual([
      3,
      "ERROR public-readiness: P16: claims-lint could not judge the prose against the private rules; run the check yourself to see why",
    ]);
    expect(r.stdout + r.stderr).not.toContain(WORD);
    expect(r.stdout + r.stderr).not.toContain("xylophone");
  });

  it("is an ERROR when dist/cli.js is missing but the rest of dist exists", () => {
    const dir = variant((d) => {
      rmSync(join(d, "dist"));
      mkdirSync(join(d, "dist"));
      symlinkSync(join(s.base, "dist", "text"), join(d, "dist", "text"));
      symlinkSync(join(s.base, "dist", "rules"), join(d, "dist", "rules"));
    });
    const r = run(dir);
    expect([r.code, r.last]).toEqual([3, "ERROR public-readiness: P16: dist/cli.js is missing; run npm run build first"]);
  });
});
