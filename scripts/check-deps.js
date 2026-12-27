#!/usr/bin/env node
// T-NET-01 and P11 (DESIGN.md 8.1, 9.1): the runtime dependencies are exactly
// the four approved ones, in package.json and in the root entry of
// package-lock.json, and nothing under src/ reaches for the network.
//
// The check covers the package, not only its name (DESIGN.md 9.1): the version
// in package.json and in the root entry of the lock file is a version range
// from the npm registry (no alias, address, git, file or tag), and the lock
// entry of the dependency is the registry package of that name, at that version.
//
// A partial check: it reads the source as text and reports anything that looks
// like network use, comments and messages included, so it over-reports before
// it misses. The README says it is partial (limit L7).
//
// Exit codes: 0 PASS, 1 FAIL, 3 ERROR. The last line printed is the result line.
// The root is the folder above this script's folder.

import { lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { finish } from "./finish.js";

const name = "check-deps";
const APPROVED = [
  "mdast-util-from-markdown",
  "mdast-util-gfm-table",
  "micromark-extension-gfm-table",
  "yaml",
];
const OTHER_RUNTIME_FIELDS = [
  "optionalDependencies",
  "peerDependencies",
  "bundleDependencies",
  "bundledDependencies",
];
const BANNED = "(?:node:)?(?:http|https|http2|net|tls|dns|dgram)(?:/[^\"'`\\s]*)?";

const error = (text) => finish(3, [`ERROR ${name}: ${text}`]);

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function readJson(file) {
  let text;
  try {
    text = readFileSync(join(root, file), "utf8");
  } catch {
    return error(`cannot read ${file}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    return error(`${file} is not valid JSON`);
  }
}

const problems = [];
const sorted = (list) => [...list].sort();

function compare(label, deps) {
  if (deps === undefined) deps = {};
  if (typeof deps !== "object" || deps === null || Array.isArray(deps)) {
    problems.push(`${label}: "dependencies" is not an object`);
    return;
  }
  const have = sorted(Object.keys(deps));
  for (const d of have) {
    if (!APPROVED.includes(d)) problems.push(`${label}: runtime dependency "${d}" is not approved (DESIGN.md 9.1)`);
  }
  for (const d of APPROVED) {
    if (!have.includes(d)) problems.push(`${label}: approved runtime dependency "${d}" is missing`);
  }
}

function nonEmpty(v) {
  if (v === undefined || v === null) return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v).length > 0;
  return true;
}

// One comparator of a version range: an operator, then a version that may stop short.
const COMPARATOR = /^(?:[\^~]|[<>]=?|=)?v?(?:\d+|[xX*])(?:\.(?:\d+|[xX*])){0,2}(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function isRange(spec) {
  if (typeof spec !== "string" || spec.trim() === "") return false;
  return spec.split("||").every((part) => {
    const tokens = part.trim().split(/\s+/);
    if (tokens.length === 0 || tokens[0] === "") return false;
    // A hyphen range "1.2.3 - 2.3.4" has the hyphen as a token of its own.
    return tokens.every((t, i) => (t === "-" ? i > 0 && i < tokens.length - 1 : COMPARATOR.test(t)));
  });
}

function checkSpec(label, d, spec) {
  if (spec === undefined) return;
  if (!isRange(spec)) {
    problems.push(`${label}: "${d}" is not a version range from the npm registry (an alias, an address, a git or file source or a tag is refused)`);
  }
}

// The lock entry of a dependency is the registry package of that name.
function checkEntry(d, lock) {
  const entry = lock.packages[`node_modules/${d}`];
  if (!entry || typeof entry !== "object") {
    problems.push(`package-lock.json: no entry node_modules/${d}, so the package cannot be identified`);
    return;
  }
  if (entry.name !== undefined && entry.name !== d) {
    problems.push(`package-lock.json: the entry for "${d}" is another package (it says it is "${String(entry.name)}")`);
    return;
  }
  if (entry.link === true || typeof entry.version !== "string" || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?$/.test(entry.version)) {
    problems.push(`package-lock.json: the entry for "${d}" has no registry version`);
    return;
  }
  const base = d.includes("/") ? d.slice(d.indexOf("/") + 1) : d;
  const want = `https://registry.npmjs.org/${d}/-/${base}-${entry.version}.tgz`;
  if (entry.resolved !== want) {
    problems.push(`package-lock.json: the entry for "${d}" does not resolve to the registry package of that name`);
  }
  if (typeof entry.integrity !== "string" || entry.integrity === "") {
    problems.push(`package-lock.json: the entry for "${d}" has no integrity hash`);
  }
}

const pkg = readJson("package.json");
const lock = readJson("package-lock.json");
if (typeof pkg !== "object" || pkg === null || Array.isArray(pkg)) error("package.json is not an object");
const lockRoot = lock && typeof lock === "object" && lock.packages && lock.packages[""];
if (!lockRoot || typeof lockRoot !== "object") {
  error('package-lock.json has no root entry (packages[""]); regenerate it with npm');
}

compare("package.json", pkg.dependencies);
compare("package-lock.json", lockRoot.dependencies);
for (const field of OTHER_RUNTIME_FIELDS) {
  if (nonEmpty(pkg[field])) problems.push(`package.json: "${field}" is not empty`);
  if (nonEmpty(lockRoot[field])) problems.push(`package-lock.json: "${field}" is not empty`);
}
if (typeof lock.packages !== "object" || lock.packages === null) error("package-lock.json has no packages");
for (const d of APPROVED) {
  const a = pkg.dependencies && pkg.dependencies[d];
  const b = lockRoot.dependencies && lockRoot.dependencies[d];
  checkSpec("package.json", d, a);
  checkSpec("package-lock.json", d, b);
  if (a !== undefined && b !== undefined) checkEntry(d, lock);
  if (a !== undefined && b !== undefined && a !== b) {
    problems.push(`"${d}" is "${a}" in package.json and "${b}" in package-lock.json`);
  }
}

// Source files under src/, every extension, symbolic links followed once.
function listFiles(dir, seen, out) {
  let real;
  try {
    real = realpathSync(dir);
  } catch {
    return error(`cannot read folder ${relative(root, dir)}`);
  }
  if (seen.has(real)) return;
  seen.add(real);
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return error(`cannot read folder ${relative(root, dir)}`);
  }
  for (const entry of entries.sort()) {
    const path = join(dir, entry);
    let st;
    try {
      lstatSync(path);
      st = statSync(path);
    } catch {
      return error(`cannot stat ${relative(root, path)}`);
    }
    if (st.isDirectory()) listFiles(path, seen, out);
    else if (st.isFile()) out.push(path);
  }
}

const srcDir = join(root, "src");
let srcStat;
try {
  srcStat = statSync(srcDir);
} catch {
  error("there is no src/ folder to check");
}
if (!srcStat.isDirectory()) error("src is not a folder");
const files = [];
listFiles(srcDir, new Set(), files);
if (files.length === 0) error("src/ holds no files, so nothing was checked");

const bannedLiteral = new RegExp("([\"'`])(" + BANNED + ")\\1", "g");
const callStart = /(?<![\w$])(?:import|require)\s*\(/g;
const plainArgument = /^\s*(["'`])[^"'`\\$]*\1\s*[,)]/;
const escapedSpecifier = /(?<![\w$])(?:from|import)\s*(["'`])((?:(?!\1)[^\n])*\\(?:(?!\1)[^\n])*)\1/g;
const identifiers = [
  [/(?<![\w$.])fetch(?![\w$])/g, "uses fetch"],
  [/\.\s*fetch\s*\(/g, "calls a fetch method"],
  [/(?<![\w$])WebSocket/g, "uses WebSocket"],
  [/(?<![\w$])XMLHttpRequest(?![\w$])/g, "uses XMLHttpRequest"],
  [/(?<![\w$])EventSource(?![\w$])/g, "uses EventSource"],
];

function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

for (const file of files) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    error(`cannot read ${relative(root, file)}`);
  }
  const where = (index) => `${relative(root, file)}:${lineOf(text, index)}`;
  for (const m of text.matchAll(bannedLiteral)) {
    problems.push(`${where(m.index)}: names the network module "${m[2]}"`);
  }
  for (const m of text.matchAll(callStart)) {
    if (!plainArgument.test(text.slice(m.index + m[0].length))) {
      problems.push(`${where(m.index)}: import or require with a specifier that is not a plain string`);
    }
  }
  for (const m of text.matchAll(escapedSpecifier)) {
    problems.push(`${where(m.index)}: module specifier written with an escape`);
  }
  for (const [re, what] of identifiers) {
    for (const m of text.matchAll(re)) problems.push(`${where(m.index)}: ${what}`);
  }
}

if (problems.length > 0) {
  finish(1, [
    ...problems.map((p) => `  ${p}`),
    `FAIL ${name}: ${problems.length} problem${problems.length === 1 ? "" : "s"} (first: ${problems[0]})`,
  ]);
}
finish(0, [`PASS ${name}: ${APPROVED.length} runtime dependencies, ${files.length} source files, no network use found`]);
