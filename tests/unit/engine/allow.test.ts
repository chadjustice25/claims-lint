import { describe, expect, it } from "vitest";
import { allowEntry, at, ceiling, forbid, run } from "./rules.js";

// DESIGN.md 3.

const jd4 = (extra: { case?: "sensitive" | "insensitive" } = {}) =>
  forbid({
    id: "JD-004",
    terms: ["fluent", "bilingual", "native"],
    near: { terms: ["Spanish"], words: 6 },
    allow: [allowEntry("JD-004-A1", ["native English speaker"], ["Spanish"])],
    ...extra,
  });

describe("T-ALLOW-01: a permitted phrase masks the forbidden word inside it", () => {
  it("passes, and the masked occurrence is counted", () => {
    const text = "Native English speaker with conversational Spanish.";
    expect(run(jd4(), text)).toEqual({
      findings: [],
      allowed: [{ ...at(text, "Native"), rule: "JD-004", allow: "JD-004-A1" }],
    });
  });
  it("without the exception the same text fails", () => {
    const r = forbid({ id: "JD-004", terms: ["native"], near: { terms: ["Spanish"], words: 6 } });
    expect(run(r, "Native English speaker with conversational Spanish.").findings).toHaveLength(1);
  });
  it("a forbid rule without near masks the occurrence outright", () => {
    const r = forbid({ terms: ["waterproof"], allow: [allowEntry("XX-001-A1", ["not waterproof"])] });
    const text = "Splash resistant (IP54), not waterproof.";
    expect(run(r, text)).toEqual({
      findings: [],
      allowed: [{ ...at(text, "waterproof"), rule: "XX-001", allow: "XX-001-A1" }],
    });
  });
});

describe("T-ALLOW-02: laundering still fails (T-ADV-06)", () => {
  it("Fluent Spanish; native English speaker.", () => {
    const text = "Fluent Spanish; native English speaker.";
    expect(run(jd4(), text)).toEqual({
      findings: [
        { ...at(text, "Fluent"), rule: "JD-004", severity: "error", reason: 'JD-004 "Fluent" near "Spanish" (distance 0, limit 6)' },
      ],
      allowed: [{ ...at(text, "native"), rule: "JD-004", allow: "JD-004-A1" }],
    });
  });
  it("Native English speaker, fluent in Spanish.", () => {
    const text = "Native English speaker, fluent in Spanish.";
    expect(run(jd4(), text)).toEqual({
      findings: [
        { ...at(text, "fluent"), rule: "JD-004", severity: "error", reason: 'JD-004 "fluent" near "Spanish" (distance 1, limit 6)' },
      ],
      allowed: [{ ...at(text, "Native"), rule: "JD-004", allow: "JD-004-A1" }],
    });
  });
  it("a masked first occurrence does not hide the second (WL-003)", () => {
    const r = forbid({ id: "WL-003", terms: ["waterproof"], allow: [allowEntry("WL-003-A1", ["not waterproof"])] });
    const text = "Not waterproof? It is waterproof enough.";
    expect(run(r, text)).toEqual({
      findings: [{ ...at(text, "waterproof", 1), rule: "WL-003", severity: "error", reason: 'WL-003 forbidden term "waterproof"' }],
      allowed: [{ ...at(text, "waterproof", 0), rule: "WL-003", allow: "WL-003-A1" }],
    });
  });
});

describe("T-ALLOW-03: an allow that overlaps a term only partly masks nothing", () => {
  const rule = forbid({ terms: ["Native English"], allow: [allowEntry("XX-001-A1", ["English speaker"])] });
  it("the term still fires and nothing is counted", () => {
    const text = "Native English speaker.";
    expect(run(rule, text)).toEqual({
      findings: [{ ...at(text, "Native English"), rule: "XX-001", severity: "error", reason: 'XX-001 forbidden term "Native English"' }],
      allowed: [],
    });
  });
  it("an allow that starts before, or ends after, the term by one character does not cover it", () => {
    const r = forbid({ terms: ["bc"], allow: [allowEntry("XX-001-A1", ["a bc"]), allowEntry("XX-001-A2", ["bc d"])] });
    expect(run(r, "a bc d").allowed).toEqual([{ start: 2, end: 4, rule: "XX-001", allow: "XX-001-A1" }]);
    const r2 = forbid({ terms: ["bc"], allow: [allowEntry("XX-001-A1", ["abc"])] });
    expect(run(r2, "abc bc").findings).toHaveLength(1);
  });
  it("an allow of exactly the term's own span masks it", () => {
    const r = forbid({ terms: ["bad"], allow: [allowEntry("XX-001-A1", ["bad"])] });
    expect(run(r, "bad").allowed).toEqual([{ start: 0, end: 3, rule: "XX-001", allow: "XX-001-A1" }]);
  });
});

describe("T-ALLOW-04: every masked occurrence is counted once", () => {
  it("for the first entry whose match covers it", () => {
    const r = forbid({
      terms: ["native"],
      allow: [
        allowEntry("XX-001-A1", ["native speaker"]),
        allowEntry("XX-001-A2", ["a native speaker of"]),
        allowEntry("XX-001-A3", ["native"]),
      ],
    });
    const text = "A native speaker of x. Native speaker. Native.";
    expect(run(r, text)).toEqual({
      findings: [],
      allowed: [
        { ...at(text, "native"), rule: "XX-001", allow: "XX-001-A1" },
        { ...at(text, "Native", 0), rule: "XX-001", allow: "XX-001-A1" },
        { ...at(text, "Native", 1), rule: "XX-001", allow: "XX-001-A3" },
      ].sort((a, b) => a.start - b.start),
    });
  });
  it("not when it still gives a finding through against", () => {
    const r = forbid({
      terms: ["native"],
      near: { terms: ["Spanish", "French"], words: 6 },
      allow: [allowEntry("XX-001-A1", ["native English speaker"], ["Spanish"])],
    });
    const r1 = run(r, "Native English speaker, Spanish and French.");
    expect(r1.findings.map((f) => f.reason)).toEqual(['XX-001 "Native" near "French" (distance 4, limit 6)']);
    expect(r1.allowed).toEqual([]);
  });
  it("not when its line is left out of the filter", () => {
    const r = forbid({ terms: ["native"], allow: [allowEntry("XX-001-A1", ["native speaker"])] });
    const text = "native speaker\nnative speaker";
    const out = run(r, text, "txt", { counts: (l) => l === 2 });
    expect(out.findings).toEqual([]);
    expect(out.allowed).toEqual([{ ...at(text, "native", 1), rule: "XX-001", allow: "XX-001-A1" }]);
  });
  it("a masked occurrence with no near term beside it is counted, and is no finding", () => {
    const text = "Native English speaker.";
    expect(run(jd4(), text).allowed).toEqual([{ ...at(text, "Native"), rule: "JD-004", allow: "JD-004-A1" }]);
  });
  it("a masked near term is counted: no pass without a count", () => {
    const f = forbid({
      terms: ["fluent"],
      near: { terms: ["Spanish"], words: 6 },
      allow: [allowEntry("XX-001-A1", ["Spanish class"])],
    });
    const text = "Fluent in Spanish class.";
    expect(run(f, text)).toEqual({
      findings: [],
      allowed: [{ ...at(text, "Spanish"), rule: "XX-001", allow: "XX-001-A1" }],
    });
    expect(run(f, text, "txt", { counts: () => false }).allowed).toEqual([]);
    const c = ceiling({
      nouns: ["engineers"],
      max: 5,
      near: { terms: ["mentored"], words: 5 },
      allow: [allowEntry("XX-003-A1", ["was mentored by"])],
    });
    const t2 = "I was mentored by 9 engineers.";
    expect(run(c, t2)).toEqual({
      findings: [],
      allowed: [{ ...at(t2, "mentored"), rule: "XX-003", allow: "XX-003-A1" }],
    });
  });
  it("a masked occurrence that still gives a finding is not counted, on a ceiling too", () => {
    const r = ceiling({
      nouns: ["hours"],
      max: 12,
      near: { terms: ["battery", "runtime"], words: 5 },
      allow: [allowEntry("XX-003-A1", ["hours of use"], ["battery"])],
    });
    expect(run(r, "Runtime 13 hours of use.").allowed).toEqual([]);
    expect(run(r, "Battery 13 hours of use.").allowed).toHaveLength(1);
  });
  it("a masked occurrence of a ceiling noun is counted", () => {
    const r = ceiling({ nouns: ["hours"], max: 12, allow: [allowEntry("XX-003-A1", ["hours of use"])] });
    const text = "Battery 13 hours of use.";
    expect(run(r, text)).toEqual({
      findings: [],
      allowed: [{ ...at(text, "hours"), rule: "XX-003", allow: "XX-003-A1" }],
    });
  });
});

describe("T-ALLOW-05: allow follows the rule's case", () => {
  const text = "Native English speaker, fluent in Spanish.";
  it("a case-insensitive rule masks whatever the case", () => {
    const r = forbid({
      terms: ["native"],
      near: { terms: ["Spanish"], words: 6 },
      allow: [allowEntry("XX-001-A1", ["NATIVE english SPEAKER"], ["spanish"])],
    });
    expect(run(r, text)).toEqual({ findings: [], allowed: [{ ...at(text, "Native"), rule: "XX-001", allow: "XX-001-A1" }] });
  });
  it("a case-sensitive rule masks only the same spelling", () => {
    const mk = (allowTerm: string, against: string) =>
      forbid({
        terms: ["Native"],
        near: { terms: ["Spanish"], words: 6 },
        allow: [allowEntry("XX-001-A1", [allowTerm], [against])],
        case: "sensitive",
      });
    expect(run(mk("Native English speaker", "Spanish"), text).findings).toEqual([]);
    expect(run(mk("native English speaker", "Spanish"), text).findings).toHaveLength(1);
    // `against` is compared the same way: a difference in case names no near term.
    expect(run(mk("Native English speaker", "spanish"), text).findings).toHaveLength(1);
  });
  it("the default case applies when the rule sets none", () => {
    const r = forbid({ terms: ["Native"], allow: [allowEntry("XX-001-A1", ["native speaker"])] });
    expect(run(r, "Native speaker", "txt", { case: "sensitive" }).findings).toHaveLength(1);
    expect(run(r, "Native speaker").findings).toEqual([]);
  });
});

describe("T-ALLOW-06: against narrows an exception to the neighbour that made it necessary", () => {
  const rule = (against?: string[]) =>
    forbid({
      terms: ["native"],
      near: { terms: ["Spanish", "French"], words: 6 },
      allow: [allowEntry("XX-001-A1", ["native English speaker"], against)],
    });
  it("another near term still fires on the masked anchor", () => {
    const text = "Native English speaker with Spanish and French.";
    expect(run(rule(["Spanish"]), text)).toEqual({
      findings: [
        { ...at(text, "Native"), rule: "XX-001", severity: "error", reason: 'XX-001 "Native" near "French" (distance 5, limit 6)' },
      ],
      allowed: [],
    });
  });
  it("only the named neighbour: the anchor passes", () => {
    const text = "Native English speaker with Spanish.";
    expect(run(rule(["Spanish"]), text)).toEqual({
      findings: [],
      allowed: [{ ...at(text, "Native"), rule: "XX-001", allow: "XX-001-A1" }],
    });
  });
  it("without against, every near term is covered", () => {
    expect(run(rule(), "Native English speaker with Spanish and French.").findings).toEqual([]);
  });
  it("against may name several near terms", () => {
    expect(run(rule(["spanish", "FRENCH"]), "Native English speaker with Spanish and French.").findings).toEqual([]);
  });
  it("a near occurrence inside an allow match is absent, whatever against says", () => {
    const r = forbid({
      terms: ["fluent"],
      near: { terms: ["Spanish"], words: 6 },
      allow: [allowEntry("XX-001-A1", ["Spanish class"])],
    });
    expect(run(r, "Fluent in Spanish class.").findings).toEqual([]);
    expect(run(r, "Fluent in Spanish class, Spanish.").findings).toHaveLength(1);
  });
  it("on a ceiling rule against is judged per pair of number and near term", () => {
    const r = ceiling({
      nouns: ["hours"],
      max: 12,
      gap: 2,
      near: { terms: ["battery", "runtime"], words: 5 },
      allow: [allowEntry("XX-003-A1", ["hours of use"], ["battery"])],
    });
    // Paired with `battery`, the noun is masked: nothing is counted.
    expect(run(r, "Battery 13 hours of use.").findings).toEqual([]);
    // Paired with `runtime`, the same noun counts.
    const text = "Runtime 13 hours of use.";
    expect(run(r, text).findings.map((f) => f.reason)).toEqual(['XX-003 13 exceeds ceiling 12 in "13 hours"']);
    // Both beside it: the unmasked pair is enough.
    expect(run(r, "Battery runtime 13 hours of use.").findings).toHaveLength(1);
  });
  it("the first unmasked noun after a masked one is the one that counts", () => {
    const r = ceiling({ nouns: ["hours"], max: 12, gap: 2, allow: [allowEntry("XX-003-A1", ["13 hours"])] });
    const text = "Battery 13 hours hours.";
    expect(run(r, text)).toEqual({
      findings: [
        { start: 8, end: 22, rule: "XX-003", severity: "error", reason: 'XX-003 13 exceeds ceiling 12 in "13 hours hours"' },
      ],
      allowed: [{ ...at(text, "hours"), rule: "XX-003", allow: "XX-003-A1" }],
    });
  });
});

describe("T-ALLOW-04: permitted phrases inside and over each other", () => {
  it("a short permitted phrase inside a longer one does not end the longer one's cover", () => {
    const r = forbid({
      terms: ["expert"],
      allow: [allowEntry("XX-001-A1", ["reviewed by an outside expert", "by an"])],
    });
    expect(run(r, "It was reviewed by an outside expert.")).toEqual({
      findings: [],
      allowed: [{ ...at("It was reviewed by an outside expert.", "expert"), rule: "XX-001", allow: "XX-001-A1" }],
    });
  });
  // DESIGN.md 3.3 (B-F16): occurrences that overlap are counted each.
  it("overlapping masked occurrences are counted each, the longer first", () => {
    const t = "A world class team player award.";
    const r = forbid({
      terms: ["world class", "world class team"],
      allow: [allowEntry("XX-001-A1", ["world class team player award"])],
    });
    expect(run(r, t).allowed).toEqual([
      { ...at(t, "world class team"), rule: "XX-001", allow: "XX-001-A1" },
      { ...at(t, "world class"), rule: "XX-001", allow: "XX-001-A1" },
    ]);
  });
});
