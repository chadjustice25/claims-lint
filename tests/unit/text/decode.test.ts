import { describe, expect, it } from "vitest";
import { decodeText, positionAt } from "../../../src/text/decode.js";

const enc = (s: string): number[] => Array.from(new TextEncoder().encode(s));
const bytes = (...parts: (string | number[])[]): Uint8Array =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? enc(p) : p)));

describe("decodeText", () => {
  it("drops a leading BOM and nothing else", () => {
    expect(decodeText(bytes([0xef, 0xbb, 0xbf], "ab"))).toEqual({ ok: true, text: "ab" });
    // Only the first BOM; a second one is text.
    expect(decodeText(bytes([0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf], "a"))).toEqual({
      ok: true,
      text: "\uFEFFa",
    });
    expect(decodeText(bytes("a", [0xef, 0xbb, 0xbf]))).toEqual({ ok: true, text: "a\uFEFF" });
  });

  it("reads CRLF and a lone CR as LF", () => {
    expect(decodeText(bytes("a\r\nb\rc\nd\r\r\ne\r"))).toEqual({
      ok: true,
      text: "a\nb\nc\nd\n\ne\n",
    });
  });

  it("returns an empty text for no bytes", () => {
    expect(decodeText(new Uint8Array())).toEqual({ ok: true, text: "" });
  });

  it("rejects a NUL byte at byte 3", () => {
    expect(decodeText(bytes("abc", [0x00], "d"))).toEqual({ ok: false, byte: 3 });
  });

  it("rejects a lone 0xFF at byte 5", () => {
    expect(decodeText(bytes("hello", [0xff], "x"))).toEqual({ ok: false, byte: 5 });
  });

  it("names where a sequence cut off by the end of the input starts", () => {
    expect(decodeText(bytes("ab", [0xe2, 0x82]))).toEqual({ ok: false, byte: 2 });
    expect(decodeText(bytes("ab", [0xf0, 0x9f, 0x98]))).toEqual({ ok: false, byte: 2 });
    expect(decodeText(bytes([0xc3]))).toEqual({ ok: false, byte: 0 });
  });

  it("names where a bad sequence starts, whatever is wrong with it", () => {
    // bad continuation byte: the offset is the lead byte
    expect(decodeText(bytes("abc", [0xe2, 0x28, 0xa1]))).toEqual({ ok: false, byte: 3 });
    // overlong, surrogate, above U+10FFFF, stray continuation
    expect(decodeText(bytes("a", [0xc0, 0x80]))).toEqual({ ok: false, byte: 1 });
    expect(decodeText(bytes("ab", [0xed, 0xa0, 0x80]))).toEqual({ ok: false, byte: 2 });
    expect(decodeText(bytes("abc", [0xf4, 0x90, 0x80, 0x80]))).toEqual({ ok: false, byte: 3 });
    expect(decodeText(bytes("abcd", [0x80]))).toEqual({ ok: false, byte: 4 });
  });

  it("counts bytes of the file, BOM included, and reports whichever bad byte comes first", () => {
    expect(decodeText(bytes([0xef, 0xbb, 0xbf], "a", [0xff]))).toEqual({ ok: false, byte: 4 });
    expect(decodeText(bytes("a", [0x00, 0xff]))).toEqual({ ok: false, byte: 1 });
    expect(decodeText(bytes("a", [0xff, 0x00]))).toEqual({ ok: false, byte: 1 });
  });

  it("accepts multibyte characters", () => {
    expect(decodeText(bytes("caf\u00e9 \u2014 \u{1F600}"))).toEqual({
      ok: true,
      text: "caf\u00e9 \u2014 \u{1F600}",
    });
  });
});

describe("positionAt", () => {
  // T-NORM-05: reported columns count characters of the original line.
  it("T-NORM-05: counts a character outside the BMP as one column", () => {
    const source = "a\u{1F600}b";
    expect(positionAt(source, 0)).toEqual({ line: 1, col: 1 });
    expect(positionAt(source, 1)).toEqual({ line: 1, col: 2 });
    expect(positionAt(source, 3)).toEqual({ line: 1, col: 3 });
  });

  it("T-NORM-05: reads a column on the second line of a CRLF file", () => {
    const source = "ab\r\ncd\u{1F600}e\r\nf";
    expect(positionAt(source, 4)).toEqual({ line: 2, col: 1 });
    expect(positionAt(source, 5)).toEqual({ line: 2, col: 2 });
    expect(positionAt(source, 8)).toEqual({ line: 2, col: 4 });
    expect(positionAt(source, source.length - 1)).toEqual({ line: 3, col: 1 });
    // the same file after decoding gives the same line and column of the same letter
    const decoded = decodeText(bytes(source));
    expect(decoded).toEqual({ ok: true, text: "ab\ncd\u{1F600}e\nf" });
    if (decoded.ok) expect(positionAt(decoded.text, 7)).toEqual({ line: 2, col: 4 });
  });

  it("starts a line after a lone CR and counts U+2028 as an ordinary character", () => {
    expect(positionAt("a\rb", 2)).toEqual({ line: 2, col: 1 });
    expect(positionAt("a\u2028b", 2)).toEqual({ line: 1, col: 3 });
  });

  it("gives the position just past the end of the text", () => {
    expect(positionAt("ab\n", 3)).toEqual({ line: 2, col: 1 });
    expect(positionAt("", 0)).toEqual({ line: 1, col: 1 });
  });
});
