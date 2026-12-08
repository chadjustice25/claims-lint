import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "..", "..");
const cli = resolve(root, "dist", "cli.js");
const design = readFileSync(resolve(root, "docs", "DESIGN.md"), "utf8");
const PASS = "PASS claims-lint validate: 5 rules (5 approved, 0 candidate, 0 retired)";

const examples = [
  { name: "jane-doe", prefix: "JD-" },
  { name: "wrenfield-aq", prefix: "WL-" },
];

// The fenced block of `lang` that follows the first line naming `path`.
function designBlock(path: string, lang: string): string {
  const lines = design.split("\n");
  const at = lines.findIndex((l) => l.includes(path));
  if (at < 0) throw new Error(`DESIGN.md never names ${path}`);
  const open = lines.findIndex((l, i) => i > at && l === "```" + lang);
  if (open < 0) throw new Error(`no ${lang} block after ${path}`);
  const close = lines.findIndex((l, i) => i > open && l === "```");
  return lines.slice(open + 1, close).join("\n") + "\n";
}

describe.each(examples)("example $name", ({ name, prefix }) => {
  const dir = `examples/${name}`;

  it("validates with the design's result line", () => {
    const r = spawnSync("node", [cli, "validate", "--rules", `${dir}/rules.yaml`], {
      cwd: root,
      encoding: "utf8",
    });
    expect(r.status).toBe(0);
    expect(r.stdout.trimEnd().split("\n").at(-1)).toBe(PASS);
  });

  it("rules.yaml matches the DESIGN.md block", () => {
    expect(readFileSync(resolve(root, dir, "rules.yaml"), "utf8")).toBe(
      designBlock(`${dir}/rules.yaml`, "yaml"),
    );
  });

  it("LEDGER.md matches the DESIGN.md block", () => {
    expect(readFileSync(resolve(root, dir, "LEDGER.md"), "utf8")).toBe(
      designBlock(`${dir}/LEDGER.md`, "markdown"),
    );
  });

  it(`every rule id starts with ${prefix}`, () => {
    const text = readFileSync(resolve(root, dir, "rules.yaml"), "utf8");
    const ids = [...text.matchAll(/^ {2}- id: (\S+)/gm)].map((m) => m[1]);
    expect(ids.length).toBe(5);
    for (const id of ids) expect(id.startsWith(prefix)).toBe(true);
  });
});
