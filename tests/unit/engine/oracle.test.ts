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

// A second oracle, for overlapping occurrences (B-F1) and an exception's `against` on near terms (N-4):
// every occurrence is found by a plain scan of the lower-case text, with no pattern in it.

describe("forbid with overlapping terms, near terms and `against`, against a slow oracle", () => {
  const nearTerms = ["now", "go now"];
  const own = ["go go", "go"];
  const defs: { id: string; terms: string[]; against?: string[] }[] = [
    { id: "XX-001-A1", terms: ["go now"], against: ["now"] },
    { id: "XX-001-A2", terms: ["go go"] },
    { id: "XX-001-A3", terms: ["now now"], against: ["go now"] },
    { id: "XX-001-A4", terms: ["go go now", "x go"], against: ["now", "go now"] },
  ];
  const rule = forbid({
    terms: own,
    near: { terms: nearTerms, words: 2 },
    allow: defs.map((d) => allowEntry(d.id, d.terms, d.against)),
  });
  const VOC = ["go", "go", "now", "soon", "x", "go now", "go go", "now now", "."];

  const scan = (text: string, term: string): Span[] => {
    const out: Span[] = [];
    for (let i = 0; i + term.length <= text.length; i++) {
      if (!text.startsWith(term, i)) continue;
      const before = text[i - 1];
      const after = text[i + term.length];
      if ((before !== undefined && /[a-z]/.test(before)) || (after !== undefined && /[a-z]/.test(after))) continue;
      out.push({ start: i, end: i + term.length });
    }
    return out;
  };

  it("agrees on 800 random texts, findings and counted exceptions", () => {
    const rand = rng(777);
    for (let n = 0; n < 800; n++) {
      const len = 1 + Math.floor(rand() * 9);
      const parts: string[] = [];
      for (let i = 0; i < len; i++) parts.push(VOC[Math.floor(rand() * VOC.length)] as string);
      const text = parts.join(" ").replace(/ \./g, ".");
      const t = checkedOf(text);
      const got = runChecked(rule, t);

      const segs = t.paragraphs.flatMap((p) => p.segments);
      const segOf = (s: Span): number => {
        let p = s.start;
        while (p < s.end && /\s/u.test(t.text[p] as string)) p++;
        return segs.findIndex((g) => g.start <= p && p < g.end);
      };
      const lower = t.text.toLowerCase();
      const covers = (a: Span, b: Span): boolean => a.start <= b.start && b.end <= a.end;
      // The first entry that covers the span and applies to near term j (-1: every entry applies).
      const entryFor = (o: Span, j: number): string | undefined =>
        defs.find(
          (d) =>
            d.terms.flatMap((x) => scan(lower, x)).some((x) => covers(x, o)) &&
            (j < 0 || d.against === undefined || d.against.includes(nearTerms[j] as string)),
        )?.id;
      const anchors = own.flatMap((x) => scan(lower, x)).sort((a, b) => a.start - b.start || b.end - a.end);
      const found: { s: Span; r: string }[] = [];
      for (const a of anchors) {
        let best: { d: number; o: Span; j: number } | undefined;
        nearTerms.forEach((nt, j) => {
          if (entryFor(a, j) !== undefined) return;
          for (const o of scan(lower, nt)) {
            if (entryFor(o, j) !== undefined) continue;
            const sa = segOf(a);
            if (sa === -1 || segOf(o) !== sa) continue;
            const d = distance(t.words, a, o);
            if (d > 2) continue;
            if (
              best === undefined ||
              d < best.d ||
              (d === best.d && (o.start < best.o.start || (o.start === best.o.start && o.end - o.start > best.o.end - best.o.start)))
            ) {
              best = { d, o, j };
            }
          }
        });
        if (best !== undefined) {
          found.push({
            s: a,
            r: `XX-001 "${t.text.slice(a.start, a.end)}" near "${t.text.slice(best.o.start, best.o.end)}" (distance ${best.d}, limit 2)`,
          });
        }
      }
      // DESIGN.md 4.12: the longest first, then the next longest that overlaps nothing kept.
      const kept: { s: Span; r: string }[] = [];
      for (const f of found.slice().sort((x, y) => y.s.end - y.s.start - (x.s.end - x.s.start) || x.s.start - y.s.start)) {
        if (!kept.some((k) => k.s.start < f.s.end && f.s.start < k.s.end)) kept.push(f);
      }
      kept.sort((x, y) => x.s.start - y.s.start);
      expect(got.findings.map((f) => f.reason), JSON.stringify(text)).toEqual(kept.map((k) => k.r));

      // The counted exceptions: each masked occurrence once, unless it gave a finding.
      const reported = new Set(kept.map((k) => `${k.s.start}-${k.s.end}`));
      const allowed = new Map<string, { s: Span; id: string }>();
      for (const a of anchors) {
        const id = entryFor(a, -1);
        const key = `${a.start}-${a.end}`;
        if (id !== undefined && !reported.has(key) && !allowed.has(key)) allowed.set(key, { s: a, id });
      }
      nearTerms.forEach((nt, j) => {
        for (const o of scan(lower, nt)) {
          const id = entryFor(o, j);
          const key = `${o.start}-${o.end}`;
          if (id !== undefined && !reported.has(key) && !allowed.has(key)) allowed.set(key, { s: o, id });
        }
      });
      const want = [...allowed.values()]
        .sort((x, y) => x.s.start - y.s.start || y.s.end - x.s.end)
        .map((x) => [x.s.start, x.s.end, x.id]);
      expect(got.allowed.map((x) => [x.start, x.end, x.allow]), JSON.stringify(text)).toEqual(want);
    }
  });
});
