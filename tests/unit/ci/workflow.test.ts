import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const root = resolve(__dirname, "..", "..", "..");
const workflow = parse(readFileSync(resolve(root, ".github", "workflows", "ci.yml"), "utf8")) as {
  on: Record<string, unknown>;
  permissions: unknown;
  jobs: Record<string, { steps: Array<Record<string, unknown>> }>;
};

const jobs = Object.values(workflow.jobs);
const steps = jobs[0]?.steps ?? [];
const runs = steps.filter((s) => "run" in s).map((s) => s.run);
const uses = steps.filter((s) => "uses" in s);

describe("ci workflow", () => {
  it("triggers on pull requests and pushes to main only", () => {
    expect(workflow.on).toEqual({ pull_request: null, push: { branches: ["main"] } });
  });

  it("grants only contents: read", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
  });

  it("has one job whose run steps are exactly the M0 steps, in order", () => {
    expect(jobs).toHaveLength(1);
    expect(runs).toEqual([
      "npm ci",
      "npm audit --omit=dev --audit-level=high",
      "npm run build",
      "npm run check",
      "npx --no-install claims-lint validate --rules examples/jane-doe/rules.yaml",
      "npx --no-install claims-lint validate --rules examples/wrenfield-aq/rules.yaml",
    ]);
  });

  it("pins exactly two actions, each to a full commit SHA", () => {
    expect(uses).toHaveLength(2);
    for (const s of uses) expect(String(s.uses)).toMatch(/@[0-9a-f]{40}$/);
    expect(uses.map((s) => String(s.uses).split("@")[0])).toEqual([
      "actions/checkout",
      "actions/setup-node",
    ]);
  });

  it("reads .nvmrc and fetches full history", () => {
    const [checkout, node] = uses as Array<{ with: Record<string, unknown> }>;
    expect(checkout?.with["fetch-depth"]).toBe(0);
    expect(node?.with["node-version-file"]).toBe(".nvmrc");
  });

  it("only names files that exist", () => {
    const named = runs.flatMap((r) => String(r).match(/examples\/\S+/g) ?? []);
    expect(named).toHaveLength(2);
    for (const p of named) expect(existsSync(resolve(root, p)), p).toBe(true);
  });
});
