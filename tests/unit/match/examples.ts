import { readFileSync } from "node:fs";
import { parse } from "yaml";

// Reads the fixtures of both example rules files, for tests that need real texts.

export interface ExampleFixture {
  file: string;
  ruleId: string;
  type: string;
  terms: string[];
  caseMode: "insensitive" | "sensitive";
  text: string;
  reason: string;
  format: string;
}

interface RawRule {
  id: string;
  type: string;
  case?: "insensitive" | "sensitive";
  terms?: string[];
  when?: string[];
  nouns?: string[];
  fixtures?: { must_fail?: { text: string; reason: string; format?: string }[] };
}

export const EXAMPLE_FILES = ["examples/jane-doe/rules.yaml", "examples/wrenfield-aq/rules.yaml"];

export function mustFailFixtures(): ExampleFixture[] {
  const out: ExampleFixture[] = [];
  for (const file of EXAMPLE_FILES) {
    const doc = parse(readFileSync(file, "utf8")) as {
      defaults: { case: "insensitive" | "sensitive" };
      rules: RawRule[];
    };
    for (const rule of doc.rules) {
      for (const f of rule.fixtures?.must_fail ?? []) {
        out.push({
          file,
          ruleId: rule.id,
          type: rule.type,
          terms: rule.terms ?? rule.when ?? rule.nouns ?? [],
          caseMode: rule.case ?? doc.defaults.case,
          text: f.text,
          reason: f.reason,
          format: f.format ?? "txt",
        });
      }
    }
  }
  return out;
}
