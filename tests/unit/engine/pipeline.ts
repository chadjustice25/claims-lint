import { loadRulesFile } from "../../../src/rules/load.js";
import { validateRules } from "../../../src/rules/validate.js";
import type { Format, Rule, RulesFile } from "../../../src/rules/schema.js";
import { runRule } from "../../../src/engine/run.js";
import type { Checked, RuleResult } from "../../../src/engine/types.js";
import { selectLines, selectorsOf, passes } from "../../../src/text/lines.js";
import { flatten } from "../../../src/text/markdown.js";
import { mapped, normalize } from "../../../src/text/normalize.js";
import { paragraphs } from "../../../src/text/segment.js";
import { findScope, splitLines } from "../../../src/text/scope.js";
import type { Region } from "../../../src/text/scope.js";
import type { MappedText } from "../../../src/text/types.js";
import { words } from "../../../src/text/words.js";

// The pipeline of DESIGN.md 6.1 steps 1 to 4 for one text, built from the
// functions of work orders 014 and 015, for the engine's tests.

export interface Piece {
  region: Region;
  checked: Checked;
}

export interface PipelineOptions {
  newlineIsBoundary?: boolean;
  abbreviations?: string[];
}

function slice(m: MappedText, a: number, b: number): MappedText {
  return { text: m.text.slice(a, b), at: m.at.slice(a, b), end: m.end.slice(a, b) };
}

export function pieces(source: string, format: Format, o: PipelineOptions = {}): Piece[] {
  const sc = findScope(source, { format, mode: "whole", requireMarkers: false });
  if (!sc.ok) throw new Error(`scope: ${JSON.stringify(sc)}`);
  const lines = splitLines(source);
  const starts = lines.map((l) => l.start);
  const lineAt = (off: number): number => {
    let lo = 0;
    let hi = starts.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((starts[mid] as number) <= off) lo = mid + 1;
      else hi = mid;
    }
    return Math.max(1, lo);
  };
  const out: Piece[] = [];
  const all = format === "txt" ? mapped(source) : undefined;
  for (const region of sc.regions) {
    const m = all !== undefined ? slice(all, region.start, region.end) : flatten(source, region);
    const t = normalize(m);
    const paras = paragraphs(t, {
      format,
      newlineIsBoundary: o.newlineIsBoundary ?? false,
      abbreviations: o.abbreviations ?? [],
    });
    out.push({
      region,
      checked: {
        text: t.text,
        paragraphs: paras,
        words: words(t.text),
        lineOf: (i: number) => lineAt(t.at[i] as number),
      },
    });
  }
  return out;
}

/** Run one rule over a whole text as `check` would: every region, the rule's line filter. */
export function judge(
  rules: RulesFile,
  rule: Rule,
  source: string,
  format: Format = "txt",
  o: PipelineOptions = {},
): { findings: RuleResult["findings"]; allowed: RuleResult["allowed"]; texts: string[] } {
  const findings: RuleResult["findings"] = [];
  const allowed: RuleResult["allowed"] = [];
  const texts: string[] = [];
  for (const p of pieces(source, format, {
    newlineIsBoundary: rules.defaults.newline_is_boundary,
    abbreviations: rules.defaults.abbreviations,
    ...o,
  })) {
    const sel = rule.lines !== undefined ? selectLines(source, p.region, format, selectorsOf(rule.lines)) : new Set<number>();
    const r = runRule(rule, p.checked, {
      case: rules.defaults.case,
      counts: (line) => passes(rule.lines, line, sel),
    });
    findings.push(...r.findings);
    allowed.push(...r.allowed);
    texts.push(p.checked.text);
  }
  return { findings, allowed, texts };
}

export const EXAMPLE_FILES = ["examples/jane-doe/rules.yaml", "examples/wrenfield-aq/rules.yaml"];

export function loadExample(path: string): RulesFile {
  const loaded = loadRulesFile(path);
  if (!loaded.ok) throw new Error(`load ${path}: ${JSON.stringify(loaded.errors)}`);
  const v = validateRules(loaded);
  if (!v.ok) throw new Error(`validate ${path}: ${JSON.stringify(v.errors)}`);
  return v.rules;
}

/** A plain text as a Checked, one region, for tests that do not need the whole pipeline. */
export function checkedOf(source: string, format: Format = "txt", o: PipelineOptions = {}): Checked {
  const p = pieces(source, format, o)[0];
  if (p === undefined) throw new Error("no region");
  return p.checked;
}
