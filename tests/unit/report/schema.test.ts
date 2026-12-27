import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadSchema, validate } from "./schema.js";

const schema = loadSchema();

function sample(): Record<string, unknown> {
  return {
    tool: "claims-lint",
    version: "1.1.0",
    rules_file: "rules.yaml",
    result: "FAIL",
    exit_code: 1,
    counts: {
      errors: 1,
      advisories: 0,
      allowed: 1,
      files: 1,
      files_failed: 1,
      rules_run: 5,
      rules_candidate_skipped: 0,
      rules_retired_skipped: 0,
    },
    files: [
      {
        path: "a.md",
        scope: { mode: "whole_no_markers", ranges: [{ first_line: 1, last_line: 3 }], front_matter: null },
        segments: 2,
        words: 9,
        filters: [{ rule: "JD-002", filter: "only dated", lines: 0 }],
        findings: [
          {
            rule: "JD-001",
            severity: "error",
            line: 1,
            col: 3,
            end_line: 1,
            end_col: 18,
            reason: 'JD-001 forbidden term "single-handedly"',
            message: "m",
            source: { kind: "external", ref: "LEDGER.md" },
          },
        ],
        allowed: [{ allow_id: "JD-004-A1", rule: "JD-004", line: 2, col: 1 }],
      },
    ],
    errors: [],
  };
}

describe("T-OUT-06 the schema of the JSON report", () => {
  it("accepts a well-formed report", () => {
    expect(validate(schema, sample())).toEqual([]);
  });

  it("catches a changed key, at every level", () => {
    const a = sample();
    a["tools"] = a["tool"];
    delete a["tool"];
    expect(validate(schema, a)).toEqual(expect.arrayContaining(["$: missing key tool", "$: unexpected key tools"]));
    const b = sample();
    const f = (b["files"] as Record<string, unknown>[])[0] as Record<string, Record<string, unknown>[]>;
    const finding = f["findings"]?.[0] as Record<string, unknown>;
    finding["end_column"] = finding["end_col"];
    delete finding["end_col"];
    expect(validate(schema, b)).toEqual(
      expect.arrayContaining(["$.files[0].findings[0]: missing key end_col", "$.files[0].findings[0]: unexpected key end_column"]),
    );
    const c = sample();
    ((c["counts"] as Record<string, unknown>)["extra"]) = 1;
    expect(validate(schema, c)).toContain("$.counts: unexpected key extra");
  });

  it("catches a missing key, at every level", () => {
    const a = sample();
    delete (a["counts"] as Record<string, unknown>)["files_failed"];
    expect(validate(schema, a)).toContain("$.counts: missing key files_failed");
    const b = sample();
    const file = (b["files"] as Record<string, unknown>[])[0] as Record<string, unknown>;
    delete file["allowed"];
    expect(validate(schema, b)).toContain("$.files[0]: missing key allowed");
    const c = sample();
    delete c["errors"];
    expect(validate(schema, c)).toContain("$: missing key errors");
  });

  it("catches a wrong type", () => {
    const a = sample();
    (a["counts"] as Record<string, unknown>)["errors"] = "1";
    expect(validate(schema, a).join("\n")).toContain("$.counts.errors: type string, expected integer");
    const b = sample();
    b["files"] = {};
    expect(validate(schema, b).join("\n")).toContain("$.files: type object, expected array");
    const c = sample();
    c["exit_code"] = 2;
    expect(validate(schema, c).join("\n")).toContain("$.exit_code: must be one of [0,1,3]");
    const d = sample();
    ((d["files"] as Record<string, unknown>[])[0] as Record<string, unknown>)["scope"] = null;
    expect(validate(schema, d).join("\n")).toContain("$.files[0].scope: type null, expected object");
    const e = sample();
    (((e["files"] as Record<string, unknown>[])[0] as Record<string, Record<string, unknown>[]>)["findings"]?.[0] as Record<string, unknown>)["source"] = { kind: "external", row: "x" };
    expect(validate(schema, e).join("\n")).toContain("matches 0 of the oneOf alternatives");
  });

  it("throws on a schema keyword it does not know", () => {
    expect(() => validate({ type: "object", pattern: "x" } as never, {})).toThrow(/pattern/);
    expect(() => validate({ $ref: "#/$defs/nope" } as never, {})).toThrow(/unresolved/);
  });

  it("every object of the schema forbids extra keys", () => {
    const text = readFileSync("schema/report.v1.json", "utf8");
    const doc = JSON.parse(text) as unknown;
    const bad: string[] = [];
    const walk = (n: unknown, path: string): void => {
      if (Array.isArray(n)) n.forEach((x, i) => walk(x, `${path}[${i}]`));
      else if (typeof n === "object" && n !== null) {
        const o = n as Record<string, unknown>;
        if (o["type"] === "object" && o["additionalProperties"] !== false) bad.push(path);
        for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`);
      }
    };
    walk(doc, "$");
    expect(bad).toEqual([]);
  });
});
