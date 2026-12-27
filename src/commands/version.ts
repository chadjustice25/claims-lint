import { readFileSync } from "node:fs";

/** The version in package.json, which sits two folders above this file in `src` and in `dist`. */
export function readVersion(): string {
  const url = new URL("../../package.json", import.meta.url);
  const pkg = JSON.parse(readFileSync(url, "utf8")) as { version: string };
  return pkg.version;
}
