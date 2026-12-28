import { readFileSync } from "node:fs";
import { parseDocument } from "yaml";
import { AllowSet, occurrences, termKey } from "../engine/allow.js";
import { decimalString } from "../engine/ceiling.js";
import { mapped, normalize } from "../text/normalize.js";
import type { LoadResult } from "./load.js";
import {
  ALLOWED_KEYS,
  BARE_UPPER_BOUNDS,
  CASE_MODES,
  DEFAULT_HASH_COLUMNS,
  DEFAULT_KEY_COLUMN,
  EXPECTS,
  FORMATS,
  HASH_PREFIX,
  LIMIT_PATTERN,
  RULE_ID_PATTERN,
  RULE_TYPES,
  SCHEMA_ID,
  SELECTOR_WORDS,
  SEVERITIES,
  SOURCE_KINDS,
  STATUSES,
  WINDOWS,
} from "./schema.js";
import type {
  AllowEntry,
  Approved,
  CaseMode,
  Defaults,
  Fixtures,
  KnownLimit,
  Ledger,
  LineSelector,
  LinesFilter,
  MustFailFixture,
  MustPassFixture,
  Near,
  Rule,
  RulesFile,
  Severity,
  Source,
  Window,
} from "./schema.js";

// Rules validation (DESIGN.md 1.7). Takes the loader's output and returns a
// typed rules file, or every error with its V-code, line and exact message.
// V18 needs the text functions: it is looked for after the shape checks, in each
// rule that has no other error, and only when `defaults` has none.

export interface ValidationError {
  code: string;
  line: number;
  message: string;
}

export type ValidateResult =
  | {
      ok: true;
      rules: RulesFile;
      counts: { approved: number; candidate: number; retired: number };
    }
  | { ok: false; errors: ValidationError[] };

export function formatError(path: string, error: ValidationError): string {
  return `${path}:${error.line}: ${error.message}`;
}

type Obj = Record<string, unknown>;

interface M {
  obj: Obj;
  path: string;
  line: number;
}

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function has(o: Obj, k: string): boolean {
  return Object.prototype.hasOwnProperty.call(o, k);
}

function show(v: unknown): string {
  if (typeof v === "string") return v;
  if (v === undefined) return "";
  if (typeof v === "object" && v !== null) return JSON.stringify(v);
  return String(v);
}

function isNonBlank(v: unknown): v is string {
  return typeof v === "string" && v.trim() !== "";
}

// A non-empty list of non-blank strings, each listed once (DESIGN.md 1.7).
function validHashColumns(v: unknown): v is string[] {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    v.every(isNonBlank) &&
    new Set(v).size === v.length
  );
}

function validDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m === null) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // Date.UTC reads years 0 to 99 as 1900 to 1999; setUTCFullYear does not.
  const t = new Date(0);
  t.setUTCFullYear(y, mo - 1, d);
  return (
    t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d
  );
}

// Equality under Unicode simple case folding (DESIGN.md 4.5). The text pipeline
// in milestone M1 replaces this. A regular expression with the i and u flags
// compares by simple case folding, so each pair of code points is identical or
// matches one anchored to the other; full folding (ß to ss) does not apply.
function foldEqual(a: string, b: string): boolean {
  const x = Array.from(a);
  const y = Array.from(b);
  if (x.length !== y.length) return false;
  return x.every((c, i) => {
    const d = y[i] as string;
    if (c === d) return true;
    const hex = (c.codePointAt(0) as number).toString(16);
    return new RegExp(`^\\u{${hex}}$`, "iu").test(d);
  });
}

function oneOf<T extends string>(list: readonly T[], v: unknown): v is T {
  return typeof v === "string" && (list as readonly string[]).includes(v);
}

function must<T>(v: T | undefined): T {
  if (v === undefined) throw new Error("internal: validated value missing");
  return v;
}

/** Does the entry's match in its own fixture cover an occurrence of one of the rule's own
 *  terms (anchor, `near` or `nouns`)? The fixture is read as an allow fixture is: `txt`,
 *  normalised, with the rule's case setting. */
function masksSomething(rule: Exclude<Rule, { type: "require_with" }>, entry: AllowEntry, defCase: CaseMode): boolean {
  const mode = rule.case ?? defCase;
  const text = normalize(mapped(entry.fixture)).text;
  const own = [...(rule.type === "forbid" ? rule.terms : rule.nouns), ...(rule.near?.terms ?? [])];
  const nearKeys = (rule.near?.terms ?? []).map((t) => termKey(t, mode));
  const set = new AllowSet([entry], mode, text, nearKeys);
  return occurrences(own, mode, text).some((span) => set.any(span));
}

/** An exact decimal in its plainest form (no `+`, no leading zeros, no trailing zeros after the
 *  point), from the text of a YAML number: `5`, `0.50`, `1e3`, `0x10`. Undefined for any other text. */
function plainDecimal(source: string): string | undefined {
  const t = source.trim();
  let digits: string;
  let exp = 0;
  if (/^0[xo][0-9a-f]+$/iu.test(t)) {
    digits = BigInt(t.toLowerCase()).toString();
  } else {
    const m = /^\+?(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/u.exec(t);
    if (m === null || (m[1] === "" && (m[2] ?? "") === "")) return undefined;
    const frac = m[2] ?? "";
    digits = (m[1] as string) + frac;
    exp = (m[3] === undefined ? 0 : parseInt(m[3], 10)) - frac.length;
  }
  if (exp > 400) return undefined;
  let whole: string;
  let fraction = "";
  if (exp >= 0) {
    whole = digits + "0".repeat(exp);
  } else if (-exp >= digits.length) {
    whole = "0";
    fraction = "0".repeat(-exp - digits.length) + digits;
  } else {
    whole = digits.slice(0, digits.length + exp);
    fraction = digits.slice(digits.length + exp);
  }
  whole = whole.replace(/^0+(?=\d)/u, "");
  fraction = fraction.replace(/0+$/u, "");
  return fraction === "" ? whole : `${whole}.${fraction}`;
}

/** The text of each rule's `max`, as the file writes it, by rule index; undefined when the file
 *  cannot be read again. The loader keeps only the number, and a number can be rounded. */
function maxSources(path: string): Map<number, string> | undefined {
  try {
    const text = readFileSync(path, "utf8").replace(/^\uFEFF/u, "").replace(/\r\n?/gu, "\n");
    const doc = parseDocument(text, { version: "1.2", schema: "core", uniqueKeys: false });
    const out = new Map<number, string>();
    for (let i = 0; ; i++) {
      if (!doc.hasIn(["rules", i])) break;
      const node = doc.getIn(["rules", i, "max"], true) as { source?: unknown } | null | undefined;
      if (node !== null && node !== undefined && typeof node.source === "string") out.set(i, node.source);
    }
    return out;
  } catch {
    return undefined;
  }
}

/** Is the number read from the file exactly the number in it (DESIGN.md 1.7, V14)? A number that
 *  was rounded when it was read, such as `9007199254740995`, is not. */
function readExactly(source: string | undefined, value: number): boolean {
  if (source === undefined) return true;
  const written = plainDecimal(source);
  return written === undefined || written === plainDecimal(decimalString(value));
}

export function validateRules(
  loaded: Extract<LoadResult, { ok: true }>,
): ValidateResult {
  const { nodes, keyLines } = loaded;
  const nonString = new Map<string, { name: string; line: number }[]>();
  for (const k of loaded.nonStringKeys) {
    const list = nonString.get(k.parent) ?? [];
    list.push(k);
    nonString.set(k.parent, list);
  }
  const errors: ValidationError[] = [];
  let sources: Map<number, string> | undefined;

  const add = (code: string, line: number, message: string): void => {
    errors.push({ code, line, message });
  };
  const join = (p: string, k: string): string => (p === "" ? k : `${p}.${k}`);
  const valueLine = (path: string, fallback: number): number =>
    nodes.get(path)?.line ?? fallback;
  const keyLine = (path: string, fallback: number): number =>
    keyLines.get(path) ?? fallback;

  // Reports unknown keys (V02) and `regex` (V05, DESIGN.md 0.2).
  const checkKeys = (m: M, allowed: readonly string[], label: string): void => {
    for (const k of Object.keys(m.obj)) {
      const line = keyLine(join(m.path, k), m.line);
      if (k === "regex") {
        add("V05", line, `${label}: "regex" must be a non-empty list of terms`);
      } else if (!allowed.includes(k)) {
        add("V02", line, `unknown key "${k}" in ${label}`);
      }
    }
    for (const k of nonString.get(m.path) ?? []) {
      add("V02", k.line, `unknown key "${k.name}" in ${label}`);
    }
  };

  const invalid = (label: string, field: string, value: unknown, line: number): void => {
    add("V03", line, `${label}: invalid ${field} "${show(value)}"`);
  };

  // A required or optional enum field. Returns the value when valid.
  const enumField = <T extends string>(
    m: M,
    key: string,
    list: readonly T[],
    label: string,
    required: boolean,
  ): T | undefined => {
    if (!has(m.obj, key)) {
      if (required) invalid(label, key, "", m.line);
      return undefined;
    }
    const v = m.obj[key];
    if (oneOf(list, v)) return v;
    invalid(label, key, v, valueLine(join(m.path, key), m.line));
    return undefined;
  };

  const stringField = (
    m: M,
    key: string,
    label: string,
    required: boolean,
  ): string | undefined => {
    if (!has(m.obj, key)) {
      if (required) invalid(label, key, "", m.line);
      return undefined;
    }
    const v = m.obj[key];
    if (isNonBlank(v)) return v;
    invalid(label, key, v, valueLine(join(m.path, key), m.line));
    return undefined;
  };

  // Integer in [min, max], else V14. Returns undefined when absent or bad.
  const intField = (
    m: M,
    key: string,
    label: string,
    min: number,
    max: number,
  ): number | undefined => {
    if (!has(m.obj, key)) return undefined;
    const v = m.obj[key];
    if (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max) {
      return v;
    }
    add("V14", valueLine(join(m.path, key), m.line), `${label}: ${key} out of range`);
    return undefined;
  };

  // A non-empty list of non-blank strings (V05 for the list, V06 per term).
  const termList = (
    value: unknown,
    path: string,
    fallbackLine: number,
    label: string,
    field: string,
    present: boolean,
  ): string[] | undefined => {
    const line = valueLine(path, fallbackLine);
    const notList = (): undefined => {
      add("V05", present ? line : fallbackLine, `${label}: "${field}" must be a non-empty list of terms`);
      return undefined;
    };
    if (!present || !Array.isArray(value) || value.length === 0) return notList();
    const out: string[] = [];
    let ok = true;
    value.forEach((t, i) => {
      const tl = valueLine(`${path}[${i}]`, line);
      if (typeof t !== "string") {
        add("V05", tl, `${label}: "${field}" must be a non-empty list of terms`);
        ok = false;
      } else if (t.trim() === "") {
        add("V06", tl, `${label}: pattern "${t}" can match empty text`);
        ok = false;
      } else {
        out.push(t);
      }
    });
    return ok ? out : undefined;
  };

  const termsAt = (m: M, key: string, label: string, field = key): string[] | undefined =>
    termList(m.obj[key], join(m.path, key), m.line, label, field, has(m.obj, key));

  const nearAt = (m: M, label: string, defaultWords: number): Near | undefined => {
    if (!has(m.obj, "near")) return undefined;
    const path = join(m.path, "near");
    const v = m.obj["near"];
    const line = valueLine(path, m.line);
    if (!isObj(v)) {
      invalid(label, "near", v, line);
      return undefined;
    }
    const nm: M = { obj: v, path, line };
    checkKeys(nm, ALLOWED_KEYS.near, label);
    const terms = termsAt(nm, "terms", label, "near.terms");
    const hasWords = has(v, "words");
    const words = intField(nm, "words", label, 1, 50);
    if (terms === undefined || (hasWords && words === undefined)) return undefined;
    return { terms, words: words ?? defaultWords };
  };

  const approvedAt = (m: M, label: string, status: string | undefined): Approved | undefined => {
    if (!has(m.obj, "approved")) {
      if (status === "approved") {
        add("V10", m.line, `${label}: approved rule lacks "approved"`);
      }
      return undefined;
    }
    const path = join(m.path, "approved");
    const v = m.obj["approved"];
    const line = valueLine(path, m.line);
    if (!isObj(v)) {
      add("V10", line, `${label}: approved rule lacks "approved"`);
      return undefined;
    }
    const am: M = { obj: v, path, line };
    checkKeys(am, ALLOWED_KEYS.approved, label);
    let ok = true;
    if (!isNonBlank(v["by"])) {
      add("V10", has(v, "by") ? valueLine(join(path, "by"), line) : line, `${label}: approved rule lacks "approved"`);
      ok = false;
    }
    const date = v["date"];
    if (
      !has(v, "date") ||
      typeof date !== "string" ||
      nodes.get(join(path, "date"))?.style !== "quoted" ||
      !validDate(date)
    ) {
      add(
        "V17",
        has(v, "date") ? valueLine(join(path, "date"), line) : line,
        `${label}: approved.date must be "YYYY-MM-DD"`,
      );
      ok = false;
    }
    return ok ? { by: v["by"] as string, date: date as string } : undefined;
  };

  const sourceAt = (
    m: M,
    label: string,
    hashColumns: string[] | undefined,
  ): Source | undefined => {
    if (!has(m.obj, "source")) {
      invalid(label, "source", "", m.line);
      return undefined;
    }
    const path = join(m.path, "source");
    const v = m.obj["source"];
    const line = valueLine(path, m.line);
    if (!isObj(v)) {
      invalid(label, "source", v, line);
      return undefined;
    }
    const sm: M = { obj: v, path, line };
    const kind = enumField(sm, "kind", SOURCE_KINDS, label, true);
    if (kind === undefined) {
      checkKeys(sm, [...ALLOWED_KEYS.ledger_row_source, ...ALLOWED_KEYS.external_source], label);
      return undefined;
    }
    if (kind === "external") {
      checkKeys(sm, ALLOWED_KEYS.external_source, label);
      const ref = stringField(sm, "ref", label, true);
      return ref === undefined ? undefined : { kind, ref };
    }
    checkKeys(sm, ALLOWED_KEYS.ledger_row_source, label);
    const row = stringField(sm, "row", label, true);
    let ok = row !== undefined;
    const hashes: Record<string, string> = {};
    const hv = v["hashes"];
    const hPath = join(path, "hashes");
    const hLine = has(v, "hashes") ? valueLine(hPath, line) : line;
    const hm: Obj = isObj(hv) ? hv : {};
    if (has(v, "hashes") && !isObj(hv)) {
      // Not a mapping: every column is missing, reported at the value.
    }
    // No hash columns (the list itself is invalid): nothing that depends on
    // them is checked (1.7).
    for (const col of hashColumns ?? []) {
      const h = hm[col];
      if (typeof h === "string" && h.startsWith(HASH_PREFIX)) {
        Object.defineProperty(hashes, col, {
          value: h,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      } else {
        add(
          "V10",
          has(hm, col) ? valueLine(join(hPath, col), hLine) : hLine,
          `${label}: ledger source lacks a hash for "${col}"`,
        );
        ok = false;
      }
    }
    if (isObj(hv) && hashColumns !== undefined) {
      for (const k of Object.keys(hv)) {
        if (!hashColumns.includes(k)) {
          add("V02", keyLine(join(hPath, k), hLine), `unknown key "${k}" in ${label}`);
        }
      }
      for (const k of nonString.get(hPath) ?? []) {
        add("V02", k.line, `unknown key "${k.name}" in ${label}`);
      }
    }
    return ok ? { kind, row: must(row), hashes } : undefined;
  };

  const selectorsAt = (
    list: unknown[],
    path: string,
    line: number,
    label: string,
  ): LineSelector[] | undefined => {
    const out: LineSelector[] = [];
    let ok = true;
    const bad = (l: number, detail: string): void => {
      add("V19", l, `${label}: invalid lines filter: ${detail}`);
      ok = false;
    };
    list.forEach((s, i) => {
      const sl = valueLine(`${path}[${i}]`, line);
      if (typeof s === "string") {
        if (oneOf(SELECTOR_WORDS, s)) out.push(s);
        else bad(sl, `unknown selector "${s}"`);
      } else if (isObj(s)) {
        const keys = Object.keys(s);
        if (has(s, "section")) {
          const sm: M = { obj: s, path: `${path}[${i}]`, line: sl };
          const errsBefore = errors.length;
          checkKeys(sm, ALLOWED_KEYS.lines_section_selector, label);
          if (errors.length > errsBefore) ok = false;
          const heading = s["section"];
          if (isNonBlank(heading)) out.push({ section: heading });
          else {
            bad(
              valueLine(`${path}[${i}].section`, sl),
              "section needs a non-empty heading",
            );
          }
        } else {
          bad(sl, `unknown selector "${keys.length === 0 ? "{}" : keys.join(", ")}"`);
        }
      } else {
        bad(sl, `unknown selector "${show(s)}"`);
      }
    });
    return ok ? out : undefined;
  };

  const linesAt = (m: M, label: string): LinesFilter | undefined => {
    if (!has(m.obj, "lines")) return undefined;
    const path = join(m.path, "lines");
    const v = m.obj["lines"];
    const line = valueLine(path, m.line);
    const bad = (l: number, detail: string): undefined => {
      add("V19", l, `${label}: invalid lines filter: ${detail}`);
      return undefined;
    };
    if (!isObj(v)) return bad(line, 'must be a mapping with "only" or "skip"');
    checkKeys({ obj: v, path, line }, ALLOWED_KEYS.lines, label);
    const hasOnly = has(v, "only");
    const hasSkip = has(v, "skip");
    if (hasOnly && hasSkip) {
      return bad(keyLine(join(path, "skip"), line), 'both "only" and "skip"');
    }
    if (!hasOnly && !hasSkip) return bad(line, 'needs "only" or "skip"');
    const key = hasOnly ? "only" : "skip";
    const list = v[key];
    const lPath = join(path, key);
    const lLine = valueLine(lPath, line);
    if (!Array.isArray(list) || list.length === 0) {
      return bad(lLine, `"${key}" must be a non-empty list of selectors`);
    }
    const sel = selectorsAt(list, lPath, lLine, label);
    if (sel === undefined) return undefined;
    return key === "only" ? { only: sel } : { skip: sel };
  };

  const allowAt = (
    m: M,
    label: string,
    ruleId: string,
    near: Near | undefined,
    hasNear: boolean,
    caseMode: CaseMode,
  ): AllowEntry[] | undefined => {
    if (!has(m.obj, "allow")) return [];
    const path = join(m.path, "allow");
    const v = m.obj["allow"];
    const line = valueLine(path, m.line);
    const bad = (l: number, n: number, detail: string): void => {
      add("V13", l, `${label}: invalid allow entry ${n}: ${detail}`);
    };
    if (!Array.isArray(v)) {
      bad(line, 1, '"allow" must be a list');
      return undefined;
    }
    const out: AllowEntry[] = [];
    const seenIds = new Set<string>();
    let allOk = true;
    v.forEach((e, i) => {
      const n = i + 1;
      const ePath = `${path}[${i}]`;
      const eLine = valueLine(ePath, line);
      if (!isObj(e)) {
        bad(eLine, n, "must be a mapping");
        allOk = false;
        return;
      }
      const em: M = { obj: e, path: ePath, line: eLine };
      checkKeys(em, ALLOWED_KEYS.allow_entry, label);
      let ok = true;
      const missing = (k: string): void => {
        bad(has(e, k) ? valueLine(join(ePath, k), eLine) : eLine, n, `missing "${k}"`);
        ok = false;
      };
      const id = e["id"];
      if (!isNonBlank(id)) missing("id");
      else if (ruleId !== "" && (!id.startsWith(`${ruleId}-`) || id === `${ruleId}-`)) {
        bad(valueLine(join(ePath, "id"), eLine), n, `id must start with "${ruleId}-"`);
        ok = false;
      } else if (seenIds.has(id)) {
        bad(valueLine(join(ePath, "id"), eLine), n, `duplicate allow id "${id}"`);
        ok = false;
      } else {
        seenIds.add(id);
      }
      let terms: string[] | undefined;
      const tv = e["terms"];
      if (!has(e, "terms") || !Array.isArray(tv) || tv.length === 0) {
        missing("terms");
      } else {
        const tPath = join(ePath, "terms");
        const tLine = valueLine(tPath, eLine);
        const collected: string[] = [];
        tv.forEach((t, j) => {
          const tl = valueLine(`${tPath}[${j}]`, tLine);
          if (typeof t !== "string") {
            bad(tl, n, '"terms" must be a list of strings');
            ok = false;
          } else if (t.trim() === "") {
            add("V06", tl, `${label}: pattern "${t}" can match empty text`);
            ok = false;
          } else {
            collected.push(t);
          }
        });
        terms = collected;
      }
      const reason = e["reason"];
      if (!isNonBlank(reason)) missing("reason");
      const fixture = e["fixture"];
      if (!isNonBlank(fixture)) missing("fixture");
      let against: string[] | undefined;
      if (has(e, "against")) {
        const aPath = join(ePath, "against");
        const aLine = valueLine(aPath, eLine);
        const av = e["against"];
        if (!hasNear) {
          bad(keyLine(aPath, eLine), n, '"against" needs a rule with "near"');
          ok = false;
        } else if (!Array.isArray(av) || av.length === 0 || !av.every((a) => typeof a === "string")) {
          bad(aLine, n, '"against" must be a non-empty list of terms');
          ok = false;
        } else {
          against = av as string[];
          if (near !== undefined) {
            av.forEach((a, j) => {
              const named = near.terms.some((t) =>
                caseMode === "sensitive" ? t === a : foldEqual(t, a as string),
              );
              if (!named) {
                bad(valueLine(`${aPath}[${j}]`, aLine), n, `against names "${a as string}", which is not a near term`);
                ok = false;
              }
            });
          }
        }
      }
      if (ok) {
        out.push({
          id: id as string,
          terms: must(terms),
          ...(against === undefined ? {} : { against }),
          reason: reason as string,
          fixture: fixture as string,
          line: eLine,
        });
      } else {
        allOk = false;
      }
    });
    return allOk ? out : undefined;
  };

  const fixturesAt = (
    m: M,
    label: string,
    ruleId: string,
    ruleSeverity: Severity | undefined,
  ): Fixtures | undefined => {
    const v = m.obj["fixtures"];
    const path = join(m.path, "fixtures");
    const need = `${label}: needs at least one must_fail and one must_pass fixture`;
    if (!has(m.obj, "fixtures")) {
      add("V08", m.line, need);
      return undefined;
    }
    const line = valueLine(path, m.line);
    if (!isObj(v)) {
      add("V08", line, need);
      return undefined;
    }
    const fm: M = { obj: v, path, line };
    checkKeys(fm, ALLOWED_KEYS.fixtures, label);
    let ok = true;
    const lists: Record<"must_fail" | "must_pass", unknown[]> = { must_fail: [], must_pass: [] };
    let v08 = false;
    for (const k of ["must_fail", "must_pass"] as const) {
      const l = v[k];
      if (!Array.isArray(l) || l.length === 0) {
        if (!v08) add("V08", has(v, k) ? valueLine(join(path, k), line) : line, need);
        v08 = true;
        ok = false;
      } else {
        lists[k] = l;
      }
    }
    const fixtureFields = (
      e: unknown,
      ePath: string,
      eLine: number,
      allowed: readonly string[],
    ): { text: string | undefined; format: "txt" | "md"; bad: boolean; m: M } | undefined => {
      if (!isObj(e)) {
        invalid(label, "fixture", e, eLine);
        return undefined;
      }
      const em: M = { obj: e, path: ePath, line: eLine };
      checkKeys(em, allowed, label);
      const text = stringField(em, "text", label, true);
      const format = enumField(em, "format", FORMATS, label, false);
      const formatBad = has(e, "format") && format === undefined;
      return { text, format: format ?? "txt", bad: text === undefined || formatBad, m: em };
    };
    const must_fail: MustFailFixture[] = [];
    lists.must_fail.forEach((e, i) => {
      const ePath = `${join(path, "must_fail")}[${i}]`;
      const eLine = valueLine(ePath, line);
      const base = fixtureFields(e, ePath, eLine, ALLOWED_KEYS.must_fail_fixture);
      if (base === undefined) {
        ok = false;
        return;
      }
      const { m: em } = base;
      let good = !base.bad;
      const reason = stringField(em, "reason", label, true);
      if (reason === undefined) good = false;
      else {
        const first = reason.trim().split(/\s+/)[0] ?? "";
        if (ruleId !== "" && RULE_ID_PATTERN.test(first) && first !== ruleId) {
          add("V15", valueLine(join(ePath, "reason"), eLine), `${label}: fixture reason belongs to another rule`);
          good = false;
        }
      }
      let count = 1;
      if (has(em.obj, "count")) {
        const c = intField(em, "count", label, 1, Number.MAX_SAFE_INTEGER);
        if (c === undefined) good = false;
        else count = c;
      }
      const severity = enumField(em, "severity", SEVERITIES, label, false);
      if (has(em.obj, "severity") && severity === undefined) good = false;
      if (!good) {
        ok = false;
        return;
      }
      must_fail.push({
        text: must(base.text),
        reason: must(reason),
        count,
        severity: severity ?? ruleSeverity ?? "error",
        format: base.format,
      });
    });
    const must_pass: MustPassFixture[] = [];
    lists.must_pass.forEach((e, i) => {
      const ePath = `${join(path, "must_pass")}[${i}]`;
      const eLine = valueLine(ePath, line);
      const base = fixtureFields(e, ePath, eLine, ALLOWED_KEYS.must_pass_fixture);
      if (base === undefined || base.bad) ok = false;
      else must_pass.push({ text: must(base.text), format: base.format });
    });
    return ok ? { must_fail, must_pass } : undefined;
  };

  const knownLimitsAt = (m: M, label: string): KnownLimit[] | undefined => {
    if (!has(m.obj, "known_limits")) return [];
    const path = join(m.path, "known_limits");
    const v = m.obj["known_limits"];
    const line = valueLine(path, m.line);
    if (!Array.isArray(v)) {
      invalid(label, "known_limits", v, line);
      return undefined;
    }
    const out: KnownLimit[] = [];
    let ok = true;
    v.forEach((e, i) => {
      const ePath = `${path}[${i}]`;
      const eLine = valueLine(ePath, line);
      if (!isObj(e)) {
        invalid(label, "known_limit", e, eLine);
        ok = false;
        return;
      }
      const em: M = { obj: e, path: ePath, line: eLine };
      checkKeys(em, ALLOWED_KEYS.known_limit, label);
      let good = true;
      const lim = e["limit"];
      if (typeof lim !== "string" || !LIMIT_PATTERN.test(lim)) {
        invalid(label, "limit", lim, has(e, "limit") ? valueLine(join(ePath, "limit"), eLine) : eLine);
        good = false;
      }
      const text = stringField(em, "text", label, true);
      const expect = enumField(em, "expect", EXPECTS, label, true);
      const format = enumField(em, "format", FORMATS, label, false);
      if (text === undefined || expect === undefined) good = false;
      if (has(e, "format") && format === undefined) good = false;
      if (!good) {
        ok = false;
        return;
      }
      out.push({
        limit: lim as string,
        text: must(text),
        expect: must(expect),
        format: format ?? "txt",
        line: eLine,
      });
    });
    return ok ? out : undefined;
  };

  // ---------------------------------------------------------------- top level
  const rootLine = nodes.get("")?.line ?? 1;
  const root = loaded.value === null ? {} : loaded.value;
  if (!isObj(root)) {
    add("V01", rootLine, `unsupported schema "${show(root)}"; expected "${SCHEMA_ID}"`);
    return { ok: false, errors };
  }
  const top: M = { obj: root, path: "", line: rootLine };
  checkKeys(top, ALLOWED_KEYS.top, "top level");

  const schemaOk = root["schema"] === SCHEMA_ID;
  if (!schemaOk) {
    add(
      "V01",
      has(root, "schema") ? valueLine("schema", rootLine) : rootLine,
      `unsupported schema "${show(root["schema"])}"; expected "${SCHEMA_ID}"`,
    );
  }

  // ledger
  let ledger: Ledger | undefined = {
    key_column: DEFAULT_KEY_COLUMN,
    hash_columns: [...DEFAULT_HASH_COLUMNS],
  };
  if (has(root, "ledger")) {
    const lv = root["ledger"];
    const lLine = valueLine("ledger", rootLine);
    if (!isObj(lv)) {
      invalid("top level", "ledger", lv, lLine);
      ledger = undefined;
    } else {
      const lm: M = { obj: lv, path: "ledger", line: lLine };
      checkKeys(lm, ALLOWED_KEYS.ledger, "top level");
      const next: Ledger = { key_column: DEFAULT_KEY_COLUMN, hash_columns: [...DEFAULT_HASH_COLUMNS] };
      let ok = true;
      if (has(lv, "path")) {
        const p = stringField(lm, "path", "top level", false);
        if (p === undefined) ok = false;
        else next.path = p;
      }
      if (has(lv, "key_column")) {
        const k = stringField(lm, "key_column", "top level", false);
        if (k === undefined) ok = false;
        else next.key_column = k;
      }
      if (has(lv, "hash_columns")) {
        const hc = lv["hash_columns"];
        if (validHashColumns(hc)) {
          next.hash_columns = hc;
        } else {
          invalid("top level", "hash_columns", hc, valueLine("ledger.hash_columns", lLine));
          ok = false;
        }
      }
      if (!ok) ledger = undefined;
      else ledger = next;
    }
  }
  // The hash columns depend on `hash_columns` alone, not on the other ledger
  // fields: the file's list when valid, the defaults when absent, none when
  // the list itself is invalid.
  let hashColumns: string[] | undefined = [...DEFAULT_HASH_COLUMNS];
  {
    const lv = root["ledger"];
    if (has(root, "ledger") && isObj(lv) && has(lv, "hash_columns")) {
      const hc = lv["hash_columns"];
      hashColumns = validHashColumns(hc) ? hc : undefined;
    }
  }

  // defaults
  let defaults: Defaults | undefined = {
    case: "insensitive",
    near_words: 8,
    require_window: "paragraph",
    newline_is_boundary: false,
    abbreviations: [],
  };
  let defCase: CaseMode = "insensitive";
  if (has(root, "defaults")) {
    const dv = root["defaults"];
    const dLine = valueLine("defaults", rootLine);
    if (!isObj(dv)) {
      invalid("top level", "defaults", dv, dLine);
      defaults = undefined;
    } else {
      const dm: M = { obj: dv, path: "defaults", line: dLine };
      checkKeys(dm, ALLOWED_KEYS.defaults, "top level");
      const next = { ...defaults };
      let ok = true;
      if (has(dv, "case")) {
        const c = enumField(dm, "case", CASE_MODES, "top level", false);
        if (c === undefined) ok = false;
        else {
          next.case = c;
          defCase = c;
        }
      }
      if (has(dv, "near_words")) {
        const n = intField(dm, "near_words", "top level", 1, 50);
        if (n === undefined) ok = false;
        else next.near_words = n;
      }
      if (has(dv, "require_window")) {
        const w = enumField(dm, "require_window", WINDOWS, "top level", false);
        if (w === undefined) ok = false;
        else next.require_window = w;
      }
      if (has(dv, "newline_is_boundary")) {
        const b = dv["newline_is_boundary"];
        if (typeof b === "boolean") next.newline_is_boundary = b;
        else {
          invalid("top level", "newline_is_boundary", b, valueLine("defaults.newline_is_boundary", dLine));
          ok = false;
        }
      }
      if (has(dv, "abbreviations")) {
        const a = dv["abbreviations"];
        if (Array.isArray(a) && a.every(isNonBlank)) next.abbreviations = a as string[];
        else {
          invalid("top level", "abbreviations", a, valueLine("defaults.abbreviations", dLine));
          ok = false;
        }
      }
      defaults = ok ? next : undefined;
    }
  }
  const defNear = defaults?.near_words ?? 8;
  const defWindow: Window = defaults?.require_window ?? "paragraph";

  // rules
  const rules: Rule[] = [];
  let rulesOk = true;
  const rv = root["rules"];
  if (!Array.isArray(rv) || rv.length === 0) {
    add("V12", has(root, "rules") ? valueLine("rules", rootLine) : rootLine, "no rules in file");
    rulesOk = false;
  } else {
    const seen = new Set<string>();
    rv.forEach((r, i) => {
      const path = `rules[${i}]`;
      const line = valueLine(path, rootLine);
      if (!isObj(r)) {
        add("V04", line, `malformed rule id ""`);
        rulesOk = false;
        return;
      }
      const rm: M = { obj: r, path, line };
      const idv = r["id"];
      let idOk = false;
      if (typeof idv === "string" && RULE_ID_PATTERN.test(idv)) {
        if (seen.has(idv)) {
          add("V04", valueLine(join(path, "id"), line), `duplicate rule id "${idv}"`);
        } else {
          seen.add(idv);
          idOk = true;
        }
      } else {
        add("V04", has(r, "id") ? valueLine(join(path, "id"), line) : line, `malformed rule id "${show(idv)}"`);
      }
      const id = typeof idv === "string" && idv !== "" ? idv : `rule ${i + 1}`;
      const errorsBefore = errors.length;

      const type = enumField(rm, "type", RULE_TYPES, id, true);
      const typeKeys =
        type === "forbid"
          ? ALLOWED_KEYS.forbid_rule
          : type === "require_with"
            ? ALLOWED_KEYS.require_with_rule
            : type === "ceiling"
              ? ALLOWED_KEYS.ceiling_rule
              : [
                  ...ALLOWED_KEYS.forbid_rule,
                  ...ALLOWED_KEYS.require_with_rule,
                  ...ALLOWED_KEYS.ceiling_rule,
                ];
      checkKeys(rm, typeKeys, id);

      const severity = enumField(rm, "severity", SEVERITIES, id, true);
      const status = enumField(rm, "status", STATUSES, id, true);
      const caseMode: CaseMode | undefined = enumField(rm, "case", CASE_MODES, id, false);
      const message = stringField(rm, "message", id, true);
      const source = sourceAt(rm, id, hashColumns);
      const approved = approvedAt(rm, id, status);
      const lines = linesAt(rm, id);
      const fixtures = fixturesAt(rm, id, idOk ? id : "", severity);
      const knownLimits = knownLimitsAt(rm, id);

      let typed: Rule | undefined;
      const common = (): boolean =>
        idOk &&
        severity !== undefined &&
        status !== undefined &&
        message !== undefined &&
        source !== undefined &&
        fixtures !== undefined &&
        knownLimits !== undefined &&
        !(has(r, "case") && caseMode === undefined) &&
        !(has(r, "approved") && approved === undefined) &&
        !(status === "approved" && approved === undefined) &&
        !(has(r, "lines") && lines === undefined);

      if (type === "forbid") {
        const terms = termsAt(rm, "terms", id);
        const near = nearAt(rm, id, defNear);
        const allow = allowAt(rm, id, idOk ? id : "", near, has(r, "near"), caseMode ?? defCase);
        if (common() && terms !== undefined && allow !== undefined && !(has(r, "near") && near === undefined)) {
          typed = {
            type, id, line,
            severity: must(severity), status: must(status), message: must(message),
            source: must(source),
            ...(approved === undefined ? {} : { approved }),
            ...(caseMode === undefined ? {} : { case: caseMode }),
            ...(lines === undefined ? {} : { lines }),
            fixtures: must(fixtures), known_limits: must(knownLimits),
            terms, ...(near === undefined ? {} : { near }), allow,
          };
        }
      } else if (type === "require_with") {
        const when = termsAt(rm, "when", id);
        let withGroups: string[][] | undefined;
        {
          const wPath = join(path, "with");
          const wv = r["with"];
          const wLine = valueLine(wPath, line);
          const fail = (l: number): void => {
            add("V05", l, `${id}: "with" must be a non-empty list of terms`);
          };
          if (!has(r, "with") || !Array.isArray(wv) || wv.length === 0) {
            fail(has(r, "with") ? wLine : line);
          } else {
            const groups: string[][] = [];
            let ok = true;
            wv.forEach((g, j) => {
              const gPath = `${wPath}[${j}]`;
              const gv = termList(g, gPath, wLine, id, "with", true);
              if (gv === undefined) ok = false;
              else groups.push(gv);
            });
            if (ok) withGroups = groups;
          }
        }
        const window = has(r, "window")
          ? enumField(rm, "window", WINDOWS, id, false)
          : defWindow;
        if (has(r, "allow")) {
          add("V13", keyLine(join(path, "allow"), line), `${id}: invalid allow entry 1: allow is not valid on require_with`);
        }
        if (common() && when !== undefined && withGroups !== undefined && window !== undefined && !has(r, "allow")) {
          typed = {
            type, id, line,
            severity: must(severity), status: must(status), message: must(message),
            source: must(source),
            ...(approved === undefined ? {} : { approved }),
            ...(caseMode === undefined ? {} : { case: caseMode }),
            ...(lines === undefined ? {} : { lines }),
            fixtures: must(fixtures), known_limits: must(knownLimits),
            when, with: withGroups, window,
          };
        }
      } else if (type === "ceiling") {
        const nouns = termsAt(rm, "nouns", id);
        let max: number | undefined;
        if (!has(r, "max")) {
          add("V14", line, `${id}: max out of range`);
        } else {
          const mv = r["max"];
          sources ??= maxSources(loaded.path);
          const ruleIndex = parseInt(path.slice(path.indexOf("[") + 1), 10);
          if (
            typeof mv === "number" && Number.isFinite(mv) && mv >= 0 && Number(mv.toFixed(6)) === mv &&
            readExactly(sources?.get(ruleIndex), mv)
          ) {
            max = mv;
          } else {
            add("V14", valueLine(join(path, "max"), line), `${id}: max out of range`);
          }
        }
        const gapPresent = has(r, "gap_words");
        const gap = intField(rm, "gap_words", id, 0, 5);
        const near = nearAt(rm, id, defNear);
        const bub = enumField(rm, "bare_upper_bound", BARE_UPPER_BOUNDS, id, false);
        const allow = allowAt(rm, id, idOk ? id : "", near, has(r, "near"), caseMode ?? defCase);
        if (
          common() && nouns !== undefined && max !== undefined &&
          !(gapPresent && gap === undefined) &&
          !(has(r, "near") && near === undefined) &&
          !(has(r, "bare_upper_bound") && bub === undefined) &&
          allow !== undefined
        ) {
          typed = {
            type, id, line,
            severity: must(severity), status: must(status), message: must(message),
            source: must(source),
            ...(approved === undefined ? {} : { approved }),
            ...(caseMode === undefined ? {} : { case: caseMode }),
            ...(lines === undefined ? {} : { lines }),
            fixtures: must(fixtures), known_limits: must(knownLimits),
            nouns, max, gap_words: gap ?? 2, ...(near === undefined ? {} : { near }),
            bare_upper_bound: bub ?? "ignore", allow,
          };
        }
      }
      if (typed === undefined || errors.length > errorsBefore) rulesOk = false;
      else rules.push(typed);
    });
  }

  // V18 (DESIGN.md 1.7, 3.3): an exception that permits nothing in its own fixture.
  if (defaults !== undefined) {
    for (const rule of rules) {
      if (rule.type === "require_with") continue;
      for (const entry of rule.allow) {
        if (!masksSomething(rule, entry, defCase)) {
          add("V18", entry.line, `${rule.id}: allow "${entry.id}" masks nothing in its fixture`);
        }
      }
    }
  }

  if (errors.length > 0 || !rulesOk || !schemaOk || ledger === undefined || defaults === undefined) {
    errors.sort((a, b) => a.line - b.line || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
    return { ok: false, errors };
  }

  const counts = { approved: 0, candidate: 0, retired: 0 };
  for (const r of rules) counts[r.status] += 1;
  return {
    ok: true,
    rules: { schema: SCHEMA_ID, ledger, defaults, rules },
    counts,
  };
}
