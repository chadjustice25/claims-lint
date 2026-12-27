import type { RequireWithRule } from "../rules/schema.js";
import type { Span } from "../text/types.js";
import { occurrences } from "./allow.js";
import { firstSolid, indexOf, lineRange, paraOf, quote, resolveOverlaps, segOf } from "./context.js";
import type { Checked, Finding, RuleOptions, RuleResult } from "./types.js";

// require_with (DESIGN.md 4.9).

interface Window {
  key: string;
  a: number;
  b: number;
}

export function runRequireWith(rule: RequireWithRule, t: Checked, opts: RuleOptions): RuleResult {
  const mode = rule.case ?? opts.case;
  const text = t.text;
  const ix = indexOf(t);
  const groups = rule.with.map((g) => occurrences(g, mode, text));

  const windowOf = (o: Span): Window => {
    const p = firstSolid(text, o);
    if (rule.window === "line") {
      const [r, a, b] = lineRange(ix, text.length, p);
      return { key: `l${r}`, a, b };
    }
    if (rule.window === "segment") {
      const s = segOf(ix, p);
      if (s >= 0) return { key: `s${s}`, a: ix.segStart[s] as number, b: ix.segEnd[s] as number };
    } else {
      const s = paraOf(ix, p);
      if (s >= 0) return { key: `p${s}`, a: ix.paraStart[s] as number, b: ix.paraEnd[s] as number };
    }
    // Not in any segment (only whitespace): the occurrence is its own window.
    return { key: `o${o.start}`, a: o.start, b: o.end };
  };

  // The first `when` occurrence of each window that counts.
  const chosen = new Map<string, { w: Window; o: Span }>();
  for (const o of occurrences(rule.when, mode, text)) {
    if (!opts.counts(t.lineOf(o.start))) continue;
    const w = windowOf(o);
    // Occurrences come in order of start, the longer first: the first one seen wins.
    if (!chosen.has(w.key)) chosen.set(w.key, { w, o });
  }

  const findings: Finding[] = [];
  for (const { w, o } of chosen.values()) {
    const missing: string[] = [];
    rule.with.forEach((g, gi) => {
      if (!hasWithin(groups[gi] as Span[], w.a, w.b)) {
        missing.push(g.map((x) => `"${quote(x)}"`).join(" or "));
      }
    });
    if (missing.length === 0) continue;
    findings.push({
      start: o.start,
      end: o.end,
      rule: rule.id,
      severity: rule.severity,
      reason:
        `${rule.id} "${quote(text.slice(o.start, o.end))}" without ${missing.join(" and ")}` +
        ` in the same ${rule.window}`,
    });
  }
  return { findings: resolveOverlaps(findings), allowed: [] };
}

/** Does some occurrence lie wholly in [a, b)? `list` is in order of start. */
function hasWithin(list: Span[], a: number, b: number): boolean {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((list[mid] as Span).start >= a) hi = mid;
    else lo = mid + 1;
  }
  for (let i = lo; i < list.length; i++) {
    const o = list[i] as Span;
    if (o.start >= b) return false;
    if (o.end <= b) return true;
  }
  return false;
}
