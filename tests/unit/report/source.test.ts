import { describe, expect, it } from "vitest";
import { LineIndex, showInvisible, textLine } from "../../../src/report/source.js";
import { positionAt } from "../../../src/text/decode.js";
import { limitMs } from "../../speed.js";

describe("LineIndex positions", () => {
  it("agrees with positionAt on every offset of a text with astral characters", () => {
    const src = "ab\u{1F600}c\n\nd\u{1F600}\u{1F600}e f\nlast";
    const ix = new LineIndex(src);
    for (let off = 0; off <= src.length; off++) {
      const lone = off > 0 && /[\ud800-\udbff]/.test(src[off - 1] as string) && /[\udc00-\udfff]/.test(src[off] ?? "");
      if (lone) continue; // an offset between the halves of one character
      expect(ix.position(off)).toEqual(positionAt(src, off));
      expect(ix.lineAt(off)).toBe(positionAt(src, off).line);
    }
  });

  it("answers 20,000 positions on one long line in linear time", () => {
    const src = "\u{1F600}x ".repeat(100000) + "\n";
    const ix = new LineIndex(src);
    const t0 = Date.now();
    let last = 0;
    for (let i = 0; i < 20000; i++) last = ix.position(i * 15).col;
    expect(Date.now() - t0).toBeLessThan(limitMs(2000));
    expect(last).toBeGreaterThan(1);
  });
});

describe("the text: line", () => {
  it("trims the whitespace around the line and writes invisible characters out", () => {
    const ix = new LineIndex("  a\u200bb\u00a0c\u0085 \t\nnext");
    expect(textLine(ix, 1, 2)).toBe("a<U+200B>b<U+00A0>c<U+0085>");
    expect(showInvisible("a b")).toBe("a b");
  });

  it("cuts above 160 characters, 40 before the finding, never inside a pair", () => {
    const body = "\u{1F600}".repeat(300);
    const ix = new LineIndex(body);
    const shown = textLine(ix, 1, 200);
    expect(shown).toBe("..." + "\u{1F600}".repeat(160) + "...");
    expect(textLine(new LineIndex("a".repeat(160)), 1, 0)).toBe("a".repeat(160));
    expect(textLine(new LineIndex("a".repeat(161)), 1, 0)).toBe("a".repeat(160) + "...");
    expect(textLine(new LineIndex("a".repeat(161)), 1, 160)).toBe("..." + "a".repeat(41));
  });

  it("20,000 lines of output from one long line take linear time", () => {
    const ix = new LineIndex("single-handedly ".repeat(20000));
    const t0 = Date.now();
    for (let i = 0; i < 20000; i++) textLine(ix, 1, i * 16);
    expect(Date.now() - t0).toBeLessThan(limitMs(2000));
  });
});
