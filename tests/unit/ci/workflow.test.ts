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

  it("has one job whose run steps are exactly the steps whose commands exist, in order", () => {
    expect(jobs).toHaveLength(1);
    expect(runs.map((r) => String(r).split("\n")[0])).toEqual([
      "set -euo pipefail",
      "npm ci",
      "npm audit --omit=dev --audit-level=high",
      "npm run build",
      "npm run check",
      "npx --no-install claims-lint validate --rules examples/jane-doe/rules.yaml",
      "npx --no-install claims-lint validate --rules examples/wrenfield-aq/rules.yaml",
      "npx --no-install claims-lint selftest --rules examples/jane-doe/rules.yaml",
      "npx --no-install claims-lint selftest --rules examples/wrenfield-aq/rules.yaml",
      "scripts/expect-all.sh tests/meta tests/no-silent-zero tests/adversarial tests/golden",
      "scripts/expect.sh tests/golden/bad-resume.expected -- npx --no-install claims-lint check examples/jane-doe/samples/bad-resume.md --rules examples/jane-doe/rules.yaml",
      "scripts/expect.sh tests/golden/product-page.expected -- npx --no-install claims-lint check examples/wrenfield-aq/samples/product-page.md --rules examples/wrenfield-aq/rules.yaml",
      "node scripts/check-deps.js",
      'gitleaks git --no-banner --redact --log-opts="--all -m" .',
      "scripts/public-readiness.sh --ci",
    ]);
  });

  it("downloads gitleaks 8.30.1 before the tests, checks its SHA-256 and stops when it differs", () => {
    const install = String(runs[0]);
    expect(install).toContain("releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz");
    expect(install).toContain("551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb");
    expect(install).toMatch(/set -euo pipefail/);
    expect(install).toMatch(/sha256sum --check/);
    expect(install).toMatch(/>> "\$GITHUB_PATH"/);
    expect(runs.indexOf(install)).toBeLessThan(runs.indexOf("npm run check"));
  });

  it("T-RDY-05 (C-F5): scans every ref and shows a merge against each parent, so a secret that only a merge holds is seen", () => {
    const scan = runs.map(String).filter((r) => r.startsWith("gitleaks git"));
    expect(scan).toHaveLength(1);
    expect(scan[0]).toContain('--log-opts="--all -m"');
    expect(scan[0]).toContain("--redact");
    // The step is not skipped on a pull request.
    const step = steps.find((x) => String(x.run ?? "").startsWith("gitleaks git"));
    expect(step?.if).toBeUndefined();
  });

  it("leaves out only the readiness check on a pull request, and nothing on a push", () => {
    const conditional = steps.filter((s) => s.if !== undefined);
    expect(conditional.map((s) => [s.run, s.if])).toEqual([["scripts/public-readiness.sh --ci", "github.event_name == 'push'"]]);
  });

  it("does not run drift or the mutation check, which do not exist yet", () => {
    for (const r of runs) {
      expect(String(r)).not.toMatch(/\bdrift\b/);
      expect(String(r)).not.toContain("--mutate");
    }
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
    const named = runs.flatMap((r) => String(r).match(/(?:examples|tests|scripts)\/[\w./-]+/g) ?? []);
    expect(named.length).toBeGreaterThanOrEqual(2);
    for (const p of named) expect(existsSync(resolve(root, p)), p).toBe(true);
  });
});
