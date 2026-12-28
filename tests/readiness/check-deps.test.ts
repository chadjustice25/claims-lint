import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REPO, copyScripts, readSlowly, readText, remove, runNode, tempDir, write } from "./helpers.js";

// T-NET-01 (zero model calls, no network; a partial check, labelled as such in
// the README) and P11: scripts/check-deps.js. Each case runs the script on a
// folder it made itself: a package.json, a package-lock.json and a src/.

const APPROVED = ["mdast-util-from-markdown", "mdast-util-gfm-table", "micromark-extension-gfm-table", "yaml"];
let work = "";
let n = 0;

beforeAll(() => {
  work = tempDir("check-deps-");
});
afterAll(() => remove(work));

function deps(list: string[]): Record<string, string> {
  return Object.fromEntries(list.map((d) => [d, "1.0.0"]));
}

/** The lock entry of a registry package, as npm writes it. */
function entry(d: string, version = "1.0.0"): Record<string, unknown> {
  const base = d.includes("/") ? d.slice(d.indexOf("/") + 1) : d;
  return { version, resolved: `https://registry.npmjs.org/${d}/-/${base}-${version}.tgz`, integrity: "sha512-AAAA" };
}

function lockOf(root: Record<string, unknown>, names: string[] = APPROVED, change: (d: string, e: Record<string, unknown>) => Record<string, unknown> = (_d, e) => e): string {
  const packages: Record<string, unknown> = { "": { name: "x", ...root } };
  for (const d of names) packages[`node_modules/${d}`] = change(d, entry(d));
  return JSON.stringify({ name: "x", lockfileVersion: 3, packages });
}

function fixture(opts: { pkg?: string[]; lock?: string[]; lockVersions?: Record<string, string> } = {}): string {
  const dir = join(work, `f${++n}`);
  mkdirSync(dir);
  copyScripts(dir, ["check-deps.js"]);
  const pkg = { name: "x", private: true, type: "module", dependencies: deps(opts.pkg ?? APPROVED), devDependencies: { vitest: "1" } };
  write(dir, "package.json", JSON.stringify(pkg));
  write(dir, "package-lock.json", lockOf({ dependencies: { ...deps(opts.lock ?? APPROVED), ...(opts.lockVersions ?? {}) } }));
  write(dir, "src/main.ts", 'import { parse } from "yaml";\nexport const x = parse;\n');
  return dir;
}

const check = (dir: string) => runNode(dir, "check-deps.js", []);

describe("T-NET-01: runtime dependencies are exactly the approved four", () => {
  it("passes on this repository", () => {
    const r = runNode(REPO, "check-deps.js", []);
    expect(r.code).toBe(0);
    expect(r.last).toMatch(/^PASS check-deps: 4 runtime dependencies, \d+ source files, no network use found$/);
  });

  it("passes on a clean folder, with the exact last line", () => {
    const r = check(fixture());
    expect([r.code, r.last]).toEqual([0, "PASS check-deps: 4 runtime dependencies, 1 source files, no network use found"]);
  });

  it("fails for a fifth dependency in package.json", () => {
    const r = check(fixture({ pkg: [...APPROVED, "left-pad"] }));
    expect(r.code).toBe(1);
    expect(r.stdout).toContain('package.json: runtime dependency "left-pad" is not approved');
    expect(r.last).toBe('FAIL check-deps: 1 problem (first: package.json: runtime dependency "left-pad" is not approved (DESIGN.md 9.1))');
  });

  it("fails for a dependency that is missing from package.json", () => {
    const r = check(fixture({ pkg: APPROVED.slice(1) }));
    expect(r.code).toBe(1);
    expect(r.last).toBe('FAIL check-deps: 1 problem (first: package.json: approved runtime dependency "mdast-util-from-markdown" is missing)');
  });

  it("fails for a dependency that is only in the lock file, and one missing from the lock file", () => {
    const extra = check(fixture({ lock: [...APPROVED, "left-pad"] }));
    expect(extra.code).toBe(1);
    expect(extra.last).toBe('FAIL check-deps: 1 problem (first: package-lock.json: runtime dependency "left-pad" is not approved (DESIGN.md 9.1))');
    const missing = check(fixture({ lock: APPROVED.slice(0, 3) }));
    expect(missing.code).toBe(1);
    expect(missing.last).toBe('FAIL check-deps: 1 problem (first: package-lock.json: approved runtime dependency "yaml" is missing)');
  });

  it("fails when the two files name different versions of an approved dependency", () => {
    const r = check(fixture({ lockVersions: { yaml: "2.0.0" } }));
    expect(r.code).toBe(1);
    expect(r.last).toBe('FAIL check-deps: 1 problem (first: "yaml" is "1.0.0" in package.json and "2.0.0" in package-lock.json)');
  });

  it("fails for optional and peer dependencies, in either file", () => {
    const a = fixture();
    write(a, "package.json", JSON.stringify({ private: true, dependencies: deps(APPROVED), optionalDependencies: { x: "1" } }));
    expect(check(a).last).toBe('FAIL check-deps: 1 problem (first: package.json: "optionalDependencies" is not empty)');
    const b = fixture();
    write(b, "package-lock.json", lockOf({ dependencies: deps(APPROVED), peerDependencies: { x: "1" } }));
    expect(check(b).last).toBe('FAIL check-deps: 1 problem (first: package-lock.json: "peerDependencies" is not empty)');
  });

  it("is an ERROR, not a pass, when it cannot read what it checks", () => {
    const noSrc = fixture();
    rmSync(join(noSrc, "src"), { recursive: true });
    expect(check(noSrc).last).toBe("ERROR check-deps: there is no src/ folder to check");
    const empty = fixture();
    rmSync(join(empty, "src", "main.ts"));
    expect(check(empty).last).toBe("ERROR check-deps: src/ holds no files, so nothing was checked");
    const noPkg = fixture();
    rmSync(join(noPkg, "package.json"));
    expect(check(noPkg).last).toBe("ERROR check-deps: cannot read package.json");
    const bad = fixture();
    write(bad, "package-lock.json", "{");
    expect(check(bad).last).toBe("ERROR check-deps: package-lock.json is not valid JSON");
    const noRoot = fixture();
    write(noRoot, "package-lock.json", JSON.stringify({ packages: {} }));
    expect(check(noRoot).code).toBe(3);
    for (const dir of [noSrc, empty, noPkg, bad, noRoot]) expect(check(dir).code).toBe(3);
  });
});

describe("T-NET-01 (C-F13): the package behind a dependency name is the approved one", () => {
  const withSpec = (spec: string, d = "yaml") => {
    const dir = fixture();
    const pkg = JSON.parse(readText(dir, "package.json"));
    pkg.dependencies[d] = spec;
    write(dir, "package.json", JSON.stringify(pkg));
    write(dir, "package-lock.json", lockOf({ dependencies: { ...deps(APPROVED), [d]: spec } }));
    return dir;
  };

  it("T-NET-01 (C-F13): refuses an alias, an address, a git or file source, a tag and a link, in both files", () => {
    for (const spec of ["npm:typescript@7.0.2", "https://example.test/yaml.tgz", "git+https://example.test/yaml.git", "github:eemeli/yaml", "eemeli/yaml", "file:../yaml", "link:../yaml", "workspace:*", "latest", "", "1.0.0 || npm:x@1", ">=1.0.0 latest"]) {
      const r = check(withSpec(spec));
      expect([spec, r.code]).toEqual([spec, 1]);
      expect(r.stdout).toContain('package.json: "yaml" is not a version range from the npm registry');
      expect(r.stdout).toContain('package-lock.json: "yaml" is not a version range from the npm registry');
    }
  });

  it("T-NET-01 (C-F13): accepts the forms of a registry version range", () => {
    for (const spec of ["1.0.0", "^1.0.0", "~1.2", ">=1.0.0 <2", "1.x", "*", "1.0.0 - 2.0.0", "^1.0.0 || ^2.0.0", "2.0.0-beta.1", "v1.0.0"]) {
      const dir = withSpec(spec);
      expect([spec, check(dir).last]).toEqual([spec, "PASS check-deps: 4 runtime dependencies, 1 source files, no network use found"]);
    }
  });

  it("T-NET-01 (C-F13): fails when the lock entry is another package with the right key (its name field, its address, or a link)", () => {
    const other = (change: (e: Record<string, unknown>) => Record<string, unknown>, what: string) => {
      const dir = fixture();
      write(dir, "package-lock.json", lockOf({ dependencies: deps(APPROVED) }, APPROVED, (d, e) => (d === "yaml" ? change(e) : e)));
      const r = check(dir);
      expect([what, r.code]).toEqual([what, 1]);
      return r.last;
    };
    expect(other((e) => ({ ...e, name: "typescript" }), "name")).toBe('FAIL check-deps: 1 problem (first: package-lock.json: the entry for "yaml" is another package (it says it is "typescript"))');
    expect(other((e) => ({ ...e, resolved: "https://registry.npmjs.org/typescript/-/typescript-1.0.0.tgz" }), "resolved")).toMatch(/does not resolve to the registry package of that name/);
    expect(other((e) => ({ ...e, resolved: "https://example.test/yaml/-/yaml-1.0.0.tgz" }), "host")).toMatch(/does not resolve to the registry package of that name/);
    expect(other((e) => ({ ...e, resolved: undefined }), "no address")).toMatch(/does not resolve to the registry package of that name/);
    expect(other((e) => ({ link: true, resolved: "../yaml" }), "link")).toMatch(/has no registry version/);
    expect(other((e) => ({ ...e, link: true }), "a link with all the rest right")).toMatch(/has no registry version/);
    expect(other((e) => ({ ...e, integrity: undefined }), "integrity")).toMatch(/has no integrity hash/);
  });

  it("T-NET-01 (C-F13): fails when the lock file has no entry for a dependency", () => {
    const dir = fixture();
    write(dir, "package-lock.json", lockOf({ dependencies: deps(APPROVED) }, APPROVED.filter((d) => d !== "yaml")));
    expect(check(dir).last).toBe('FAIL check-deps: 1 problem (first: package-lock.json: no entry node_modules/yaml, so the package cannot be identified)');
  });
});

describe("T-NET-01: network use in src/", () => {
  const MODULES = ["http", "https", "http2", "net", "tls", "dns", "dgram", "dns/promises", "http2/compat"];
  const FORMS: Array<[string, (m: string) => string]> = [
    ["import default", (m) => `import x from "${m}";\nexport { x };\n`],
    ["side-effect import", (m) => `import "${m}";\n`],
    ["import type", (m) => `import type { T } from "${m}";\nexport type U = T;\n`],
    ["export star", (m) => `export * from "${m}";\n`],
    ["export names", (m) => `export { a, b } from '${m}';\n`],
    ["dynamic import", (m) => `export const f = async () => (await import("${m}")).default;\n`],
    ["dynamic import, template", (m) => `export const f = () => import(\`${m}\`);\n`],
    ["require", (m) => `const r = require("${m}");\nexport { r };\n`],
    ["import equals require", (m) => `import x = require("${m}");\nexport { x };\n`],
  ];
  const OTHERS: Array<[string, string]> = [
    ["fetch call", 'export const f = () => fetch("https://x.test");\n'],
    ["fetch with a space", "export const f = () => fetch (u);\n"],
    ["fetch passed as a value", "export const g = [fetch];\n"],
    ["globalThis.fetch", 'export const f = globalThis.fetch("u");\n'],
    ['globalThis["fetch"]', 'export const f = globalThis["fetch"]("u");\n'],
    ["a fetch method", "export const f = (c: any) => c.fetch(1);\n"],
    ["new WebSocket", 'export const w = new WebSocket("wss://x.test");\n'],
    ["globalThis.WebSocket", "export const w = globalThis.WebSocket;\n"],
    ["XMLHttpRequest", "export const x = new XMLHttpRequest();\n"],
    ["EventSource", 'export const e = new EventSource("u");\n'],
    ["import with a computed specifier", "export const f = (m: string) => import(m);\n"],
    ["import with a joined specifier", 'export const f = () => import("ht" + "tp");\n'],
    ["require with a computed specifier", "const r = require(name);\nexport { r };\n"],
    ["a specifier written with an escape", 'import x from "ht\\x74p";\nexport { x };\n'],
    ["a variable that holds the name", 'const m = "node:http";\nexport { m };\n'],
  ];

  it("reports each kind of import, each module with and without node:, and each other form", () => {
    const dir = fixture();
    const wanted: string[] = [];
    let i = 0;
    for (const m of MODULES) {
      for (const prefix of ["", "node:"]) {
        for (const [, make] of FORMS) {
          const file = `src/f${i++}.ts`;
          write(dir, file, make(prefix + m));
          wanted.push(file);
        }
      }
    }
    for (const [, text] of OTHERS) {
      const file = `src/f${i++}.ts`;
      write(dir, file, text);
      wanted.push(file);
    }
    write(dir, "src/deep/er/g.ts", 'import "node:net";\n');
    wanted.push("src/deep/er/g.ts");
    const r = check(dir);
    expect(r.code).toBe(1);
    const missed = wanted.filter((f) => !r.stdout.includes(`  ${f}:`));
    expect(missed).toEqual([]);
    expect(r.last).toMatch(/^FAIL check-deps: \d+ problems \(first: /);
    expect(wanted.length).toBe(MODULES.length * 2 * FORMS.length + OTHERS.length + 1);
  });

  it("gives a slow reader the whole output, the result line included", () => {
    const dir = fixture();
    write(dir, "src/many.ts", 'import "node:net";\n'.repeat(4000));
    const r = readSlowly(dir, "check-deps.js", []);
    expect(r.lines).toHaveLength(4001);
    expect(r.last).toMatch(/^FAIL check-deps: 4000 problems \(first: /);
  });

  it("keeps its exit code when the reader goes away before the end", () => {
    const dir = fixture();
    write(dir, "src/many.ts", 'import "node:net";\n'.repeat(4000));
    const script = join(dir, "scripts", "check-deps.js");
    const r = spawnSync("bash", ["-c", '"$0" "$1" | true; echo "${PIPESTATUS[0]}"', process.execPath, script], { encoding: "utf8" });
    expect([r.stdout, r.stderr]).toEqual(["1\n", ""]);
  });

  it("reports one file per case, so none of the forms passes only because of another", () => {
    // Every form alone in a folder, a sample of the matrix, run one by one.
    for (const [label, make] of [FORMS[0]!, FORMS[5]!, FORMS[7]!, FORMS[3]!]) {
      const dir = fixture();
      write(dir, "src/x.ts", make("node:dns/promises"));
      const r = check(dir);
      expect([label, r.code]).toEqual([label, 1]);
      expect(r.last).toBe(`FAIL check-deps: 1 problem (first: src/x.ts:1: names the network module "node:dns/promises")`);
    }
    for (const [label, text] of [OTHERS[0]!, OTHERS[6]!]) {
      const dir = fixture();
      write(dir, "src/x.ts", text);
      expect([label, check(dir).code]).toEqual([label, 1]);
    }
  });

  it("does not report look-alikes: other module names, URLs, words that contain fetch or net", () => {
    const dir = fixture();
    write(
      dir,
      "src/ok.ts",
      [
        'import fs from "node:fs";',
        'import path from "node:path";',
        'import { x } from "./http-utils.js";',
        'import("./local.js");',
        'const r = require("yaml");',
        'const url = "https://example.com/a";',
        'const prefetchSize = 1; const fetcher = 2; const netTotal = 3; const dnsName = "a";',
        'const t = "net worth, dns of the day";',
        "export { fs, path, x, r, url, prefetchSize, fetcher, netTotal, dnsName, t };",
        "",
      ].join("\n"),
    );
    const r = check(dir);
    expect([r.code, r.last]).toEqual([0, "PASS check-deps: 4 runtime dependencies, 2 source files, no network use found"]);
  });

  it("names the file and line of a finding and prints none of its text", () => {
    const dir = fixture();
    write(dir, "src/x.ts", 'const a = 1;\n\nimport x from "node:tls";\n');
    const r = check(dir);
    expect(r.stdout).toBe(
      '  src/x.ts:3: names the network module "node:tls"\n' +
        'FAIL check-deps: 1 problem (first: src/x.ts:3: names the network module "node:tls")\n',
    );
  });

  it("reads the files of src/ and nothing outside it", () => {
    const dir = fixture();
    write(dir, "other/x.ts", 'import "node:http";\n');
    write(dir, "src/readme.md", "plain\n");
    expect(check(dir).code).toBe(0);
    expect(readText(dir, "src/main.ts")).toContain("yaml");
    writeFileSync(join(dir, "src", "z.mjs"), 'import "node:http";\n');
    expect(check(dir).code).toBe(1);
  });
});
