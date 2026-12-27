import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const cli = resolve(__dirname, "..", "..", "dist", "cli.js");

// npx sets the executable bit only when it first links a package; with a cache from an
// earlier run it does not, so the build has to.
it("the built command runs by itself, as npx starts it", () => {
  const r = spawnSync(cli, ["validate", "--rules", "examples/jane-doe/rules.yaml"], { encoding: "utf8" });
  expect(r.error).toBeUndefined();
  expect(r.status).toBe(0);
  expect(r.stdout.trimEnd().split("\n").at(-1)).toMatch(/^PASS claims-lint validate: /);
});
