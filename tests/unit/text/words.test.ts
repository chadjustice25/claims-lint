import { describe, expect, it } from "vitest";
import { distance, words } from "../../../src/text/words.js";
import type { Span } from "../../../src/text/types.js";

function spansOf(text: string, subs: string[]): Span[] {
  let from = 0;
  return subs.map((s) => {
    const at = text.indexOf(s, from);
    if (at === -1) throw new Error(`missing ${s}`);
    from = at + s.length;
    return { start: at, end: at + s.length };
  });
}

describe("T-SEG-08: word tokenisation", () => {
  it("keeps C#, .NET, Node.js, 5+, 3-12 and w1 whole, each one word", () => {
    // the leading dot of ".NET" is trimmed like any leading dot, so its word is "NET"
    const t = "C# and .NET with Node.js, 5+ or 3-12 at w1";
    expect(words(t)).toEqual(
      spansOf(t, ["C#", "and", "NET", "with", "Node.js", "5+", "or", "3-12", "at", "w1"]),
    );
  });

  it("trims leading and trailing . ' - / and drops a run that trims to nothing", () => {
    const t = "'quoted' -dash- /slash/ end. ... --- a_b x/y it's caf\u00e9";
    expect(words(t)).toEqual(
      spansOf(t, ["quoted", "dash", "slash", "end", "a_b", "x/y", "it's", "caf\u00e9"]),
    );
  });

  it("breaks at other punctuation, and keeps letters of any script and combining marks", () => {
    const t = "one,two;three (four) \u4E16\u754C na\u00EFve \u0928\u092E\u0938\u094D\u0924\u0947";
    expect(words(t)).toEqual(
      spansOf(t, ["one", "two", "three", "four", "\u4E16\u754C", "na\u00EFve", "\u0928\u092E\u0938\u094D\u0924\u0947"]),
    );
  });

  it("returns nothing for a text without words", () => {
    expect(words("")).toEqual([]);
    expect(words(" ... , ;")).toEqual([]);
  });
});

describe("distance", () => {
  const t = "alpha beta gamma delta epsilon zeta";
  const ws = words(t);
  const [alpha, beta, gamma, delta, , zeta] = spansOf(t, ["alpha", "beta", "gamma", "delta", "epsilon", "zeta"]) as [Span, Span, Span, Span, Span, Span];

  it("is 0 for adjacent words, in either order", () => {
    expect(distance(ws, alpha, beta)).toBe(0);
    expect(distance(ws, beta, alpha)).toBe(0);
  });

  it("counts the words strictly between, in either order", () => {
    expect(distance(ws, alpha, gamma)).toBe(1);
    expect(distance(ws, gamma, alpha)).toBe(1);
    expect(distance(ws, alpha, delta)).toBe(2);
    expect(distance(ws, alpha, zeta)).toBe(4);
    expect(distance(ws, zeta, beta)).toBe(3);
  });

  it("is 0 for spans that touch or overlap, or when one holds the other", () => {
    expect(distance(ws, alpha, alpha)).toBe(0);
    expect(distance(ws, { start: 0, end: 8 }, { start: 6, end: 10 })).toBe(0);
    expect(distance(ws, { start: 0, end: 11 }, { start: 6, end: 10 })).toBe(0);
    expect(distance(ws, { start: 0, end: 5 }, { start: 5, end: 10 })).toBe(0);
  });

  it("works on multi-word spans", () => {
    expect(distance(ws, { start: alpha.start, end: beta.end }, { start: delta.start, end: zeta.end })).toBe(1);
  });

  it("counts a word that touches either span", () => {
    // "(a)" and "(c)" with b between them, touching both
    expect(distance(words("(a)b(c)"), { start: 0, end: 3 }, { start: 4, end: 7 })).toBe(1);
  });
});
