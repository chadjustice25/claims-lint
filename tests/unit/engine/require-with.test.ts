import { describe, expect, it } from "vitest";
import { checkedOf, judge } from "./pipeline.js";
import { at, fileOf, requireWith, run } from "./rules.js";

// DESIGN.md 4.9.

describe("T-REQ-01: each window kind", () => {
  const text = "Larkspur Analytics, Data Engineer.\nContract via Quillon Talent.\n\nLarkspur again; Quillon Talent here. Larkspur alone.";
  const mk = (window: "line" | "segment" | "paragraph") =>
    requireWith({ id: "JD-002", when: ["Larkspur"], with: [["Quillon Talent"]], window });
  const f = (start: number, end: number, w: string) => ({
    start, end, rule: "JD-002", severity: "error" as const,
    reason: `JD-002 "Larkspur" without "Quillon Talent" in the same ${w}`,
  });

  it("line: the source line holds both", () => {
    const l = at(text, "Larkspur", 0);
    // Line 1 lacks the vendor; the vendor on line 2 does not help. Line 4 has it, in both its sentences.
    expect(run(mk("line"), text)).toEqual({ findings: [f(l.start, l.end, "line")], allowed: [] });
  });
  it("segment: the sentence holds both", () => {
    const r = run(mk("segment"), text);
    expect(r.findings.map((x) => text.slice(x.start, x.end))).toEqual(["Larkspur", "Larkspur"]);
    expect(r.findings.map((x) => x.start)).toEqual([at(text, "Larkspur", 0).start, at(text, "Larkspur", 2).start]);
    expect(r.findings.every((x) => x.reason === 'JD-002 "Larkspur" without "Quillon Talent" in the same segment')).toBe(true);
    // "Larkspur again; Quillon Talent here." is one segment and has both.
  });
  it("paragraph: the paragraph holds both", () => {
    // Paragraph 1 is two lines and holds the vendor; paragraph 2 holds it too.
    expect(run(mk("paragraph"), text)).toEqual({ findings: [], allowed: [] });
    const t2 = "Larkspur Analytics.\n\nQuillon Talent placed me.";
    expect(run(mk("paragraph"), t2).findings).toEqual([f(0, 8, "paragraph")]);
  });
  it("a Markdown table row is one source line", () => {
    const md = "| Employer | Vendor |\n|---|---|\n| Larkspur | Quillon Talent |\n| Larkspur | none |\n";
    const r = run(mk("line"), md, "md");
    // The cells of a row are one source line: the vendor in the other cell satisfies the first row only.
    const flat = checkedOf(md, "md").text;
    expect(r.findings).toEqual([
      {
        start: flat.lastIndexOf("Larkspur"),
        end: flat.lastIndexOf("Larkspur") + 8,
        rule: "JD-002",
        severity: "error",
        reason: 'JD-002 "Larkspur" without "Quillon Talent" in the same line',
      },
    ]);
  });
});

describe("T-REQ-02: two groups", () => {
  const rule = requireWith({
    id: "XX-002",
    when: ["Larkspur"],
    with: [["Quillon Talent", "QT"], ["contract"]],
    window: "line",
  });
  it("names each unsatisfied group, 'or' inside a group and 'and' between groups", () => {
    const text = "Larkspur header";
    expect(run(rule, text).findings).toEqual([
      { start: 0, end: 8, rule: "XX-002", severity: "error", reason: 'XX-002 "Larkspur" without "Quillon Talent" or "QT" and "contract" in the same line' },
    ]);
  });
  it("names only the groups that are missing", () => {
    expect(run(rule, "Larkspur QT").findings.map((f) => f.reason)).toEqual([
      'XX-002 "Larkspur" without "contract" in the same line',
    ]);
    expect(run(rule, "Larkspur contract").findings.map((f) => f.reason)).toEqual([
      'XX-002 "Larkspur" without "Quillon Talent" or "QT" in the same line',
    ]);
  });
  it("every group satisfied: no finding; any term satisfies its group", () => {
    expect(run(rule, "Larkspur QT contract")).toEqual({ findings: [], allowed: [] });
    expect(run(rule, "contract Quillon Talent Larkspur")).toEqual({ findings: [], allowed: [] });
  });
  it("the example of the specification", () => {
    const r = requireWith({ id: "JD-002", when: ["Larkspur"], with: [["Quillon Talent"], ["contract"]], window: "line" });
    expect(run(r, "Larkspur Analytics, Data Engineer").findings.map((f) => f.reason)).toEqual([
      'JD-002 "Larkspur" without "Quillon Talent" and "contract" in the same line',
    ]);
  });
  it("a with term has to lie wholly in the window", () => {
    const r = requireWith({ id: "XX-002", when: ["Larkspur"], with: [["Quillon Talent"]], window: "line" });
    // The vendor's name breaks across a line: it lies in neither line.
    expect(run(r, "Larkspur Quillon\nTalent.").findings).toHaveLength(1);
    const p = requireWith({ id: "XX-002", when: ["Larkspur"], with: [["Quillon Talent"]], window: "paragraph" });
    expect(run(p, "Larkspur Quillon\nTalent.").findings).toEqual([]);
  });
  it("quotes the rule's terms, whitespace collapsed and cut at 60", () => {
    const long = "w".repeat(61);
    const r = requireWith({ id: "XX-002", when: ["Larkspur"], with: [[long], ["a  b"]], window: "line" });
    expect(run(r, "Larkspur").findings.map((f) => f.reason)).toEqual([
      `XX-002 "Larkspur" without "${"w".repeat(57)}..." and "a b" in the same line`,
    ]);
  });
});

describe("T-REQ-03: one finding per failing window", () => {
  const rule = requireWith({ id: "XX-002", when: ["UL"], with: [["pending"]], window: "segment" });
  it("several when occurrences in a window: the first, at its own place", () => {
    const text = "UL listed and UL certified. UL pending.";
    expect(run(rule, text)).toEqual({
      findings: [
        { ...at(text, "UL", 0), rule: "XX-002", severity: "error", reason: 'XX-002 "UL" without "pending" in the same segment' },
      ],
      allowed: [],
    });
  });
  it("each failing window gets one", () => {
    const text = "UL one. UL two. UL pending.";
    expect(run(rule, text).findings.map((f) => f.start)).toEqual([0, 8]);
  });
  it("the longest when term wins when two start together", () => {
    const r = requireWith({ id: "XX-002", when: ["UL", "UL listed"], with: [["pending"]], window: "segment" });
    const text = "UL listed here.";
    expect(run(r, text).findings.map((f) => text.slice(f.start, f.end))).toEqual(["UL listed"]);
  });
  it("an earlier counting occurrence is the one reported, whatever the term order", () => {
    const r = requireWith({ id: "XX-002", when: ["beta", "alpha"], with: [["x"]], window: "paragraph" });
    const text = "alpha then beta";
    expect(run(r, text).findings.map((f) => text.slice(f.start, f.end))).toEqual(["alpha"]);
  });
  it("a window with no when occurrence is not a failure", () => {
    expect(run(rule, "Nothing here. Pending, even.")).toEqual({ findings: [], allowed: [] });
  });
  it("the qualifier in the next segment does not satisfy a segment window (WL-004)", () => {
    expect(run(rule, "UL listed. Certification pending.").findings).toHaveLength(1);
    expect(run(rule, "Pending: UL certification.").findings).toEqual([]);
  });
  it("overlapping when matches in different windows are still one finding for the overlap (4.12)", () => {
    const r = requireWith({ id: "XX-002", when: ["a\nb"], with: [["zzz"]], window: "line" });
    // The match spans two source lines; it starts in the first and is reported there once.
    expect(run(r, "a\nb").findings).toHaveLength(1);
  });
});

describe("T-REQ-04: a with term on a filtered-out line still counts", () => {
  const rule = requireWith({
    id: "JD-002",
    when: ["Larkspur"],
    with: [["Quillon Talent"]],
    window: "paragraph",
    lines: { only: ["dated"] },
  });
  const file = fileOf(rule);
  it("only the dated line's when occurrence counts; the vendor on an undated line satisfies the window", () => {
    const text = "Larkspur Analytics, Data Engineer, 05/2019 - 03/2023\nPlaced by Quillon Talent.";
    expect(judge(file, rule, text).findings).toEqual([]);
  });
  it("a when occurrence on a line the filter leaves out is not judged", () => {
    const text = "I rebuilt the stack at Larkspur Analytics.\nLarkspur Analytics, Data Engineer, 05/2019 - 03/2023";
    const r = judge(file, rule, text);
    expect(r.findings).toEqual([
      {
        ...at(text, "Larkspur", 1),
        rule: "JD-002",
        severity: "error",
        reason: 'JD-002 "Larkspur" without "Quillon Talent" in the same paragraph',
      },
    ]);
  });
  it("a window whose only when occurrences are filtered out gives nothing", () => {
    expect(judge(file, rule, "I rebuilt the stack at Larkspur Analytics.").findings).toEqual([]);
  });
});

describe("T-REQ-05: a term outside the window fails (T-ADV-07)", () => {
  const rule = requireWith({
    id: "JD-002",
    when: ["Larkspur"],
    with: [["Quillon Talent"]],
    window: "line",
    lines: { only: ["dated"] },
  });
  const file = fileOf(rule);
  const resume = [
    "Jane Doe",
    "Summary",
    "Data engineer placed by Quillon Talent.",
    "Experience",
    "Larkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023",
    "- Rebuilt reporting, with Quillon Talent as the vendor.",
    "- Mentored three engineers.",
  ].join("\n");
  it("the vendor in a bullet below and in the summary does not satisfy the header line", () => {
    const r = judge(file, rule, resume);
    expect(r.findings).toEqual([
      {
        ...at(resume, "Larkspur"),
        rule: "JD-002",
        severity: "error",
        reason: 'JD-002 "Larkspur" without "Quillon Talent" in the same line',
      },
    ]);
  });
  it("a paragraph window on the same file would pass: that is why the rule says line", () => {
    const p = requireWith({ id: "JD-002", when: ["Larkspur"], with: [["Quillon Talent"]], window: "paragraph", lines: { only: ["dated"] } });
    expect(judge(fileOf(p), p, resume).findings).toEqual([]);
  });
  it("the vendor on the header line passes", () => {
    const ok = resume.replace("Larkspur Analytics,", "Larkspur Analytics (Quillon Talent),");
    expect(judge(file, rule, ok).findings).toEqual([]);
  });
  it("a file with no blank lines at all: lines are still the window", () => {
    const text = "Larkspur Analytics 05/2019 - 03/2023\nQuillon Talent\nLarkspur Analytics 05/2018 - 03/2019 Quillon Talent";
    const r = judge(file, rule, text);
    expect(r.findings.map((f) => f.start)).toEqual([0]);
  });
});

describe("require_with and a link's address", () => {
  // The address of a link stands apart from its sentence (DESIGN.md 4.3): `Checked.apart` says where,
  // and the address belongs to the window in which its link stands (DESIGN.md 4.9).
  const vendor = (window: "line" | "segment" | "paragraph") =>
    requireWith({ id: "JD-002", when: ["Larkspur"], with: [["contract"]], window });
  it("a `with` term in a link's address counts only in the window of that link, never in a sentence beside it", () => {
    for (const [window, src] of [
      ["segment", "Larkspur worked [here](https://example.com/contract). Larkspur also.\n"],
      ["line", "Larkspur [site](https://example.com/contract)\nLarkspur again\n"],
      ["paragraph", "Larkspur [site](https://example.com/contract)\n\nLarkspur again\n"],
    ] as const) {
      const r = vendor(window);
      const out = judge(fileOf(r), r, src, "md");
      expect(out.findings, window).toHaveLength(1);
      expect(out.findings[0]?.start, window).toBe((out.texts[0] as string).lastIndexOf("Larkspur"));
    }
  });
});
