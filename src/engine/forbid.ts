import type { ForbidRule } from "../rules/schema.js";
import type { Span } from "../text/types.js";
import { AllowSet, occurrences, termKey } from "./allow.js";
import { indexOf, quote, resolveOverlaps } from "./context.js";
import { nearHits } from "./near.js";
import type { Allowed, Checked, Finding, RuleOptions, RuleResult } from "./types.js";

// forbid (DESIGN.md 4.8).

export function runForbid(rule: ForbidRule, t: Checked, opts: RuleOptions): RuleResult {
  const mode = rule.case ?? opts.case;
  const text = t.text;
  const ix = indexOf(t);
  const nearKeys = (rule.near?.terms ?? []).map((n) => termKey(n, mode));
  const allow = new AllowSet(rule.allow, mode, text, nearKeys);

  // Near occurrences inside an allow match are absent.
  const lists: Span[][] = (rule.near?.terms ?? []).map((n) =>
    occurrences([n], mode, text).filter((o) => !allow.any(o)),
  );

  const findings: Finding[] = [];
  const allowed: Allowed[] = [];
  for (const a of occurrences(rule.terms, mode, text)) {
    if (!opts.counts(t.lineOf(a.start))) continue;
    const quoted = quote(text.slice(a.start, a.end));
    const near = rule.near;
    if (near === undefined) {
      const by = allow.first(a);
      if (by === undefined) {
        findings.push({
          start: a.start,
          end: a.end,
          rule: rule.id,
          severity: rule.severity,
          reason: `${rule.id} forbidden term "${quoted}"`,
        });
      } else {
        allowed.push({ start: a.start, end: a.end, rule: rule.id, allow: by });
      }
      continue;
    }
    const hits = nearHits(lists, a, ix, text, t.words, near.words, (j) => allow.maskedFor(a, j));
    const hit = hits[0];
    if (hit !== undefined) {
      findings.push({
        start: a.start,
        end: a.end,
        rule: rule.id,
        severity: rule.severity,
        reason:
          `${rule.id} "${quoted}" near "${quote(text.slice(hit.span.start, hit.span.end))}"` +
          ` (distance ${hit.distance}, limit ${near.words})`,
      });
      continue;
    }
    const by = allow.first(a);
    if (by !== undefined) allowed.push({ start: a.start, end: a.end, rule: rule.id, allow: by });
  }
  return { findings: resolveOverlaps(findings), allowed: resolveOverlaps(allowed) };
}
