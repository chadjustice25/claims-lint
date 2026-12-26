import { describe, expect, it } from "vitest";
import { applyNfkc, mapped, normalize } from "../../../src/text/normalize.js";
import type { MappedText } from "../../../src/text/types.js";

function seq(from: number, to: number): number[] {
  return Array.from({ length: to - from }, (_, i) => from + i);
}

describe("T-NORM-01: NFKC", () => {
  it("turns full-width letters, ligatures and U+FE58 into their plain forms, keeping the map", () => {
    // fullwidth f,u,l,l  space  fi-ligature n e  small em dash
    const r = normalize(mapped("\uFF46\uFF55\uFF4C\uFF4C \uFB01ne\uFE58"));
    expect(r).toEqual({
      text: "full fine\u2014",
      at: [0, 1, 2, 3, 4, 5, 5, 6, 7, 8],
      end: [1, 2, 3, 4, 5, 6, 6, 7, 8, 9],
    });
  });

  it("keeps offsets exact inside a cluster that is already normal", () => {
    // e + combining acute composes, so it maps whole; an emoji pair is copied as it is
    expect(normalize(mapped("e\u0301\u{1F600}x"))).toEqual({
      text: "\u00e9\u{1F600}x",
      at: [0, 2, 3, 4],
      end: [2, 3, 4, 5],
    });
  });

  it("composes a mapped input's offsets with its own", () => {
    const input: MappedText = { text: "\uFB01x", at: [10, 14], end: [14, 15] };
    expect(normalize(input)).toEqual({ text: "fix", at: [10, 10, 14], end: [14, 14, 15] });
  });

  it("maps compatibility jamo that compose across two clusters as one", () => {
    expect(applyNfkc(mapped("\u3131\u314F"))).toEqual({ text: "\uAC00", at: [0], end: [2] });
    expect(applyNfkc(mapped("\uFFA1\uFFC2"))).toEqual({ text: "\uAC00", at: [0], end: [2] });
  });
});

describe("T-NORM-02: format characters are deleted", () => {
  it("deletes soft hyphen, zero-width characters, bidi controls and a BOM", () => {
    expect(normalize(mapped("a\u00ADb\u200Bc\u202Ed\u2066e\uFEFFf\u2060g\u200Dh"))).toEqual({
      text: "abcdefgh",
      at: [0, 2, 4, 6, 8, 10, 12, 14],
      end: [1, 3, 5, 7, 9, 11, 13, 15],
    });
  });

  it("deletes a format character outside the BMP as a whole", () => {
    // U+E0041 is a surrogate pair
    expect(normalize(mapped("x\u{E0041}y"))).toEqual({ text: "xy", at: [0, 3], end: [1, 4] });
  });

  it("covers every bidi control, U+202A to U+202E and U+2066 to U+2069", () => {
    const bidi = [...seq(0x202a, 0x202f), ...seq(0x2066, 0x206a)]
      .map((c) => String.fromCharCode(c))
      .join("");
    expect(normalize(mapped(`a${bidi}b`)).text).toBe("ab");
  });
});

describe("T-NORM-02: a hidden character between a letter and its accent", () => {
  it("leaves the composed letter, mapped to everything it came from", () => {
    // c a f e ZWSP U+0301 !
    expect(normalize(mapped("cafe\u200B\u0301!"))).toEqual({
      text: "caf\u00E9!",
      at: [0, 1, 2, 3, 6],
      end: [1, 2, 3, 6, 7],
    });
  });
});

describe("T-NORM-03: quotes, spaces, separators and hyphens", () => {
  it("maps curly quotes to straight ones", () => {
    expect(normalize(mapped("\u2018a\u2019 \u201Cb\u201D"))).toEqual({
      text: "'a' \"b\"",
      at: [0, 1, 2, 3, 4, 5, 6],
      end: [1, 2, 3, 4, 5, 6, 7],
    });
  });

  it("maps every space separator to U+0020", () => {
    // U+00A0 and U+3000 by NFKC, U+1680 by step 4
    expect(normalize(mapped("a\u00A0b\u3000c\u1680d"))).toEqual({
      text: "a b c d",
      at: [0, 1, 2, 3, 4, 5, 6],
      end: [1, 2, 3, 4, 5, 6, 7],
    });
  });

  it("reads U+2028 as a line break and U+2029 as a paragraph break", () => {
    expect(normalize(mapped("a\u2028b"))).toEqual({ text: "a\nb", at: [0, 1, 2], end: [1, 2, 3] });
    expect(normalize(mapped("a\u2029b"))).toEqual({
      text: "a\n\nb",
      at: [0, 1, 1, 2],
      end: [1, 2, 2, 3],
    });
  });

  it("maps U+2010 and U+2011 to a hyphen", () => {
    expect(normalize(mapped("a\u2010b\u2011c"))).toEqual({
      text: "a-b-c",
      at: [0, 1, 2, 3, 4],
      end: [1, 2, 3, 4, 5],
    });
  });
});

describe("T-NORM-04: en dash and em dash stay distinct", () => {
  it("leaves U+2013, U+2014 and the other dash-like characters alone", () => {
    const s = "a\u2013b\u2014c\u2015d\u2E3Ae\u2E3Bf";
    expect(normalize(mapped(s))).toEqual({
      text: s,
      at: seq(0, s.length),
      end: seq(1, s.length + 1),
    });
  });
});

describe("T-NORM-07: a decoded &shy; is deleted", () => {
  it("deletes U+00AD that a Markdown entity produced, keeping the offsets of the source", () => {
    // source: "soft&shy;hyphen"; the entity (offsets 4 to 9) decoded to U+00AD
    const flattened: MappedText = {
      text: "soft\u00ADhyphen",
      at: [0, 1, 2, 3, 4, 9, 10, 11, 12, 13, 14],
      end: [1, 2, 3, 4, 9, 10, 11, 12, 13, 14, 15],
    };
    expect(normalize(flattened)).toEqual({
      text: "softhyphen",
      at: [0, 1, 2, 3, 9, 10, 11, 12, 13, 14],
      end: [1, 2, 3, 4, 10, 11, 12, 13, 14, 15],
    });
  });
});

// A fixed-seed generator, so the cases are the same on every run.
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

const POOL = [
  "a", "b", "Z", "5", " ", "\n", "-", ".", "'", "\"", "\r", "\t",
  "\u00e9", "e", "\u0301", "\u0323", "\u0308", // accents, combining marks in both orders
  "\uFF21", "\uFF46", "\uFB01", "\uFB03", "\u2126", "\u212B", "\u00B2", "\u2460", "\u33A1",
  "\u00A0", "\u2003", "\u3000", "\u1680", "\u2028", "\u2029", "\u2018", "\u201D", "\u2010", "\u2013",
  "\u00AD", "\u200B", "\u200D", "\u200E", "\u202E", "\u2066", "\uFEFF", "\u0600", "\u{E0041}",
  "\u1100", "\u1161", "\u11A8", "\u3131", "\u314F", "\u3163", "\uFFA1", "\uFFC2", "\uAC00", "\uAC01", "\uD7B0",
  "\u{1F600}", "\u{1F468}", "\u{1F3FB}", "\u{1F1E6}", "\u{1F1FA}", "\u0915", "\u094D", "\u0937", "\u0301",
  "\uD800", "\uDC00", "\u0344", "\u1E9B", "\u0F73", "\uFE58",
];

describe("T-NORM-08: step 1 equals NFKC of the whole text, and the map never goes backwards", () => {
  function checkMap(source: string, r: MappedText): void {
    expect(r.at.length).toBe(r.text.length);
    expect(r.end.length).toBe(r.text.length);
    for (let i = 0; i < r.text.length; i++) {
      const a = r.at[i] as number;
      const e = r.end[i] as number;
      if (!(a < e) || a < 0 || e > source.length || (i > 0 && a < (r.at[i - 1] as number))) {
        throw new Error(`bad map at ${i} for ${JSON.stringify(source)}: at ${a}, end ${e}`);
      }
    }
  }

  it("holds for 20,000 random strings and the two jamo pairs", () => {
    const rand = rng(8008);
    const inputs: string[] = ["\u3131\u314F", "\uFFA1\uFFC2"];
    for (let n = 0; n < 20000; n++) {
      const len = Math.floor(rand() * 12);
      let s = "";
      for (let i = 0; i < len; i++) s += POOL[Math.floor(rand() * POOL.length)] as string;
      inputs.push(s);
    }
    for (const s of inputs) {
      const step1 = applyNfkc(mapped(s));
      if (step1.text !== s.normalize("NFKC")) {
        throw new Error(`NFKC differs for ${JSON.stringify(s)}`);
      }
      checkMap(s, step1);
      checkMap(s, normalize(mapped(s)));
    }
    expect(inputs.length).toBe(20002);
  });
});
