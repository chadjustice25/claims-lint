import { quote } from "../engine/context.js";
import { runRule } from "../engine/run.js";
import type { Checked } from "../engine/types.js";
import { LineIndex } from "../report/source.js";
import type { FileReport, FilterCount, FoundAllowed, FoundFinding, ScopeInfo, ScopeKind } from "../report/types.js";
import type { Defaults, Format, LineSelector, Rule } from "../rules/schema.js";
import { decodeText } from "../text/decode.js";
import { selectLines, selectorsOf, passes } from "../text/lines.js";
import { regionText } from "../text/region.js";
import type { RegionText } from "../text/region.js";
import { paragraphs } from "../text/segment.js";
import { findScope } from "../text/scope.js";
import type { ScopeMode } from "../text/scope.js";
import { words } from "../text/words.js";

// One file, from bytes to findings (DESIGN.md 4, 2, 5.7). Returns data and prints
// nothing, so `selftest` can call it with a text in place of a file.

export interface CheckConfig {
  /** The rules to run, in the order of the rules file. */
  rules: Rule[];
  defaults: Defaults;
  scope: ScopeMode;
  requireMarkers: boolean;
  /** `--split-lines`: a line break ends a segment. */
  splitLines: boolean;
}

export interface FileInput {
  /** As given on the command line; printed as it is. */
  path: string;
  format: Format;
  /** Bytes still to be decoded, or a text that already is. */
  source: Uint8Array | string;
  /** Standard input: an empty text says `stdin is empty`. */
  stdin?: boolean;
}

function selectorText(s: LineSelector): string {
  return typeof s === "string" ? s : `section "${s.section}"`;
}

function blank(path: string): FileReport {
  return {
    path,
    errors: [],
    judged: false,
    scope: null,
    segments: 0,
    words: 0,
    filters: [],
    findings: [],
    allowed: [],
    allowedCounts: [],
    index: null,
  };
}

/** The `<allow id>` of every allow entry of the rules, in the order of the rules file. */
function allowIds(rules: Rule[]): string[] {
  const out: string[] = [];
  for (const r of rules) if (r.type !== "require_with") for (const a of r.allow) out.push(a.id);
  return out;
}

export function checkFile(input: FileInput, cfg: CheckConfig): FileReport {
  const rep = blank(input.path);
  const path = input.path;

  // 1. Decode (4.1).
  let source: string;
  if (typeof input.source === "string") {
    // A text that is already decoded is judged as its bytes would be: a NUL is binary (4.1).
    const nul = input.source.indexOf("\0");
    if (nul >= 0) {
      rep.errors.push(`"${path}": not valid UTF-8 text at byte ${Buffer.byteLength(input.source.slice(0, nul), "utf8")}`);
      return rep;
    }
    source = input.source.replace(/\r\n?/g, "\n");
  } else {
    const d = decodeText(input.source);
    if (!d.ok) {
      rep.errors.push(`"${path}": not valid UTF-8 text at byte ${d.byte}`);
      return rep;
    }
    source = d.text;
  }
  if (source.trim() === "") {
    rep.errors.push(input.stdin === true ? "stdin is empty" : `"${path}": no text to check`);
    return rep;
  }

  // 2. Scope (2).
  const sc = findScope(source, { format: input.format, mode: cfg.scope, requireMarkers: cfg.requireMarkers });
  if (!sc.ok) {
    rep.errors.push(
      sc.code === "NSZ-06" ? `"${path}": no claims-lint markers found` : `"${path}":${sc.line}: ${sc.detail}`,
    );
    return rep;
  }
  let kind: ScopeKind;
  if (sc.used === "markers") kind = "markers";
  else if (cfg.scope !== "whole") kind = "whole_no_markers";
  else {
    // `--scope whole` reads the whole file; does it say so when markers are there?
    const probe = source.includes("<!--")
      ? findScope(source, { format: input.format, mode: "auto", requireMarkers: false })
      : sc;
    // A marker error in the probe means that there is marker text, and it is ignored too.
    kind = probe.ok && probe.used === "whole" ? "whole" : "whole_markers_ignored";
  }
  const fm = sc.frontMatter === undefined ? null : { first_line: sc.frontMatter.firstLine, last_line: sc.frontMatter.lastLine };
  const scope: ScopeInfo = { mode: kind, ranges: [], front_matter: kind === "markers" ? null : fm };

  const index = new LineIndex(source);
  rep.index = index;
  const filterLines = new Map<string, number>();
  for (const r of cfg.rules) if (r.lines !== undefined) filterLines.set(r.id, 0);
  const allowCount = new Map<string, number>();
  const findings: FoundFinding[] = [];
  const allowed: FoundAllowed[] = [];
  const sourceOf = (r: Rule): FoundFinding["source"] =>
    r.source.kind === "ledger_row" ? { kind: "ledger_row", row: r.source.row } : { kind: "external", ref: r.source.ref };

  // 3. Every region: flatten or map, normalise, paragraphs and words, then every rule.
  for (const region of sc.regions) {
    const empty = (a: number, b: number): void => {
      rep.errors.push(`"${path}": checked region is empty (lines ${a}-${b})`);
    };
    // A region with no lines at all is named by the two marker lines around it,
    // or by the front matter's lines.
    const whole = sc.used === "whole";
    const named = (): [number, number] =>
      whole && sc.frontMatter !== undefined
        ? [sc.frontMatter.firstLine, sc.frontMatter.lastLine]
        : [region.firstLine - 1, region.lastLine + 1];
    if (region.lastLine < region.firstLine) {
      empty(...named());
      continue;
    }
    const rt: RegionText = regionText(source, region, input.format);
    const t = rt.mapped;
    if (t.text.trim() === "") {
      empty(region.firstLine, region.lastLine);
      continue;
    }
    const ws = words(t.text);
    if (ws.length === 0) {
      rep.errors.push(`"${path}": checked region has no words (lines ${region.firstLine}-${region.lastLine})`);
      continue;
    }
    const paras = paragraphs(t, {
      format: input.format,
      newlineIsBoundary: cfg.defaults.newline_is_boundary || cfg.splitLines,
      abbreviations: cfg.defaults.abbreviations,
    });
    const checked: Checked = {
      text: t.text,
      paragraphs: paras,
      words: ws,
      ...(rt.apart.length > 0 ? { apart: rt.apart } : {}),
      lineOf: (i: number) => index.lineAt(t.at[i] as number),
    };
    scope.ranges.push({ first_line: region.firstLine, last_line: region.lastLine });
    for (const p of paras) rep.segments += p.segments.length;
    rep.words += ws.length;

    for (const rule of cfg.rules) {
      const filter = rule.lines;
      let sel: Set<number> = new Set();
      if (filter !== undefined) {
        sel = selectLines(source, region, input.format, selectorsOf(filter), rt, "skip" in filter);
        filterLines.set(rule.id, (filterLines.get(rule.id) ?? 0) + sel.size);
      }
      const r = runRule(rule, checked, {
        case: cfg.defaults.case,
        counts: (line) => passes(filter, line, sel),
      });
      const span = (start: number, end: number): { a: number; b: number } => ({
        a: t.at[start] as number,
        b: end > start ? (t.end[end - 1] as number) : (t.at[start] as number),
      });
      for (const f of r.findings) {
        const { a, b } = span(f.start, f.end);
        const p = index.position(a);
        const q = index.position(b);
        findings.push({
          rule: f.rule,
          severity: f.severity,
          line: p.line,
          col: p.col,
          end_line: q.line,
          end_col: q.col,
          reason: f.reason,
          message: rule.message,
          source: sourceOf(rule),
          offset: a,
        });
      }
      for (const x of r.allowed) {
        const { a } = span(x.start, x.end);
        const p = index.position(a);
        allowed.push({
          allow_id: x.allow,
          rule: x.rule,
          line: p.line,
          col: p.col,
          text: quote(t.text.slice(x.start, x.end)),
        });
        allowCount.set(x.allow, (allowCount.get(x.allow) ?? 0) + 1);
      }
    }
  }

  // 4. Order across rules (4.12): line, column, rule ID; then the rest, so equal runs are equal.
  const byPlace = (
    x: { line: number; col: number; rule: string },
    y: { line: number; col: number; rule: string },
  ): number => x.line - y.line || x.col - y.col || (x.rule < y.rule ? -1 : x.rule > y.rule ? 1 : 0);
  findings.sort(
    (x, y) => byPlace(x, y) || x.end_line - y.end_line || x.end_col - y.end_col || (x.reason < y.reason ? -1 : x.reason > y.reason ? 1 : 0),
  );
  allowed.sort(
    (x, y) => byPlace(x, y) || (x.allow_id < y.allow_id ? -1 : x.allow_id > y.allow_id ? 1 : 0),
  );

  rep.judged = scope.ranges.length > 0;
  rep.scope = rep.judged ? scope : null;
  rep.filters = cfg.rules.flatMap((r): FilterCount[] => {
    const f = r.lines;
    if (f === undefined) return [];
    const n = "only" in f ? "only" : "skip";
    return [{ rule: r.id, text: `${n} ${selectorsOf(f).map(selectorText).join(", ")}`, lines: filterLines.get(r.id) ?? 0 }];
  });
  rep.findings = findings;
  rep.allowed = allowed;
  // In the order of the rules file. An id the rules do not list (a fault elsewhere) still
  // counts, at the end, so that the entries always add up to `allowed: <n>`.
  const order = allowIds(cfg.rules);
  const seen = new Set(order);
  for (const id of allowCount.keys()) if (!seen.has(id)) order.push(id);
  rep.allowedCounts = order.flatMap((id) => {
    const n = allowCount.get(id) ?? 0;
    return n > 0 ? [{ allow_id: id, count: n }] : [];
  });
  return rep;
}
