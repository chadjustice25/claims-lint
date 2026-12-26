import type { CaseMode } from "../rules/schema.js";
import { mapped, normalize } from "../text/normalize.js";
import type { Span } from "../text/types.js";

// Literal term matching (DESIGN.md 4.4 and 4.5). Pure: no file access, no output.

export interface Matcher {
  /** The compiled pattern, global and Unicode. Null when the term is empty after normalisation. */
  readonly re: RegExp | null;
}

// One whole run of whitespace holding at most one line break, so a blank line never fits.
// It is the whole run or nothing: two parts of a term cannot share a run, which would find
// "a - b" in "a   b" and make a failed match on a long run slower than linear.
const WS = String.raw`(?<!\s)(?=\s)[^\S\n]*(?:\n[^\S\n]*)?(?!\s)`;
// A `-` in a term: a hyphen, then a line break if there is one. Between two other
// characters it may also be one run of whitespace.
const HYPHEN = String.raw`-(?:[^\S\n]*\n[^\S\n]*)?`;
const INNER_HYPHEN = `(?:${HYPHEN}|${WS})`;
const SPECIAL = new Set("^$\\.*+?()[]{}|/");
const EDGE = String.raw`[\p{L}\p{N}]`;
const WORD_CHAR = /[\p{L}\p{N}]/u;

/** Can a `-` beside this character of the term stand for a break in the text? */
function joins(c: string | undefined): boolean {
  return c !== undefined && c !== "-" && !/\s/u.test(c);
}

/** Compile a literal term. The term is normalised as the text is. Nothing in it is
 *  a pattern: every special character is escaped. */
export function compileTerm(term: string, mode: CaseMode): Matcher {
  const t = normalize(mapped(term)).text;
  const chars = Array.from(t);
  if (chars.length === 0) return { re: null };
  let body = "";
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i] as string;
    if (/\s/u.test(c)) {
      while (i + 1 < chars.length && /\s/u.test(chars[i + 1] as string)) i++;
      body += WS;
    } else if (c === "-") {
      if (!joins(chars[i + 1])) body += "-";
      else body += joins(chars[i - 1]) ? INNER_HYPHEN : HYPHEN;
    } else if (SPECIAL.has(c)) {
      body += "\\" + c;
    } else {
      body += c;
    }
  }
  const first = chars[0] as string;
  const last = chars[chars.length - 1] as string;
  const before = WORD_CHAR.test(first) ? `(?<!${EDGE})` : "";
  const after = WORD_CHAR.test(last) ? `(?!${EDGE})` : "";
  return { re: new RegExp(before + body + after, mode === "sensitive" ? "gu" : "giu") };
}

/** Every match of the term in the text, in order, none overlapping another. */
export function findTerm(m: Matcher, text: string): Span[] {
  const out: Span[] = [];
  const re = m.re;
  if (re === null) return out;
  re.lastIndex = 0;
  for (let r = re.exec(text); r !== null; r = re.exec(text)) {
    if (r[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    out.push({ start: r.index, end: r.index + r[0].length });
  }
  return out;
}
