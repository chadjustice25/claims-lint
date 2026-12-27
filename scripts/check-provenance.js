#!/usr/bin/env node
// P12 (DESIGN.md 9.6): scripts/check-provenance.js LOG...
//
// The table under `## How this was built` in README.md has one row for each
// work order in docs/tasks/ whose status is `merged`: its number, the attempts
// and the tokens. A row passes when the harness log holds that many records
// with "record_type": "attempt" for the order ("task_id" is the file name of
// the order without .md) and their usage.total_tokens add up to the figure. An
// order with no attempts is written `0` and `-`. The Total row is the sum of
// the rows. A missing row, an extra row and a figure that differs are each a FAIL.
//
// LOG is a log file, or a folder whose .jsonl files are read. The log is
// private: a line that is not JSON is an ERROR that names the file and the
// line number and prints none of its text.
//
// Exit codes: 0 PASS, 1 FAIL, 3 ERROR. The last line printed is the result line.
// The root is the folder above this script's folder.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const name = "provenance";
function finish(code, line) {
  process.stdout.write(line + "\n");
  process.exit(code);
}
const error = (text) => finish(3, `ERROR ${name}: ${text}`);

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const logs = process.argv.slice(2);
if (logs.length === 0) error("usage: check-provenance.js LOG...");

// --- the work orders ---------------------------------------------------------
const tasksDir = join(root, "docs", "tasks");
let taskFiles;
try {
  taskFiles = readdirSync(tasksDir).filter((f) => /^\d{3}-.*\.md$/.test(f)).sort();
} catch {
  error("cannot read docs/tasks");
}
const merged = new Map(); // number -> task id (file name without .md)
const numbers = new Set();
for (const f of taskFiles) {
  let text;
  try {
    text = readFileSync(join(tasksDir, f), "utf8");
  } catch {
    error(`cannot read docs/tasks/${f}`);
  }
  const m = /^\*\*Status:\*\*\s*([A-Za-z_-]+)/m.exec(text);
  if (!m) error(`docs/tasks/${f} has no **Status:** line`);
  numbers.add(f.slice(0, 3));
  if (m[1] === "merged") merged.set(f.slice(0, 3), f.slice(0, -3));
}
if (merged.size === 0) error("no work order in docs/tasks has status merged, so nothing was checked");

// --- the log -----------------------------------------------------------------
const logFiles = [];
for (const path of logs) {
  let st;
  try {
    st = statSync(path);
  } catch {
    error(`cannot read the log "${path}"`);
  }
  if (st.isDirectory()) {
    let entries;
    try {
      entries = readdirSync(path).filter((f) => f.endsWith(".jsonl")).sort();
    } catch {
      error(`cannot read the log folder "${path}"`);
    }
    if (entries.length === 0) error(`the log folder "${path}" holds no .jsonl file`);
    for (const e of entries) logFiles.push(join(path, e));
  } else if (st.isFile()) {
    logFiles.push(path);
  } else {
    error(`"${path}" is neither a file nor a folder`);
  }
}

const attempts = new Map(); // task id -> { n, tokens }
let records = 0;
for (const file of logFiles) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    error(`cannot read the log file "${file}"`);
  }
  if (text === "") continue;
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  lines.forEach((line, i) => {
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      return error(`${file}: line ${i + 1} is not JSON`);
    }
    if (rec === null || typeof rec !== "object" || Array.isArray(rec)) {
      return error(`${file}: line ${i + 1} is JSON but not a record (an object)`);
    }
    records++;
    if (rec.record_type !== "attempt") return;
    const tokens = rec.usage && rec.usage.total_tokens;
    if (typeof rec.task_id !== "string" || !Number.isSafeInteger(tokens) || tokens < 0) {
      return error(`${file}: line ${i + 1} is an attempt record without a task_id and a usage.total_tokens`);
    }
    const cur = attempts.get(rec.task_id) ?? { n: 0, tokens: 0 };
    cur.n += 1;
    cur.tokens += tokens;
    attempts.set(rec.task_id, cur);
  });
}
if (records === 0) error("the log holds no records, so nothing was checked");

// --- the README table --------------------------------------------------------
let readme;
try {
  readme = readFileSync(join(root, "README.md"), "utf8");
} catch {
  error("cannot read README.md");
}
const readmeLines = readme.split("\n").map((l) => l.replace(/\r$/, ""));
const start = readmeLines.findIndex((l) => l === "## How this was built");
if (start === -1) error("README.md has no `## How this was built` section");
let end = readmeLines.findIndex((l, i) => i > start && /^## /.test(l));
if (end === -1) end = readmeLines.length;

const rows = []; // { num, target, attempts, tokens (null for "-"), text }
let total = null;
let totalCount = 0;
for (const line of readmeLines.slice(start + 1, end)) {
  if (!line.startsWith("|")) continue;
  const cells = line.replace(/^\|/, "").replace(/\|\s*$/, "").split("|").map((c) => c.trim());
  const link = /^\[(\d{3})\]\(([^)]*)\)$/.exec(cells[0] ?? "");
  const isTotal = /^\*\*Total\*\*$/.test(cells[0] ?? "");
  if (!link && !isTotal) continue;
  if (cells.length !== 4) error(`README.md: a table row has ${cells.length} cells, not 4`);
  const num = (s) => {
    const t = s.replace(/\*/g, "").trim();
    if (t === "-") return null;
    if (!/^\d{1,3}(,\d{3})*$|^\d+$/.test(t)) return error(`README.md: "${s}" is not a number`);
    return Number(t.replace(/,/g, ""));
  };
  const attemptsCell = cells[2].replace(/\*/g, "").trim();
  if (!/^\d+$/.test(attemptsCell)) error(`README.md: "${cells[2]}" is not a number of attempts`);
  const entry = { attempts: Number(attemptsCell), tokens: num(cells[3]), dash: cells[3].replace(/\*/g, "").trim() === "-" };
  if (isTotal) {
    total = entry;
    totalCount++;
  } else {
    rows.push({ num: link[1], target: link[2], ...entry });
  }
}

const problems = [];
const byNumber = new Map();
for (const r of rows) {
  if (byNumber.has(r.num)) problems.push(`order ${r.num}: more than one row in the README table`);
  byNumber.set(r.num, r);
}
for (const [num, id] of merged) {
  const row = byNumber.get(num);
  if (!row) {
    problems.push(`order ${num}: merged, but no row in the README table`);
    continue;
  }
  if (row.target !== `docs/tasks/${id}.md`) {
    problems.push(`order ${num}: the row links to "${row.target}", not docs/tasks/${id}.md`);
  }
  const have = attempts.get(id) ?? { n: 0, tokens: 0 };
  if (row.attempts !== have.n) {
    problems.push(`order ${num}: the README says ${row.attempts} attempts, the log holds ${have.n}`);
  }
  if (have.n === 0) {
    if (!row.dash) problems.push(`order ${num}: no attempts, so the tokens must be "-"`);
  } else if (row.dash || row.tokens !== have.tokens) {
    problems.push(`order ${num}: the README says ${row.dash ? "-" : row.tokens} tokens, the log holds ${have.tokens}`);
  }
}
for (const r of rows) {
  if (!merged.has(r.num)) {
    problems.push(
      numbers.has(r.num)
        ? `row ${r.num}: that order is not merged`
        : `row ${r.num}: there is no such work order`,
    );
  }
}
if (totalCount !== 1) {
  problems.push(totalCount === 0 ? "README table: no Total row" : "README table: more than one Total row");
} else {
  const sumA = rows.reduce((a, r) => a + r.attempts, 0);
  const sumT = rows.reduce((a, r) => a + (r.tokens ?? 0), 0);
  if (total.attempts !== sumA) problems.push(`Total: ${total.attempts} attempts, the rows add up to ${sumA}`);
  if (total.tokens !== sumT) problems.push(`Total: ${total.dash ? "-" : total.tokens} tokens, the rows add up to ${sumT}`);
}

if (problems.length > 0) {
  for (const p of problems) process.stdout.write(`  ${p}\n`);
  finish(1, `FAIL ${name}: ${problems.length} problem${problems.length === 1 ? "" : "s"} (first: ${problems[0]})`);
}
const sumA = rows.reduce((a, r) => a + r.attempts, 0);
const sumT = rows.reduce((a, r) => a + (r.tokens ?? 0), 0);
finish(0, `PASS ${name}: ${merged.size} orders, ${sumA} attempts, ${sumT} tokens match the log`);
