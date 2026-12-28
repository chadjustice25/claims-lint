import { describe, expect, it } from "vitest";
import { compileTerm, findTerm } from "../../../src/match/terms.js";
import { mapped, normalize } from "../../../src/text/normalize.js";
import { mustFailFixtures } from "./examples.js";
import { limitMs } from "../../speed.js";

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Step 2 characters, and the look-alikes of steps 3 to 5.
const CF = ["\u00AD", "\u200B", "\u200C", "\u200D", "\u2060", "\uFEFF", "\u200E", "\u202A", "\u202E", "\u2066", "\u2069", "\u{E0041}"];
const LOOKALIKE: Record<string, string[]> = {
  "'": ["\u2018", "\u2019"],
  '"': ["\u201C", "\u201D"],
  " ": ["\u00A0", "\u2002", "\u2003", "\u2009", "\u202F", "\u3000", "\u1680"],
  "-": ["\u2010", "\u2011"],
};

describe("T-NORM-06: hidden characters and look-alikes never change a finding", () => {
  it("holds for 2,000 mutated must_fail texts of both example files", () => {
    const fixtures = mustFailFixtures().filter((f) => f.terms.length > 0);
    expect(fixtures.length).toBeGreaterThan(20);
    const rand = rng(606);
    const t0 = performance.now();
    let compared = 0;
    for (let n = 0; n < 2000; n++) {
      const fx = fixtures[Math.floor(rand() * fixtures.length)] as (typeof fixtures)[number];
      // Build the mutated text, remembering where each clean character went.
      const clean = fx.text;
      const pos: number[] = new Array<number>(clean.length);
      let mutated = "";
      const chars = Array.from(clean);
      let cleanOffset = 0;
      for (const ch of chars) {
        while (rand() < 0.12) mutated += CF[Math.floor(rand() * CF.length)] as string;
        pos[cleanOffset] = mutated.length;
        const alt = LOOKALIKE[ch];
        mutated += alt !== undefined && rand() < 0.5 ? (alt[Math.floor(rand() * alt.length)] as string) : ch;
        cleanOffset += ch.length;
      }
      while (rand() < 0.12) mutated += CF[Math.floor(rand() * CF.length)] as string;

      const base = normalize(mapped(clean));
      const norm = normalize(mapped(mutated));
      expect(norm.text).toBe(base.text);
      for (const term of fx.terms) {
        const m = compileTerm(term, fx.caseMode);
        const want = findTerm(m, base.text);
        const got = findTerm(m, norm.text);
        expect(got.length).toBe(want.length);
        for (let i = 0; i < got.length; i++) {
          const g = got[i] as { start: number; end: number };
          const w = want[i] as { start: number; end: number };
          const offset = norm.at[g.start] as number;
          // the offset is that of the match's first original character ...
          expect(offset).toBe(pos[base.at[w.start] as number]);
          // ... not of a hidden character that sits in front of it
          expect(/\p{Cf}/u.test(String.fromCodePoint(mutated.codePointAt(offset) as number))).toBe(false);
          compared++;
        }
      }
    }
    expect(compared).toBeGreaterThan(500);
    expect(performance.now() - t0).toBeLessThan(limitMs(5000));
  });
});
