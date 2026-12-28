import type { ForbidRule } from "../rules/schema.js";
import type { Span } from "../text/types.js";
import { AllowSet, countMasked, occurrences, termKey } from "./allow.js";
import { indexOf, quote, resolveOverlaps } from "./context.js";
import { NearList, nearHits } from "./near.js";
import type { Checked, Finding, RuleOptions, RuleResult } from "./types.js";

// forbid (DESIGN.md 4.8).

export function runForbid(rule: ForbidRule, t: Checked, opts: RuleOptions): RuleResult {
  const mode = rule.case ?? opts.case;
  const text = t.text;
  const ix = indexOf(t);
  const nearKeys = (rule.near?.terms ?? []).map((n) => termKey(n, mode));
  const allow = new AllowSet(rule.allow, mode, text, nearKeys);

  // A near occurrence inside an allow match is absent for its own term when the entry's
  // `against` lists that term (DESIGN.md 3.2).
  const nears = (rule.near?.terms ?? []).map((n) => occurrences([n], mode, text));
  const lists = nears.map((l, j) => new NearList(l.filter((o) => !allow.maskedFor(o, j)), text, ix));

  const findings: Finding[] = [];
  const reported: Span[] = [];
  const anchors = occurrences(rule.terms, mode, text);
  for (const a of anchors) {
    if (!opts.counts(t.lineOf(a.start))) continue;
    const quoted = quote(text.slice(a.start, a.end));
    const near = rule.near;
    if (near === undefined) {
      if (allow.any(a)) continue;
      findings.push({
        start: a.start,
        end: a.end,
        rule: rule.id,
        severity: rule.severity,
        reason: `${rule.id} forbidden term "${quoted}"`,
      });
      continue;
    }
    const hits = nearHits(lists, a, ix, text, t.words, near.words, (j) => allow.maskedFor(a, j));
    const hit = hits[0];
    if (hit === undefined) continue;
    reported.push(a);
    findings.push({
      start: a.start,
      end: a.end,
      rule: rule.id,
      severity: rule.severity,
      reason:
        `${rule.id} "${quoted}" near "${quote(text.slice(hit.span.start, hit.span.end))}"` +
        ` (distance ${hit.distance}, limit ${near.words})`,
    });
  }
  return {
    findings: resolveOverlaps(findings),
    allowed: countMasked(rule.id, allow, anchors, nears, reported, t, opts),
  };
}
