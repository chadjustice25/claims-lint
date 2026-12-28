import type { RequireWithRule } from "../rules/schema.js";
import type { Span } from "../text/types.js";
import { occurrences } from "./allow.js";
import { firstSolid, indexOf, lineRange, paraOf, quote, segOf } from "./context.js";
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
  const apart = t.apart ?? [];

  /** The block that stands apart and holds pos, if any. */
  const blockAt = (pos: number): number => {
    let lo = 0;
    let hi = apart.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((apart[mid] as Span).start <= pos) lo = mid + 1;
      else hi = mid;
    }
    const i = lo - 1;
    return i >= 0 && pos < (apart[i] as Span).end ? i : -1;
  };

  const windowAt = (p: number, o: Span): Window => {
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

  /** The window of an occurrence. The address and the title of a link belong to the window
   *  in which the link stands (DESIGN.md 4.9): then `a` and `b` are the block's. */
  const windowOf = (o: Span): { w: Window; a: number; b: number } => {
    const p = firstSolid(text, o);
    const k = blockAt(p);
    if (k < 0) {
      const w = windowAt(p, o);
      return { w, a: w.a, b: w.b };
    }
    const block = apart[k] as { start: number; end: number; link: number };
    const w = windowAt(block.link, o);
    return { w, a: block.start, b: block.end };
  };

  // The first `when` occurrence of each window that counts.
  const chosen = new Map<string, Span>();
  for (const o of occurrences(rule.when, mode, text)) {
    if (!opts.counts(t.lineOf(o.start))) continue;
    const { w } = windowOf(o);
    // Occurrences come in order of start, the longer first: the first one seen wins.
    if (!chosen.has(w.key)) chosen.set(w.key, o);
  }

  // The windows that hold a `with` occurrence wholly, for each group.
  const have = groups.map((list) => {
    const keys = new Set<string>();
    for (const o of list) {
      const { w, a, b } = windowOf(o);
      if (o.start >= a && o.end <= b) keys.add(w.key);
    }
    return keys;
  });

  // One finding for each failing window, though their spans overlap (DESIGN.md 4.9, 4.12).
  const findings: Finding[] = [];
  for (const [key, o] of chosen) {
    const missing: string[] = [];
    rule.with.forEach((g, gi) => {
      if (!(have[gi] as Set<string>).has(key)) missing.push(g.map((x) => `"${quote(x)}"`).join(" or "));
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
  findings.sort((x, y) => x.start - y.start || y.end - x.end);
  return { findings, allowed: [] };
}
