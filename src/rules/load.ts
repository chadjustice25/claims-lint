import { readFileSync } from "node:fs";
import {
  LineCounter,
  Parser,
  Scalar,
  isAlias,
  isMap,
  isScalar,
  isSeq,
  parseDocument,
  stringify,
  visit,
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

/** A key that is not a string (DESIGN.md 1.1): left out of `value`. */
export interface NonStringKey {
  /** Path of the mapping that holds it, in the form of the keys of `nodes`. */
  parent: string;
  /** The key as the file writes it. */
  name: string;
  /** 1-based line where the key's own node starts. */
  line: number;
}

export type LoadResult =
  | {
      ok: true;
      path: string;
      value: unknown;
      nodes: Map<string, NodeInfo>;
      keyLines: Map<string, number>;
      nonStringKeys: NonStringKey[];
      /** The text of each number as the file writes it, by path: the number in `value` may be rounded. */
      numberText: Map<string, string>;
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

export function reasonFor(e: unknown): string {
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
        search(pair.key);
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

// Characters YAML 1.2 does not allow in a stream, one error per line.
const FORBIDDEN =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u0080-\u0084\u0086-\u009F\uFFFE\uFFFF]/;

function invalidChars(text: string): LoadError[] {
  const out: LoadError[] = [];
  text.split("\n").forEach((l, i) => {
    const m = FORBIDDEN.exec(l);
    if (m === null) return;
    const hex = m[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, "0");
    out.push({
      code: "V20",
      line: i + 1,
      message: `invalid YAML: character U+${hex} is not allowed`,
    });
  });
  return out;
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

  const bad = invalidChars(text);
  if (bad.length > 0) return { ok: false, path, errors: bad };

  const lineCounter = new LineCounter();
  const doc = parseDocument(text, {
    version: "1.2",
    schema: "core",
    // Without the YAML 1.1 types, every tag outside the core schema is the
    // parser's own "Unresolved tag" error (V20).
    resolveKnownTags: false,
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

  // A key is a string when its node is a scalar that the core schema reads as
  // a string. Every other key (a list, a mapping, a null, boolean or number) is
  // left out of the converted value and reported by the validator as an
  // unknown key; `walkInto` records it from the document, which is not changed.
  const keyName = (key: unknown): string => {
    if (isAlias(key)) return `*${key.source}`;
    if (isScalar(key)) return key.source ?? String(key.value);
    // Print a copy without comments; the parsed document stays whole. Aliases
    // print as `*name` whether or not their anchor is inside the key.
    const copy = (key as { clone(): unknown }).clone();
    visit(copy as Parameters<typeof visit>[0], {
      Node(_, node) {
        node.comment = null;
        node.commentBefore = null;
        node.spaceBefore = false;
      },
    });
    return stringify(copy, {
      collectionStyle: "flow",
      lineWidth: 0,
      verifyAliasOrder: false,
    })
      .trimEnd()
      .replace(/\n */g, " ");
  };
  const isNonString = (key: unknown): boolean =>
    (isScalar(key) && typeof key.value !== "string") ||
    isMap(key) ||
    isSeq(key) ||
    isAlias(key);

  // Maps become plain objects holding only their string keys. A value that
  // aliases share is converted once and stays shared.
  const plain = (v: unknown, memo: Map<object, unknown>): unknown => {
    if (typeof v !== "object" || v === null) return v;
    const seen = memo.get(v);
    if (seen !== undefined) return seen;
    if (v instanceof Map) {
      const out: Record<string, unknown> = {};
      memo.set(v, out);
      for (const [k, val] of v) {
        if (typeof k !== "string") continue;
        Object.defineProperty(out, k, {
          value: plain(val, memo),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return out;
    }
    if (Array.isArray(v)) {
      const out: unknown[] = [];
      memo.set(v, out);
      for (const item of v) out.push(plain(item, memo));
      return out;
    }
    return v;
  };

  let value: unknown = null;
  if (errors.length === 0) {
    try {
      // With mapAsMap no key is stringified, so nothing warns; the guard
      // stays in case it ever does (the CLI writes to stdout only).
      const warn = process.emitWarning;
      process.emitWarning = () => {};
      try {
        // An alias used as a key is never a string key, whatever it names, and
        // toJS would replace it with the value it names. So convert a copy
        // whose alias keys (when their anchor exists) are one placeholder that
        // `plain` drops. An alias with no anchor stays, so toJS still reports
        // it, and the alias-expansion limit still applies to every alias that
        // is converted: a dropped key is never expanded. `visit` goes in
        // document order, so `anchors` holds those set before each key;
        // resolving each alias would search the whole document every time.
        const copy = doc.clone();
        const dropped = new Scalar({});
        const anchors = new Set<string>();
        visit(copy, {
          Node(_, node) {
            if (!isAlias(node) && node.anchor !== undefined) anchors.add(node.anchor);
          },
          Pair(_, pair) {
            if (isAlias(pair.key) && anchors.has(pair.key.source)) {
              pair.key = dropped;
            }
          },
        });
        value = plain(copy.toJS({ mapAsMap: true }), new Map());
      } finally {
        process.emitWarning = warn;
      }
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
  const nonStringKeys: NonStringKey[] = [];
  const numberText = new Map<string, string>();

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
      if (typeof node.value === "number" && node.source !== undefined) numberText.set(p, node.source);
      return;
    }
    nodes.set(p, { line });
    if (isMap(node)) {
      open.add(node);
      for (const pair of node.items) {
        const key = pair.key;
        if (isNonString(key)) {
          const start = (key as { range?: [number, number, number] | null }).range?.[0];
          nonStringKeys.push({
            parent: p,
            name: keyName(key),
            line: forced ?? (start !== undefined ? lineAt(start) : line),
          });
          continue;
        }
        const name = isScalar(key) ? String(key.value) : String(key);
        const childPath = p === "" ? name : `${p}.${name}`;
        const keyStart =
          isScalar(key) || isMap(key) || isSeq(key) || isAlias(key)
            ? key.range?.[0]
            : undefined;
        const keyLine =
          forced !== undefined
            ? forced
            : keyStart !== undefined
              ? lineAt(keyStart)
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

  return { ok: true, path, value, nodes, keyLines, nonStringKeys, numberText };
}
