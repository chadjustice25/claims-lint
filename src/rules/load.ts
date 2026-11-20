import { readFileSync } from "node:fs";
import {
  LineCounter,
  Parser,
  isAlias,
  isMap,
  isScalar,
  isSeq,
  parseDocument,
} from "yaml";
import type { Document, YAMLError } from "yaml";

// Rules-file loader (DESIGN.md 1.1). Reads a YAML file and returns its plain
// value plus the source line of every node. It does not check the rules' shape.

export type ScalarStyle = "plain" | "quoted" | "block";

export interface NodeInfo {
  /** 1-based line where the value starts. */
  line: number;
  /** Only on scalars. */
  style?: ScalarStyle;
}

export interface LoadError {
  code: "NSZ-01" | "V16" | "V20";
  line: number | null;
  message: string;
}

export type LoadResult =
  | {
      ok: true;
      path: string;
      value: unknown;
      nodes: Map<string, NodeInfo>;
      keyLines: Map<string, number>;
    }
  | { ok: false; path: string; errors: LoadError[] };

// The yaml package's error codes that map to a V-code. Every other code is V20.
const ERROR_CODE_MAP: Record<string, LoadError["code"]> = {
  DUPLICATE_KEY: "V16",
};

const SCALAR_STYLES: Record<string, ScalarStyle> = {
  PLAIN: "plain",
  QUOTE_DOUBLE: "quoted",
  QUOTE_SINGLE: "quoted",
  BLOCK_LITERAL: "block",
  BLOCK_FOLDED: "block",
};

function unreadable(path: string, reason: string): LoadResult {
  return {
    ok: false,
    path,
    errors: [
      {
        code: "NSZ-01",
        line: null,
        message: `cannot read rules file "${path}": ${reason}`,
      },
    ],
  };
}

function reasonFor(e: unknown): string {
  const code = (e as { code?: unknown }).code;
  if (code === "ENOENT" || code === "ENOTDIR") return "not found";
  if (code === "EACCES" || code === "EPERM") return "permission denied";
  if (code === "EISDIR") return "is a directory";
  return e instanceof Error ? (e.message.split("\n")[0] ?? "unreadable") : "unreadable";
}

// The text of the key node that starts at `offset` (a duplicated key).
function keyAt(doc: Document, offset: number): string | undefined {
  let found: string | undefined;
  const search = (node: unknown): void => {
    if (found !== undefined) return;
    if (isMap(node)) {
      for (const pair of node.items) {
        if (isScalar(pair.key) && pair.key.range?.[0] === offset) {
          found = String(pair.key.value);
          return;
        }
        search(pair.value);
      }
    } else if (isSeq(node)) {
      for (const item of node.items) search(item);
    }
  };
  search(doc.contents);
  return found;
}

// The parser reports an unclosed quote at the end of the scalar. Map that end
// offset back to where the quote opens, which is the line a person must fix.
function quoteStarts(text: string): Map<number, number> {
  const starts = new Map<number, number>();
  const visit = (tok: unknown): void => {
    if (Array.isArray(tok)) {
      for (const t of tok) visit(t);
    } else if (typeof tok === "object" && tok !== null) {
      const t = tok as { type?: unknown; offset?: unknown; source?: unknown };
      if (
        (t.type === "double-quoted-scalar" ||
          t.type === "single-quoted-scalar") &&
        typeof t.offset === "number" &&
        typeof t.source === "string"
      ) {
        starts.set(t.offset + t.source.length, t.offset);
      }
      for (const v of Object.values(t)) {
        if (typeof v === "object") visit(v);
      }
    }
  };
  for (const tok of new Parser().parse(text)) visit(tok);
  return starts;
}

export function loadRulesFile(path: string): LoadResult {
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (e) {
    return unreadable(path, reasonFor(e));
  }

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    return unreadable(path, "not valid UTF-8");
  }
  if (text.startsWith("﻿")) text = text.slice(1);
  // LF, CRLF and CR all count as one line break.
  text = text.replace(/\r\n?/g, "\n");

  const lineCounter = new LineCounter();
  const doc = parseDocument(text, {
    version: "1.2",
    schema: "core",
    uniqueKeys: true,
    prettyErrors: false,
    lineCounter,
  });

  const lineAt = (offset: number): number => lineCounter.linePos(offset).line;

  const errors: LoadError[] = [];
  let starts: Map<number, number> | undefined;
  for (const err of [...doc.errors, ...doc.warnings] as YAMLError[]) {
    let line = lineAt(err.pos[0]);
    if (err.code === "MISSING_CHAR" && err.message.startsWith("Missing closing")) {
      const open = (starts ??= quoteStarts(text)).get(err.pos[0]);
      if (open !== undefined) line = lineAt(open);
    }
    if (err.code === "MULTIPLE_DOCS") {
      errors.push({
        code: "V20",
        line,
        message: "invalid YAML: more than one document",
      });
      continue;
    }
    const code = ERROR_CODE_MAP[err.code] ?? "V20";
    if (code === "V16") {
      errors.push({
        code,
        line,
        message: `duplicate key "${keyAt(doc, err.pos[0]) ?? text.slice(err.pos[0], err.pos[1])}"`,
      });
    } else {
      errors.push({
        code,
        line,
        message: `invalid YAML: ${err.message.split("\n")[0] ?? ""}`,
      });
    }
  }

  let value: unknown = null;
  if (errors.length === 0) {
    try {
      value = doc.toJS();
    } catch (e) {
      errors.push({
        code: "V20",
        line: 1,
        message: `invalid YAML: ${e instanceof Error ? (e.message.split("\n")[0] ?? "") : String(e)}`,
      });
    }
  }

  if (errors.length > 0) {
    errors.sort(
      (a, b) =>
        (a.line ?? Infinity) - (b.line ?? Infinity) ||
        (a.code < b.code ? -1 : a.code > b.code ? 1 : 0),
    );
    return { ok: false, path, errors };
  }

  const nodes = new Map<string, NodeInfo>();
  const keyLines = new Map<string, number>();

  // `forced` is the line of the alias we are inside: every node an alias names
  // reports that line. `open` holds the collections being walked, so an alias
  // is never followed into a node it is already inside.
  const open = new Set<unknown>();
  const walk = (
    node: unknown,
    p: string,
    fallbackLine: number,
    forced?: number,
  ): void => {
    let line = fallbackLine;
    if (isScalar(node) || isMap(node) || isSeq(node) || isAlias(node)) {
      const start = node.range?.[0];
      if (start !== undefined) line = lineAt(start);
    }
    if (forced !== undefined) line = forced;
    if (isAlias(node)) {
      nodes.set(p, { line });
      const target = node.resolve(doc);
      if (target !== undefined && !open.has(target)) {
        walkInto(target, p, line, line);
      }
      return;
    }
    walkInto(node, p, line, forced);
  };
  const walkInto = (
    node: unknown,
    p: string,
    line: number,
    forced?: number,
  ): void => {
    if (isScalar(node)) {
      const style = node.type === undefined ? undefined : SCALAR_STYLES[node.type];
      nodes.set(p, style === undefined ? { line } : { line, style });
      return;
    }
    nodes.set(p, { line });
    if (isMap(node)) {
      open.add(node);
      for (const pair of node.items) {
        const key = pair.key;
        const keyName = isScalar(key) ? String(key.value) : String(key);
        const childPath = p === "" ? keyName : `${p}.${keyName}`;
        const keyLine =
          forced !== undefined
            ? forced
            : isScalar(key) && key.range
              ? lineAt(key.range[0])
              : line;
        keyLines.set(childPath, keyLine);
        walk(pair.value, childPath, keyLine, forced);
      }
      open.delete(node);
    } else if (isSeq(node)) {
      open.add(node);
      node.items.forEach((item, i) => {
        walk(item, `${p}[${i}]`, line, forced);
      });
      open.delete(node);
    }
  };
  walk(doc.contents, "", 1);

  return { ok: true, path, value, nodes, keyLines };
}
