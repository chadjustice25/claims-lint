import { describe, expect, it } from "vitest";
import type { Rule } from "../../../src/rules/schema.js";
import { EXAMPLE_FILES, judge, loadExample } from "./pipeline.js";

// The adversarial cases of DESIGN.md 8.2 that the engine's functions can judge
// (the others need the command line), run on the example rules.

const files = EXAMPLE_FILES.map((f) => loadExample(f));
function rule(id: string): { rules: (typeof files)[number]; rule: Rule } {
  for (const f of files) {
    const r = f.rules.find((x) => x.id === id);
    if (r !== undefined) return { rules: f, rule: r };
  }
  throw new Error(`no rule ${id}`);
}
function reasons(id: string, text: string, format: "txt" | "md" = "txt"): string[] {
  const { rules, rule: r } = rule(id);
  return judge(rules, r, text, format).findings.map((f) => f.reason);
}

describe("T-ADV-01 and T-ADV-02: hidden characters and Markdown inside a term", () => {
  const normal = 'JD-001 forbidden term "single-handedly"';
  it("a soft hyphen, a non-breaking hyphen, full-width letters, a bidi control", () => {
    expect(reasons("JD-001", "I single\u00AD-handedly rebuilt it.")).toEqual([normal]);
    expect(reasons("JD-001", "best\u2011in\u2011class")).toEqual(['JD-001 forbidden term "best-in-class"']);
    expect(reasons("JD-001", "\uFF57\uFF4F\uFF52\uFF4C\uFF44-class")).toEqual(['JD-001 forbidden term "world-class"']);
    expect(reasons("JD-001", "world\u202E-class")).toEqual(['JD-001 forbidden term "world-class"']);
  });
  it("Markdown: emphasis, a URL, entities", () => {
    expect(reasons("JD-001", "**single**-handedly", "md")).toEqual([normal]);
    expect(reasons("JD-001", "[our team](https://example.com/world-class)", "md")).toEqual(['JD-001 forbidden term "world-class"']);
    expect(reasons("JD-001", "best&#8209;in&#8209;class", "md")).toEqual(['JD-001 forbidden term "best-in-class"']);
    expect(reasons("JD-001", "single&shy;-handedly", "md")).toEqual([normal]);
    // Without the Markdown format the emphasis stays in the text (the trap of 4.1).
    expect(reasons("JD-001", "**single**-handedly")).toEqual([]);
  });
});

describe("T-ADV-03: a hard wrap through a claim", () => {
  it("best-in-\\nclass", () => {
    // The quoted text is the matched text with its whitespace collapsed: the line break shows as a space.
    expect(reasons("JD-001", "best-in-\nclass")).toEqual(['JD-001 forbidden term "best-in- class"']);
  });
  it("Mentored nine\\nengineers, where a line break is a space", () => {
    expect(reasons("JD-003", "Mentored nine\nengineers", "md")).toEqual(['JD-003 9 exceeds ceiling 5 in "nine engineers"']);
  });
});

describe("T-ADV-04: an abbreviation used to break a window", () => {
  it("fails at distance 2; the control passes", () => {
    expect(reasons("JD-004", "Fluent, e.g. in Spanish.")).toEqual(['JD-004 "Fluent" near "Spanish" (distance 2, limit 6)']);
    expect(reasons("JD-004", "I am fluent in Python. My Spanish is conversational.")).toEqual([]);
  });
});

describe("T-ADV-12: case and boundary edges", () => {
  it("WORLD-CLASS fails, world-classy passes", () => {
    expect(reasons("JD-001", "WORLD-CLASS")).toEqual(['JD-001 forbidden term "WORLD-CLASS"']);
    expect(reasons("JD-001", "world-classy")).toEqual([]);
  });
  it("Director-level fails; directors passes (case-sensitive, and boundary)", () => {
    expect(reasons("JD-007", "Director-level")).toEqual(['JD-007 forbidden term "Director"']);
    expect(reasons("JD-007", "directors")).toEqual([]);
    expect(reasons("JD-007", "Directors")).toEqual([]);
    expect(reasons("JD-007", "director")).toEqual([]);
  });
});
