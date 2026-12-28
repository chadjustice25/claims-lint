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
const SP = String.raw`\s\u0085`;
// Blanks that are not a line feed. U+0085 is whitespace, though `\s` leaves it out (DESIGN.md 4.4).
const BLANKS = String.raw`(?:[^\S\n]|\u0085)*`;
const WS = String.raw`(?<![${SP}])(?=[${SP}])${BLANKS}(?:\n${BLANKS})?(?![${SP}])`;
// A `-` in a term: a hyphen, then a line break if there is one. Between two other
// characters it may also be one run of whitespace.
const HYPHEN = String.raw`-(?:${BLANKS}\n${BLANKS})?`;
const INNER_HYPHEN = `(?:${HYPHEN}|${WS})`;
const SPECIAL = new Set("^$\\.*+?()[]{}|/");
// A digit is a decimal digit (Category Nd), so a note mark or a circled number is none (DESIGN.md 4.4).
const EDGE = String.raw`[\p{L}\p{Nd}]`;
const WORD_CHAR = /[\p{L}\p{Nd}]/u;
const SPACE = /[\s\u0085]/u;

/** Can a `-` beside this character of the term stand for a break in the text? */
function joins(c: string | undefined): boolean {
  return c !== undefined && c !== "-" && !SPACE.test(c);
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
    if (SPACE.test(c)) {
      while (i + 1 < chars.length && SPACE.test(chars[i + 1] as string)) i++;
      body += WS;
    } else if (c === "-") {
      // A line break may follow a hyphen when the term goes on with a character that is not
      // whitespace (another hyphen too); whitespace after it is a run of its own.
      const next = chars[i + 1];
      if (next === undefined || SPACE.test(next)) body += "-";
      else body += joins(next) && joins(chars[i - 1]) ? INNER_HYPHEN : HYPHEN;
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

/** Every match of the term in the text, in order of start, overlapping ones too: "go go"
 *  stands twice in "go go go" (DESIGN.md 4.4). Which of them count is for the rule type. */
export function findTerm(m: Matcher, text: string): Span[] {
  const out: Span[] = [];
  const re = m.re;
  if (re === null) return out;
  re.lastIndex = 0;
  for (let r = re.exec(text); r !== null; r = re.exec(text)) {
    // The next search starts one character after this start, not after this match.
    const at = r.index;
    if (r[0].length > 0) out.push({ start: at, end: at + r[0].length });
    const c = text.charCodeAt(at);
    const d = text.charCodeAt(at + 1);
    re.lastIndex = c >= 0xd800 && c <= 0xdbff && d >= 0xdc00 && d <= 0xdfff ? at + 2 : at + 1;
  }
  return out;
}
