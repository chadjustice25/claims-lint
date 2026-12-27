import { describe, expect, it } from "vitest";
import { compileTerm, findTerm } from "../../../src/match/terms.js";
import type { Span } from "../../../src/text/types.js";
import { distance } from "../../../src/text/words.js";
import { checkedOf } from "./pipeline.js";
import { allowEntry, forbid, runChecked } from "./rules.js";

// A slow, obvious version of forbid with near and allow, compared with the engine on
// many small random texts: it catches a nearest-occurrence shortcut that is wrong.

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const VOCAB = ["fluent", "native", "Spanish", "French", "English", "speaker", "w", "x", ".", ",", "native English speaker", "Spanish class", "\n"];

describe("forbid with near and allow, against a slow oracle", () => {
  const near = ["Spanish", "French"];
  const allowDefs = [
    { id: "XX-001-A1", terms: ["native English speaker"], against: ["Spanish"] as string[] | undefined },
    { id: "XX-001-A2", terms: ["Spanish class"], against: undefined as string[] | undefined },
  ];
  const rule = forbid({
    terms: ["fluent", "native"],
    near: { terms: near, words: 3 },
    allow: allowDefs.map((a) => allowEntry(a.id, a.terms, a.against)),
  });

  it("agrees on 600 random texts", () => {
    const rand = rng(12345);
    for (let n = 0; n < 600; n++) {
      const len = 1 + Math.floor(rand() * 14);
      let text = "";
      for (let i = 0; i < len; i++) text += (VOCAB[Math.floor(rand() * VOCAB.length)] as string) + (rand() < 0.15 ? "" : " ");
      if (text.trim() === "") continue;
      const t = checkedOf(text);
      const got = runChecked(rule, t).findings.map((f) => f.reason);

      // The oracle.
      const m = (term: string): Span[] => findTerm(compileTerm(term, "insensitive"), t.text);
      const segs = t.paragraphs.flatMap((p) => p.segments);
      const segOf = (s: Span): number => {
        let p = s.start;
        while (p < s.end && /\s/u.test(t.text[p] as string)) p++;
        return segs.findIndex((g) => g.start <= p && p < g.end);
      };
      const covers = (a: Span, b: Span): boolean => a.start <= b.start && b.end <= a.end;
      const maskedAny = (o: Span): boolean => allowDefs.some((d) => d.terms.flatMap(m).some((x) => covers(x, o)));
      const maskedFor = (o: Span, nearTerm: string): boolean =>
        allowDefs.some(
          (d) =>
            d.terms.flatMap(m).some((x) => covers(x, o)) &&
            (d.against === undefined || d.against.map((x) => x.toLowerCase()).includes(nearTerm.toLowerCase())),
        );
      const anchors = ["fluent", "native"].flatMap(m).sort((a, b) => a.start - b.start || b.end - a.end);
      const want: string[] = [];
      const resolved: { s: Span; r: string }[] = [];
      for (const a of anchors) {
        let best: { d: number; o: Span; term: string } | undefined;
        for (const term of near) {
          for (const o of m(term)) {
            if (maskedAny(o) || maskedFor(a, term)) continue;
            const sa = segOf(a);
            if (sa === -1 || segOf(o) !== sa) continue;
            const d = distance(t.words, a, o);
            if (d > 3) continue;
            if (
              best === undefined ||
              d < best.d ||
              (d === best.d && (o.start < best.o.start || (o.start === best.o.start && o.end - o.start > best.o.end - best.o.start)))
            ) {
              best = { d, o, term };
            }
          }
        }
        if (best !== undefined) {
          resolved.push({
            s: a,
            r: `XX-001 "${t.text.slice(a.start, a.end).replace(/\s+/g, " ")}" near "${t.text.slice(best.o.start, best.o.end).replace(/\s+/g, " ")}" (distance ${best.d}, limit 3)`,
          });
        }
      }
      // Overlap resolution is trivial here: the two anchor terms never overlap each other.
      resolved.sort((x, y) => x.s.start - y.s.start);
      for (const x of resolved) want.push(x.r);
      expect(got, JSON.stringify(text)).toEqual(want);
    }
  });
});
