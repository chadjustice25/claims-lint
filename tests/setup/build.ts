import { spawnSync } from "node:child_process";

// Build once before the suite so CLI tests spawn a fresh dist/cli.js.
export default function setup(): void {
  const r = spawnSync("npm", ["run", "build"], { encoding: "utf8" });
  if (r.status !== 0) {
    throw new Error(`npm run build failed:\n${r.stdout}\n${r.stderr}`);
  }
}
