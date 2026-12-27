import { describe, expect, it } from "vitest";
import { flatten } from "../../../src/text/markdown.js";
import { mapped, normalize } from "../../../src/text/normalize.js";
import { paragraphs } from "../../../src/text/segment.js";
import { findScope } from "../../../src/text/scope.js";
import { aparts, diffs, flat, flatD, problems, seen, whole } from "./mdhelp.js";

const B = ""; // the piece of a character the flattening adds

/** The offset in the source of the first character of the flattened text that starts `word`. */
function where(src: string, word: string): [number | undefined, number] {
  const m = flat(src);
  return [m.at[m.text.indexOf(word)], src.indexOf(word)];
}

describe("T-MD-01: inline text nodes join with no separator", () => {
  it("reads **single**-handedly as single-handedly", () => {
    const src = "**single**-handedly";
    const m = flat(src);
    expect(m.text).toBe("single-handedly");
    expect(diffs(src, m)).toEqual([]);
    expect(m.at[0]).toBe(2);
    expect(m.at[6]).toBe(10);
    expect(m.end[14]).toBe(src.length);
  });

  it("joins emphasis, strong and underscores inside a word", () => {
    const src = "un*believ*able _very_ __much__";
    expect(flat(src).text).toBe("unbelievable very much");
    expect(where(src, "able")).toEqual([10, 10]);
  });
});

describe("T-MD-02: a link is its text, and its address and title stand apart", () => {
  it("reads a link as its text, and puts its address after the sentences with the true offsets", () => {
    const src = "See [the Acme page](https://acme.example/path?a=1&amp;b=2) now.";
    const f = flatD(src);
    const sentence = "See the Acme page now.";
    expect(f.mapped.text).toBe(`${sentence}\n\nhttps://acme.example/path?a=1&b=2`);
    expect(f.apart).toEqual([{ start: sentence.length + 2, end: f.mapped.text.length, link: 4 }]);
    expect(diffs(src, f.mapped)).toEqual([
      ["\n", B],
      ["\n", B],
      ["&", "&amp;"],
    ]);
    expect(problems(f.mapped, whole(src), f.apart)).toEqual([]);
    expect(where(src, "https")).toEqual([src.indexOf("https"), src.indexOf("https")]);
    // The sentence is in order, and so is the block; the block starts before the sentence ends.
    expect(f.mapped.at[sentence.length + 2]).toBe(src.indexOf("https"));
    expect(f.mapped.at[sentence.length - 1]).toBeGreaterThan(src.indexOf("https"));
  });

  it("puts a link title and an image title in the blocks, in the order of the source", () => {
    const src = '[text](https://x.example "Best title") ![alt *pic*](p.png "Pic title")';
    const f = flatD(src);
    expect(f.mapped.text).toBe("text alt pic\n\nhttps://x.example Best title\n\nPic title");
    expect(f.apart.map((a) => f.mapped.text.slice(a.start, a.end))).toEqual(["https://x.example Best title", "Pic title"]);
    expect(f.apart.map((a) => a.link)).toEqual([0, 5]);
    expect(diffs(src, f.mapped)).toEqual([
      ["\n", B],
      ["\n", B],
      [" ", B],
      ["\n", B],
      ["\n", B],
    ]);
    expect(problems(f.mapped, whole(src), f.apart)).toEqual([]);
    expect(where(src, "Best")).toEqual([src.indexOf("Best"), src.indexOf("Best")]);
    expect(where(src, "Pic title")).toEqual([src.indexOf("Pic title"), src.indexOf("Pic title")]);
  });

  it("writes a link whose text is its own URL, formatted or not, once", () => {
    for (const src of [
      "<https://example.com/a>",
      "[https://example.com/a](https://example.com/a)",
      "[**https://example.com/a**](https://example.com/a)",
    ]) {
      const f = flatD(src);
      expect(f.mapped.text).toBe("https://example.com/a");
      expect(f.apart).toEqual([]);
    }
    expect(flat("<me@example.org>").text).toBe("me@example.org");
    // A title still follows, apart.
    const t = flatD('[https://e.example](https://e.example "Title")');
    expect(t.mapped.text).toBe("https://e.example\n\nTitle");
    expect(t.apart).toEqual([{ start: 19, end: 24, link: 0 }]);
  });

  it("writes a reference link as its text, and each definition as a block holding url and title", () => {
    const src = "Read [the guide][g] and [g] too.\n\n[g]: https://guide.example/x 'Guide title'\n";
    const m = flat(src);
    expect(m.text).toBe("Read the guide and g too.\n\nhttps://guide.example/x Guide title");
    expect(diffs(src, m)).toEqual([
      ["\n", B],
      ["\n", B],
      [" ", B],
    ]);
    expect(where(src, "Guide title")).toEqual([src.indexOf("Guide title"), src.indexOf("Guide title")]);
    expect(where(src, "https")).toEqual([src.indexOf("https"), src.indexOf("https")]);
  });

  it("does not check the URL of an image, and keeps its alt text", () => {
    const src = "![A logo](forbidden.example/logo.png)\n\n![ref alt][i]\n\n[i]: forbidden.example/i.png";
    const m = flat(src);
    expect(m.text).toBe("A logo\n\nref alt\n\nforbidden.example/i.png");
    expect(diffs(src, m)).toEqual([
      ["\n", B],
      ["\n", B],
      ["\n", B],
      ["\n", B],
    ]);
  });

  it("writes a link with an empty text and an empty destination sensibly", () => {
    const empty = flatD("[](https://e.example)");
    expect(empty.mapped.text).toBe("https://e.example");
    expect(empty.apart).toEqual([{ start: 0, end: 17, link: 0 }]);
    expect(flat("[text]()").text).toBe("text");
    expect(flat('[text](<> "t")').text).toBe("text\n\nt");
  });
});

describe("T-MD-03: entities", () => {
  it("decodes an entity and maps it to the whole of the entity", () => {
    const src = "a &mdash; b &#8212; c &#x2014; d &amp; e &copy; f";
    const m = flat(src);
    expect(m.text).toBe("a \u2014 b \u2014 c \u2014 d & e \u00a9 f");
    expect(diffs(src, m)).toEqual([
      ["\u2014", "&mdash;"],
      ["\u2014", "&#8212;"],
      ["\u2014", "&#x2014;"],
      ["&", "&amp;"],
      ["\u00a9", "&copy;"],
    ]);
  });

  it("leaves an unknown entity as written, and decodes a null character reference", () => {
    const src = "&bogus; &#0; &amp &";
    const m = flat(src);
    expect(m.text).toBe("&bogus; \ufffd &amp &");
    expect(diffs(src, m)).toEqual([["\ufffd", "&#0;"]]);
  });

  it("maps an entity of two characters to the entity for both", () => {
    const src = "x &NotEqualTilde; y";
    const m = flat(src);
    expect(m.text).toBe("x \u2242\u0338 y");
    expect(diffs(src, m)).toEqual([
      ["\u2242", "&NotEqualTilde;"],
      ["\u0338", "&NotEqualTilde;"],
    ]);
  });

  it("decodes entities in an HTML block, in a link title and in a URL", () => {
    const src = '<p>R&amp;D &lt;3</p>\n\n[a](http://u/?x=1&amp;y=2 "R&amp;D")';
    const m = flat(src);
    expect(m.text).toBe("R&D <3\n\na\n\nhttp://u/?x=1&y=2 R&D");
    expect(diffs(src, m)).toEqual([
      ["&", "&amp;"],
      ["<", "&lt;"],
      ["\n", B],
      ["\n", B],
      ["\n", B],
      ["\n", B],
      ["&", "&amp;"],
      [" ", B],
      ["&", "&amp;"],
    ]);
  });

  it("T-NORM-07 (Markdown half): a soft hyphen from &shy; or &#8203; is deleted by normalisation", () => {
    const src = "a&shy;b &#8203;c&#x200B;d";
    const m = flat(src);
    expect(m.text).toBe("a\u00adb \u200bc\u200bd");
    const n = normalize(m);
    expect(n.text).toBe("ab cd");
    expect(n.at).toEqual([0, 6, 7, 15, 24]);
    expect(n.end).toEqual([1, 7, 8, 16, 25]);
  });
});

describe("T-MD-04: HTML tags and comments", () => {
  it("removes inline tags and keeps the text between them", () => {
    const src = 'Say <b>bold</b>, <a href="x>y">link</a><br/>and <span\n class="q">mo</span>re.';
    const m = flat(src);
    expect(m.text).toBe("Say bold, link and more.");
    expect(diffs(src, m)).toEqual([[" ", "<br/>"]]);
  });

  it("reads <br> as a space, so it neither joins two words nor ends a paragraph", () => {
    expect(flat("nine<br>engineers").text).toBe("nine engineers");
    expect(flat("nine<BR />\nengineers").text).toBe("nine \nengineers");
    expect(flat("| a |\n|---|\n| nine<br>engineers |").text).toBe("a\n\nnine engineers");
  });

  it("starts a new block at an HTML block, whatever its first tag", () => {
    expect(flat("one\n\n<my-tag>\ntwo\n</my-tag>").text).toBe("one\n\n\ntwo\n");
  });

  it("maps a definition's URL to the URL, not to a label that looks like it", () => {
    const src = '[my http]: http://e.com "http"';
    const m = flat(src);
    expect(m.text).toBe("http://e.com http");
    expect(m.at[0]).toBe(11);
    expect(m.at[13]).toBe(src.lastIndexOf("http"));
  });

  it("starts a new block at a block tag, in either case, and at no other tag", () => {
    expect(flat("<p>world-class</p><P>team</P>").text).toBe("world-class\n\nteam");
    expect(flat("<ul><li>Fluent</li><li>Spanish</li></ul>").text).toBe("Fluent\n\nSpanish");
    expect(flat("<table><tr><td>12</td><td>engineers</td></tr></table>").text).toBe("12\n\nengineers");
    expect(flat("<div><b>single</b>-<i>hand</i>edly <preview>x</preview></div>").text).toBe("single-handedly x");
  });

  it("removes a block's tags and a comment whole, even across lines, keeping the text", () => {
    const src = "<div>\n<p>Hello &amp; <i>world</i></p>\n</div>\n\n<!--\nhidden claim\n-->\n\nAfter <!-- inline\nhidden --> text";
    const m = flat(src);
    expect(m.text).toBe("\n\n\nHello & world\n\n\n\n\nAfter  text");
    expect(diffs(src, m)).toEqual([
      ["\n", B],
      ["\n", B],
      ["&", "&amp;"],
      ["\n", B],
      ["\n", B],
      ["\n", B],
      ["\n", B],
    ]);
    expect(where(src, "world")).toEqual([src.indexOf("world"), src.indexOf("world")]);
    expect(where(src, "After")).toEqual([src.indexOf("After"), src.indexOf("After")]);
  });

  it("keeps the text of an HTML block inside a quote, at the right offsets", () => {
    const src = "> <div>\n> hi &amp; <b>x</b>\n> </div>";
    const m = flat(src);
    expect(m.text).toBe("\nhi & x\n");
    expect(diffs(src, m)).toEqual([["&", "&amp;"]]);
    expect(where(src, "hi")).toEqual([src.indexOf("hi"), src.indexOf("hi")]);
    expect(m.at[m.text.indexOf("x")]).toBe(src.indexOf("x</b>"));
  });

  it("removes declarations, processing instructions and CDATA", () => {
    expect(flat("<!DOCTYPE html>\n<?php echo 1; ?>\n<![CDATA[hidden]]>\ntext\n").text).toBe("text");
  });

  it("reads a `<` that opens no tag as text, and an unclosed comment opener as text", () => {
    const src = "a < b and 1<2 and <3> and <b and <!-- never closed";
    const m = flat(src);
    expect(m.text).toBe(src);
    expect(diffs(src, m)).toEqual([]);
    const block = "<div>\ntext <!-- never closed\nmore text\n</div>";
    expect(flat(block).text).toBe("\ntext <!-- never closed\nmore text\n");
  });
});

describe("T-MD-05: blocks are separated by a blank line", () => {
  it("separates paragraphs, headings, list items, quotes and table cells", () => {
    const src = "# Title\n\nPara one\nwraps.\n\n- item a\n  continues\n- item b\n\n> quoted\n\n1. first\n\n| h1 | h2 |\n|---|---|\n| c1 | c2 |\n";
    const m = flat(src);
    expect(m.text).toBe(
      "Title\n\nPara one\nwraps.\n\nitem a\ncontinues\n\nitem b\n\nquoted\n\nfirst\n\nh1\n\nh2\n\nc1\n\nc2",
    );
    // Each separator is two characters mapped to an empty range at the end of the text before it.
    const sep = m.text.indexOf("\n\n");
    expect(m.at[sep]).toBe(src.indexOf("Title") + 5);
    expect(m.end[sep + 1]).toBe(src.indexOf("Title") + 5);
    expect(diffs(src, m).filter(([, p]) => p !== B)).toEqual([]);
  });

  it("separates what follows a table, a code block and a definition too", () => {
    const m = flat("a\n\n```\nb\n```\n\nc\n\n[d]: e\n\nf");
    expect(m.text).toBe("a\n\nb\n\nc\n\ne\n\nf");
  });

  it("writes nothing for a thematic break, and no blank line for an empty block", () => {
    expect(flat("a\n\n---\n\nb\n\n<!-- c -->\n\nd").text).toBe("a\n\nb\n\nd");
  });

  it("keeps a soft or hard line break inside a paragraph, without the quote mark or indentation", () => {
    const src = "> a\n> hard\n> wrap  \nbr\n\n- x\n  y\\\n  z\n";
    const m = flat(src);
    expect(m.text).toBe("a\nhard\nwrap\nbr\n\nx\ny\nz");
    expect(diffs(src, m)).toEqual([
      ["\n", "  \n"],
      ["\n", B],
      ["\n", B],
      ["\n", "\\\n"],
    ]);
    expect(where(src, "hard")).toEqual([src.indexOf("hard"), src.indexOf("hard")]);
    expect(where(src, "wrap")).toEqual([src.indexOf("wrap"), src.indexOf("wrap")]);
    expect(where(src, "y")).toEqual([src.indexOf("y"), src.indexOf("y")]);
    expect(where(src, "z")).toEqual([src.indexOf("z"), src.indexOf("z")]);
  });

  it("maps nested quotes and lists to the characters after their markers", () => {
    const src = "> > deep &amp; down\n> > two\n>\n> back\n";
    const m = flat(src);
    expect(m.text).toBe("deep & down\ntwo\n\nback");
    expect(diffs(src, m)).toEqual([
      ["&", "&amp;"],
      ["\n", B],
      ["\n", B],
    ]);
    expect(where(src, "two")).toEqual([src.indexOf("two"), src.indexOf("two")]);
    expect(where(src, "back")).toEqual([src.indexOf("back"), src.indexOf("back")]);
  });

  it("maps a setext heading and a closed ATX heading", () => {
    const src = "Setext *one*\nmore\n=====\n\n## Hash ##\n";
    const m = flat(src);
    expect(m.text).toBe("Setext one\nmore\n\nHash");
    expect(where(src, "more")).toEqual([src.indexOf("more"), src.indexOf("more")]);
    expect(where(src, "Hash")).toEqual([src.indexOf("Hash"), src.indexOf("Hash")]);
  });

  it("maps a backslash escape to both characters, and \\| in a table cell", () => {
    const src = "\\*not em\\* and \\# and \\\\\n\n| a \\| b | c |\n|---|---|\n| d | e |";
    const m = flat(src);
    expect(m.text).toBe("*not em* and # and \\\n\na | b\n\nc\n\nd\n\ne");
    expect(diffs(src, m)).toEqual([
      ["*", "\\*"],
      ["*", "\\*"],
      ["#", "\\#"],
      ["\\", "\\\\"],
      ["\n", B],
      ["\n", B],
      ["|", "\\|"],
      ["\n", B],
      ["\n", B],
      ["\n", B],
      ["\n", B],
      ["\n", B],
      ["\n", B],
    ]);
  });
});

describe("T-MD-06: front matter is excluded", () => {
  it("flattens only the region findScope returns", () => {
    const src = "---\ntitle: Forbidden claim\n---\nBody *text*.\n";
    const r = findScope(src, { format: "md", mode: "auto", requireMarkers: false });
    if (!r.ok) throw new Error("scope");
    const region = r.regions[0];
    if (region === undefined) throw new Error("no region");
    const m = flatten(src, region);
    expect(m.text).toBe("Body text.");
    expect(m.at[0]).toBe(src.indexOf("Body"));
    expect(problems(m, region)).toEqual([]);
  });

  it("parses each region on its own: text outside it cannot change how it reads", () => {
    const src = "```\n<!-- claims-lint: begin -->\n";
    const region = { start: src.indexOf("\n") + 1, end: src.length, firstLine: 2, lastLine: 2 };
    expect(flatten(src, region).text).toBe("");
    const quoted = "> quote\n\nafter\n";
    const r2 = { start: quoted.indexOf("after"), end: quoted.length - 1, firstLine: 3, lastLine: 3 };
    expect(flatten(quoted, r2).text).toBe("after");
    const open = "  <div>\nbody\n";
    const r3 = { start: 8, end: 12, firstLine: 2, lastLine: 2 };
    expect(flatten(open, r3)).toEqual({ text: "body", at: [8, 9, 10, 11], end: [9, 10, 11, 12] });
  });

  it("drops a marker line in whole scope as a comment", () => {
    const src = "Before\n<!-- claims-lint: begin -->\nInside\n<!-- claims-lint: end -->\nAfter\n";
    const m = flatten(src, whole(src.slice(0, -1)));
    expect(m.text).toBe("Before\n\nInside\n\nAfter");
  });
});

describe("T-MD-07: code is checked as text", () => {
  it("checks inline code, without its backticks", () => {
    const src = "Use `guaranteed` and ``a`b`` and ` x `.";
    const m = flat(src);
    expect(m.text).toBe("Use guaranteed and a`b and x.");
    expect(diffs(src, m)).toEqual([]);
    expect(where(src, "guaranteed")).toEqual([src.indexOf("guaranteed"), src.indexOf("guaranteed")]);
    expect(where(src, "a`b")).toEqual([src.indexOf("a`b"), src.indexOf("a`b")]);
  });

  it("checks fenced code, without the fences or the info string", () => {
    const src = "```js secret info\nlet best = 1;\n  indented()\n```\n\n~~~\ntilde\n~~~";
    const m = flat(src);
    expect(m.text).toBe("let best = 1;\n  indented()\n\ntilde");
    expect(diffs(src, m)).toEqual([
      ["\n", B],
      ["\n", B],
    ]);
    expect(where(src, "let")).toEqual([src.indexOf("let"), src.indexOf("let")]);
    expect(where(src, "tilde")).toEqual([src.indexOf("tilde"), src.indexOf("tilde")]);
    expect(m.text.includes("secret")).toBe(false);
  });

  it("checks indented code and fenced code inside a quote or a list item", () => {
    const src = "para\n\n    first line\n\n      second\n\n> ```\n> in quote\n> ```\n\n- item\n\n  ```\n  in list\n  ```\n";
    const m = flat(src);
    expect(m.text).toBe("para\n\nfirst line\n\n  second\n\nin quote\n\nitem\n\nin list");
    expect(where(src, "first")).toEqual([src.indexOf("first"), src.indexOf("first")]);
    expect(where(src, "second")).toEqual([src.indexOf("second"), src.indexOf("second")]);
    expect(where(src, "in quote")).toEqual([src.indexOf("in quote"), src.indexOf("in quote")]);
    expect(where(src, "in list")).toEqual([src.indexOf("in list"), src.indexOf("in list")]);
  });

  it("keeps the source-only characters of an unclosed fence out and an empty fence empty", () => {
    expect(flat("```\nabc").text).toBe("abc");
    expect(flat("```\n```\n\nx").text).toBe("x");
  });
});

describe("T-SEG-06: every table cell is a segment and paragraph boundary", () => {
  it("makes each cell its own paragraph", () => {
    const src = "| Head one | Head two. Two |\n|---|---|\n| cell a | cell b |\n";
    const m = flat(src);
    expect(m.text).toBe("Head one\n\nHead two. Two\n\ncell a\n\ncell b");
    const ps = paragraphs(normalize(m), { format: "md", newlineIsBoundary: false, abbreviations: [] });
    expect(ps).toEqual([
      { start: 0, end: 8, segments: [{ start: 0, end: 8 }] },
      {
        start: 10,
        end: 23,
        segments: [
          { start: 10, end: 19 },
          { start: 20, end: 23 },
        ],
      },
      { start: 25, end: 31, segments: [{ start: 25, end: 31 }] },
      { start: 33, end: 39, segments: [{ start: 33, end: 39 }] },
    ]);
  });
});
