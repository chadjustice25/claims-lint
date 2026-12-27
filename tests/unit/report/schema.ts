import { readFileSync } from "node:fs";

// A small JSON Schema checker for schema/report.v1.json (T-OUT-06). It knows only
// the keywords that file uses and throws on any other, so a keyword added to the
// schema is never silently ignored.

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Schema = { [k: string]: Json };

const KNOWN = new Set([
  "$schema",
  "$id",
  "$ref",
  "$defs",
  "title",
  "description",
  "type",
  "const",
  "enum",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "minItems",
  "minLength",
  "minimum",
  "oneOf",
]);

export function loadSchema(path = "schema/report.v1.json"): Schema {
  return JSON.parse(readFileSync(path, "utf8")) as Schema;
}

function typeOf(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  return typeof v;
}

function isType(v: unknown, t: string): boolean {
  const actual = typeOf(v);
  return actual === t || (t === "number" && actual === "integer");
}

/** Every problem of `value` against the schema, each as `path: what`. Empty when valid. */
export function validate(root: Schema, value: unknown): string[] {
  const out: string[] = [];
  const walk = (schema: Schema, v: unknown, path: string): void => {
    for (const k of Object.keys(schema)) {
      if (!KNOWN.has(k)) throw new Error(`schema keyword not supported by the test checker: ${k}`);
    }
    if (typeof schema["$ref"] === "string") {
      const ref = schema["$ref"];
      const m = /^#\/\$defs\/(.+)$/.exec(ref);
      const defs = root["$defs"] as Schema | undefined;
      const target = m === null || defs === undefined ? undefined : (defs[m[1] as string] as Schema | undefined);
      if (target === undefined) throw new Error(`unresolved $ref ${ref}`);
      walk(target, v, path);
    }
    if ("const" in schema && v !== schema["const"]) out.push(`${path}: must be ${JSON.stringify(schema["const"])}`);
    if (Array.isArray(schema["enum"]) && !schema["enum"].some((e) => e === v)) {
      out.push(`${path}: must be one of ${JSON.stringify(schema["enum"])}`);
    }
    if ("type" in schema) {
      const t = schema["type"];
      const types = Array.isArray(t) ? (t as string[]) : [t as string];
      if (!types.some((x) => isType(v, x))) {
        out.push(`${path}: type ${typeOf(v)}, expected ${types.join(" or ")}`);
        return;
      }
    }
    if (typeof v === "number" && typeof schema["minimum"] === "number" && v < schema["minimum"]) {
      out.push(`${path}: below ${schema["minimum"]}`);
    }
    if (typeof v === "string" && typeof schema["minLength"] === "number" && v.length < schema["minLength"]) {
      out.push(`${path}: shorter than ${schema["minLength"]}`);
    }
    if (Array.isArray(v)) {
      if (typeof schema["minItems"] === "number" && v.length < schema["minItems"]) {
        out.push(`${path}: fewer than ${schema["minItems"]} items`);
      }
      if (schema["items"] !== undefined) v.forEach((x, i) => walk(schema["items"] as Schema, x, `${path}[${i}]`));
    }
    if (typeof v === "object" && v !== null && !Array.isArray(v)) {
      const obj = v as Record<string, unknown>;
      const props = (schema["properties"] ?? {}) as Record<string, Schema>;
      for (const r of (schema["required"] ?? []) as string[]) {
        if (!Object.hasOwn(obj, r)) out.push(`${path}: missing key ${r}`);
      }
      for (const [k, x] of Object.entries(obj)) {
        const p = Object.hasOwn(props, k) ? props[k] : undefined;
        if (p !== undefined) walk(p, x, `${path}.${k}`);
        else if (schema["additionalProperties"] === false) out.push(`${path}: unexpected key ${k}`);
      }
    }
    if (Array.isArray(schema["oneOf"])) {
      const hits = (schema["oneOf"] as Schema[]).filter((s) => {
        const before = out.length;
        walk(s, v, path);
        const ok = out.length === before;
        out.length = before;
        return ok;
      });
      if (hits.length !== 1) out.push(`${path}: matches ${hits.length} of the oneOf alternatives`);
    }
  };
  walk(root, value, "$");
  return out;
}
