import { describe, expect, it } from "vitest";
import type { Rule } from "../../../src/rules/schema.js";
import { EXAMPLE_FILES, judge, loadExample } from "./pipeline.js";

// Every fixture of both example files, run as DESIGN.md 6.1 describes, with
// the functions of work orders 014 and 015.

const counts = { must_fail: 0, must_pass: 0, allow: 0, known_limit_pass: 0, known_limit_fail: 0 };

describe("every fixture of both example files", () => {
  for (const file of EXAMPLE_FILES) {
    const rules = loadExample(file);
    for (const rule of rules.rules) {
      rule.fixtures.must_fail.forEach((f, i) => {
        it(`${file} ${rule.id} must_fail[${i}]`, () => {
          const r = judge(rules, rule as Rule, f.text, f.format);
          expect(r.findings.map((x) => [x.reason, x.severity])).toEqual(
            Array.from({ length: f.count }, () => [f.reason, f.severity]),
          );
          counts.must_fail++;
        });
      });
      rule.fixtures.must_pass.forEach((f, i) => {
        it(`${file} ${rule.id} must_pass[${i}]`, () => {
          expect(judge(rules, rule as Rule, f.text, f.format).findings).toEqual([]);
          counts.must_pass++;
        });
      });
      if ("allow" in rule) {
        for (const a of rule.allow) {
          it(`${file} ${rule.id} allow ${a.id}`, () => {
            const r = judge(rules, rule as Rule, a.fixture, "txt");
            expect(r.findings).toEqual([]);
            expect(r.allowed.length).toBeGreaterThanOrEqual(1);
            expect(r.allowed.every((x) => x.rule === rule.id && x.allow === a.id)).toBe(true);
            counts.allow++;
          });
        }
      }
      rule.known_limits.forEach((k, i) => {
        it(`${file} ${rule.id} known_limits[${i}] ${k.limit}`, () => {
          const r = judge(rules, rule as Rule, k.text, k.format);
          if (k.expect === "pass") {
            expect(r.findings).toEqual([]);
            counts.known_limit_pass++;
          } else {
            expect(r.findings.length).toBeGreaterThanOrEqual(1);
            counts.known_limit_fail++;
          }
        });
      });
    }
  }

  it("ran every fixture: the counts are not zero", () => {
    // Computed from the files, so an empty loop cannot pass.
    let mf = 0;
    let mp = 0;
    let al = 0;
    let lp = 0;
    let lf = 0;
    for (const file of EXAMPLE_FILES) {
      for (const rule of loadExample(file).rules) {
        mf += rule.fixtures.must_fail.length;
        mp += rule.fixtures.must_pass.length;
        if ("allow" in rule) al += rule.allow.length;
        for (const k of rule.known_limits) if (k.expect === "pass") lp++;
        else lf++;
      }
    }
    expect({ mf, mp, al, lp, lf }).toEqual({ mf: 36, mp: 21, al: 2, lp: 7, lf: 2 });
    expect(counts).toEqual({ must_fail: mf, must_pass: mp, allow: al, known_limit_pass: lp, known_limit_fail: lf });
  });
});
