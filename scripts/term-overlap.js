#!/usr/bin/env node
// P5 (DESIGN.md 9.3 item 3): scripts/term-overlap.js FIRST SECOND
//
// Exit 1 when any term of FIRST (terms, when, with, near terms, allow terms)
// is also a term of SECOND, compared after the normalisation of 4.2, without
// regard to case, and with a hyphen between two characters read as a space
// (4.4). `nouns` are left out. It names the rule and the term of FIRST only.
// It says nothing about SECOND except that it holds the same term: SECOND may
// be private, so its path, its text and any parser message that quotes it are
// never printed.
//
// Exit codes: 0 PASS, 1 FAIL, 3 ERROR. The last line printed is the result line.
// Needs the build: it normalises with dist/text/normalize.js.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseDocument } from "yaml";

const name = "term-overlap";
function finish(code, line) {
  process.stdout.write(line + "\n");
  process.exit(code);
}
const error = (text) => finish(3, `ERROR ${name}: ${text}`);
const clean = (s) => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, "?");

const args = process.argv.slice(2);
if (args.length !== 2) error("usage: term-overlap.js FIRST SECOND");

const here = dirname(fileURLToPath(import.meta.url));
let normalizeModule;
try {
  normalizeModule = await import(pathToFileURL(resolve(here, "..", "dist", "text", "normalize.js")).href);
} catch {
  error("dist/text/normalize.js is missing; run npm run build first");
}
const { mapped, normalize } = normalizeModule;
if (typeof mapped !== "function" || typeof normalize !== "function") {
  error("dist/text/normalize.js has no normalize; run npm run build first");
}

// Simple case folding, one code point at a time.
function fold(c) {
  const up = c.toUpperCase();
  const base = [...up].length === 1 ? up : c;
  const low = base.toLowerCase();
  return [...low].length === 1 ? low : base;
}

function keyOf(term) {
  let s = normalize(mapped(term)).text;
  s = [...s].map(fold).join("");
  s = s.replace(/\s+/g, " ").trim();
  // 4.4: a "-" between two other characters stands for whitespace.
  s = s.replace(/([^\s-])-(?=[^\s-])/g, "$1 ");
  return s;
}

function load(which, path) {
  const label = which === 0 ? "the first file" : "the second file";
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return error(`cannot read ${label}`);
  }
  let doc;
  try {
    doc = parseDocument(text);
  } catch {
    return error(`${label} does not parse as YAML`);
  }
  if (doc.errors.length > 0) error(`${label} does not parse as YAML`);
  const data = doc.toJS();
  if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.rules)) {
    error(`${label} has no rules list`);
  }
  const found = [];
  const add = (ruleId, value) => {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      const key = keyOf(String(value));
      if (key === "") error(`${label} has a term with no characters left after normalising`);
      found.push({ rule: ruleId, term: String(value), key });
    } else {
      error(`${label} has a term that is not text`);
    }
  };
  const addList = (ruleId, list) => {
    if (list === undefined || list === null) return;
    if (!Array.isArray(list)) error(`${label} has a term list that is not a list`);
    for (const v of list) add(ruleId, v);
  };
  data.rules.forEach((rule, i) => {
    if (!rule || typeof rule !== "object" || Array.isArray(rule)) error(`${label} has a rule that is not a mapping`);
    const id = typeof rule.id === "string" && rule.id !== "" ? rule.id : `rules[${i}]`;
    addList(id, rule.terms);
    addList(id, rule.when);
    if (rule.with !== undefined && rule.with !== null) {
      if (!Array.isArray(rule.with)) error(`${label} has a "with" that is not a list`);
      for (const group of rule.with) {
        if (Array.isArray(group)) addList(id, group);
        else add(id, group);
      }
    }
    if (rule.near !== undefined && rule.near !== null) {
      if (typeof rule.near !== "object" || Array.isArray(rule.near)) error(`${label} has a "near" that is not a mapping`);
      addList(id, rule.near.terms);
    }
    if (rule.allow !== undefined && rule.allow !== null) {
      if (!Array.isArray(rule.allow)) error(`${label} has an "allow" that is not a list`);
      for (const entry of rule.allow) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) error(`${label} has an allow entry that is not a mapping`);
        addList(id, entry.terms);
        addList(id, entry.against);
      }
    }
  });
  if (found.length === 0) error(`${label} holds no terms, so nothing was compared`);
  return found;
}

const first = load(0, args[0]);
const second = load(1, args[1]);
const inSecond = new Set(second.map((t) => t.key));

const overlaps = first.filter((t) => inSecond.has(t.key));
if (overlaps.length > 0) {
  const seen = new Set();
  const lines = [];
  for (const o of overlaps) {
    const line = `${clean(o.rule)}: term "${clean(o.term)}" is also in the second file`;
    if (!seen.has(line)) {
      seen.add(line);
      lines.push(line);
    }
  }
  for (const l of lines) process.stdout.write(`  ${l}\n`);
  finish(1, `FAIL ${name}: ${lines.length} term${lines.length === 1 ? "" : "s"} also in the second file (first: ${lines[0]})`);
}
finish(0, `PASS ${name}: ${first.length} terms in the first file, none in the second`);
