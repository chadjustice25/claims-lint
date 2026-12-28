import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LOG, README, copyScripts, readSlowly, remove, runNode, taskFile, tempDir, write } from "./helpers.js";

// P12: scripts/check-provenance.js LOG..., on a README, work orders and logs
// that it makes itself. The shared fixture has two merged orders and one open.

let work = "";
let n = 0;
const PRIVATE_WORD = "quuxberry";

beforeAll(() => {
  work = tempDir("check-provenance-");
});
afterAll(() => remove(work));

function root(readme = README, tasks: Record<string, string> = {}): string {
  const dir = join(work, `r${++n}`);
  mkdirSync(dir);
  copyScripts(dir, ["check-provenance.js"]);
  write(dir, "README.md", readme);
  const all = { "001-first": "merged", "002-second": "merged", "003-not-merged": "open", ...tasks };
  for (const [id, status] of Object.entries(all)) write(dir, `docs/tasks/${id}.md`, taskFile(status));
  return dir;
}
function log(text: string): string {
  const path = join(work, `log${++n}.jsonl`);
  write(work, `log${n}.jsonl`, text);
  return path;
}
const run = (dir: string, ...logs: string[]) => runNode(dir, "check-provenance.js", logs);
const PASS = "PASS provenance: 2 orders, 3 attempts, 350 tokens match the log";

describe("P12 check-provenance.js: a README that matches the log", () => {
  it("passes for a file, for a folder of .jsonl files, and for two files that split the log", () => {
    const dir = root();
    const r = run(dir, log(LOG));
    expect([r.code, r.last]).toEqual([0, PASS]);
    const folder = join(work, "folder");
    mkdirSync(folder);
    write(folder, "a.jsonl", LOG.split("\n").slice(0, 2).join("\n") + "\n");
    write(folder, "b.jsonl", LOG.split("\n").slice(2).join("\n"));
    write(folder, "ignored.txt", "not json at all\n");
    expect(run(dir, folder).last).toBe(PASS);
    const a = log(LOG.split("\n").slice(0, 2).join("\n") + "\n");
    const b = log(LOG.split("\n").slice(2).join("\n"));
    expect(run(dir, a, b).last).toBe(PASS);
  });

  it("takes an order with no attempts as 0 and -", () => {
    const readme = README.replace("| 2 | 250 |", "| 0 | - |").replace("**3** | **350**", "**1** | **100**");
    const dir = root(readme);
    const only1 = log(JSON.stringify({ record_type: "attempt", task_id: "001-first", usage: { total_tokens: 100 } }) + "\n");
    expect(run(dir, only1).last).toBe("PASS provenance: 2 orders, 1 attempts, 100 tokens match the log");
    expect(run(dir, log(LOG)).last).toMatch(/^FAIL provenance: /);
  });

  it("works from any directory (the root is the script's)", () => {
    const dir = root();
    expect(run(dir, log(LOG)).code).toBe(0);
  });
});

describe("P12 check-provenance.js: each way the README can be wrong is a FAIL", () => {
  const fail = (readme: string, text = LOG, tasks: Record<string, string> = {}) => {
    const r = run(root(readme, tasks), log(text));
    expect(r.code).toBe(1);
    return r.last;
  };

  it("a missing row", () => {
    expect(fail(README.replace("| [002](docs/tasks/002-second.md) | Second | 2 | 250 |\n", "").replace("**3** | **350**", "**1** | **100**"))).toBe(
      "FAIL provenance: 1 problem (first: order 002: merged, but no row in the README table)",
    );
  });

  it("an extra row, for an open order and for an order that does not exist", () => {
    expect(fail(README.replace("| **Total**", "| [003](docs/tasks/003-not-merged.md) | Third | 0 | - |\n| **Total**"))).toBe(
      "FAIL provenance: 1 problem (first: row 003: that order is not merged)",
    );
    expect(fail(README.replace("| **Total**", "| [009](docs/tasks/009-x.md) | Nine | 0 | - |\n| **Total**"))).toBe(
      "FAIL provenance: 1 problem (first: row 009: there is no such work order)",
    );
    expect(fail(README.replace("| **Total**", "| [002](docs/tasks/002-second.md) | Again | 0 | - |\n| **Total**"))).toMatch(/more than one row/);
  });

  it("a wrong token figure", () => {
    expect(fail(README.replace("| 2 | 250 |", "| 2 | 251 |").replace("**350**", "**351**"))).toBe(
      "FAIL provenance: 1 problem (first: order 002: the README says 251 tokens, the log holds 250)",
    );
  });

  it("a wrong number of attempts", () => {
    expect(fail(README.replace("| 2 | 250 |", "| 3 | 250 |").replace("**3**", "**4**"))).toBe(
      "FAIL provenance: 1 problem (first: order 002: the README says 3 attempts, the log holds 2)",
    );
  });

  it("a wrong total, in attempts and in tokens, and a missing total", () => {
    expect(fail(README.replace("**3** | **350**", "**3** | **351**"))).toBe("FAIL provenance: 1 problem (first: Total: 351 tokens, the rows add up to 350)");
    expect(fail(README.replace("**3** | **350**", "**4** | **350**"))).toBe("FAIL provenance: 1 problem (first: Total: 4 attempts, the rows add up to 3)");
    expect(fail(README.replace(/\| \*\*Total\*\*.*\n/, ""))).toBe("FAIL provenance: 1 problem (first: README table: no Total row)");
  });

  it("a row that links to another file, tokens with no attempts, and a dash where attempts exist", () => {
    expect(fail(README.replace("002-second.md", "002-other.md"))).toMatch(/order 002: the row links to "docs\/tasks\/002-other.md"/);
    const readme = README.replace("| 2 | 250 |", "| 0 | 0 |");
    const text = JSON.stringify({ record_type: "attempt", task_id: "001-first", usage: { total_tokens: 100 } }) + "\n";
    expect(fail(readme.replace("**3** | **350**", "**1** | **100**"), text)).toMatch(/order 002: no attempts, so the tokens must be "-"/);
    expect(fail(README.replace("| 1 | 100 |", "| 1 | - |").replace("**350**", "**250**"))).toMatch(/order 001: the README says - tokens, the log holds 100/);
  });

  it("an attempt the log does not hold, and a record of another type that is not counted", () => {
    const text = LOG.split("\n").filter((l) => !l.includes('"total_tokens":150')).join("\n");
    expect(fail(README, text)).toMatch(/order 002: the README says 2 attempts, the log holds 1/);
    const noted = LOG + JSON.stringify({ record_type: "note", task_id: "001-first", usage: { total_tokens: 7 } }) + "\n";
    expect(run(root(), log(noted)).code).toBe(0);
  });

  it("T-RDY-18 (C-F18): a row that cannot be read is a FAIL that quotes only its number in the table", () => {
    const bad = (from: string, to: string) => {
      const r = run(root(README.replace(from, to)), log(LOG));
      expect(r.code).toBe(1);
      expect(r.stdout).not.toContain("lots");
      expect(r.stdout).not.toContain("secretword");
      return r.last;
    };
    expect(bad("| 1 | 100 |", "| 1 | lots |")).toMatch(/^FAIL provenance: \d+ problems? \(first: row 3 of the table cannot be read\)$/);
    expect(bad("| 1 | 100 |", "| secretword | 100 |")).toMatch(/row 3 of the table cannot be read/);
    expect(bad("| First | 1 | 100 |", "| First | 1 | 100 | extra |")).toMatch(/row 3 of the table cannot be read/);
  });

  it("T-RDY-18 (C-F18): an extra row without a link, in the form of the others, is a FAIL, and so is the total it would change", () => {
    const readme = README.replace("| **Total**", "| 022 | AQ-2 | 1 | 123 |\n| **Total**");
    const r = run(root(readme), log(LOG));
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("row 5 of the table cannot be read");
    expect(r.last).toMatch(/^FAIL provenance: /);
    // A second line of dashes is not the line under the header.
    const dashes = run(root(README.replace("| **Total**", "| --- | --- | --- | --- |\n| **Total**")), log(LOG));
    expect([dashes.code, dashes.last]).toEqual([1, "FAIL provenance: 1 problem (first: row 5 of the table cannot be read)"]);
    // The neighbouring case: the table as it is passes.
    expect(run(root(), log(LOG)).code).toBe(0);
  });

  it("T-RDY-19 (C-F19): two work orders with one number are a FAIL, naming the number and neither file", () => {
    const dir = root(README, { "002-twin-of-the-second": "merged" });
    const r = run(dir, log(LOG));
    expect(r.code).toBe(1);
    expect(r.last).toBe("FAIL provenance: 1 problem (first: order 002: 2 work orders have this number)");
    expect(r.stdout).not.toContain("twin");
    // An open order that shares a number with a merged one is the same fault.
    const open = run(root(README, { "001-reused": "open" }), log(LOG));
    expect([open.code, open.last]).toEqual([1, "FAIL provenance: 1 problem (first: order 001: 2 work orders have this number)"]);
  });

  it("a merged order that gains a row only when its status is merged", () => {
    expect(fail(README, LOG, { "003-not-merged": "merged" })).toMatch(/order 003: merged, but no row/);
  });
});

describe("P12 check-provenance.js: what it cannot judge is an ERROR", () => {
  const error = (dir: string, ...logs: string[]) => {
    const r = run(dir, ...logs);
    expect(r.code).toBe(3);
    return r.last;
  };

  it("T-RDY-04 (C-F4): a log line that is not JSON is named by the log's number and the line, with no path and none of its text", () => {
    const path = log(`${LOG}this is not json ${PRIVATE_WORD}\n`);
    const r = run(root(), path);
    expect(r.code).toBe(3);
    expect(r.last).toBe("ERROR provenance: log 1, line 6 is not JSON");
    expect(r.stdout + r.stderr).not.toContain(path);
    expect(r.stdout + r.stderr).not.toContain("check-provenance-");
    expect(r.stdout + r.stderr).not.toContain(PRIVATE_WORD);
    expect(r.stdout + r.stderr).not.toContain("this is not json");
  });

  it("a blank line, a line of JSON that is not a record, and an attempt without figures", () => {
    const blank = log(`${LOG}\n${LOG}`);
    expect(error(root(), blank)).toBe("ERROR provenance: log 1, line 6 is not JSON");
    const array = log(`${LOG}[1,2]\n`);
    expect(error(root(), array)).toBe("ERROR provenance: log 1, line 6 is JSON but not a record (an object)");
    const bare = log(`${LOG}7\n`);
    expect(error(root(), bare)).toMatch(/line 6 is JSON but not a record/);
    const noUsage = log(`${LOG}${JSON.stringify({ record_type: "attempt", task_id: "001-first" })}\n`);
    expect(error(root(), noUsage)).toBe("ERROR provenance: log 1, line 6 is an attempt record without a task_id and a usage.total_tokens");
    const text = log(`${LOG}${JSON.stringify({ record_type: "attempt", task_id: "001-first", usage: { total_tokens: "12" } })}\n`);
    expect(error(root(), text)).toMatch(/line 6 is an attempt record without/);
  });

  it("T-RDY-04 (C-F4): a bad line is named by the number of its log in sorted order, whatever the order of the arguments", () => {
    const a = log(LOG);
    const b = log(`{"a":1}\n{broken ${PRIVATE_WORD}\n`);
    const [first, second] = [a, b].sort();
    const r = run(root(), second as string, first as string);
    expect(r.last).toBe(`ERROR provenance: log ${[a, b].sort().indexOf(b) + 1}, line 2 is not JSON`);
    expect(r.stdout + r.stderr).not.toContain(PRIVATE_WORD);
    expect(r.stdout + r.stderr).not.toContain(b);
  });

  it("T-RDY-04 (C-F4): a log that is a folder is numbered by its .jsonl files in sorted order, and no path or file name is printed", () => {
    const folder = join(work, `secret-folder-${PRIVATE_WORD}`);
    mkdirSync(folder);
    write(folder, "a-one.jsonl", LOG);
    write(folder, `b-${PRIVATE_WORD}.jsonl`, '{"a":1}\n{broken\n');
    const r = run(root(), folder);
    expect(r.last).toBe("ERROR provenance: log 2, line 2 is not JSON");
    expect(r.stdout + r.stderr).not.toContain(PRIVATE_WORD);
    expect(run(root(), join(work, `missing-${PRIVATE_WORD}`)).stdout).not.toContain(PRIVATE_WORD);
    expect(run(root(), join(work, `missing-${PRIVATE_WORD}`)).last).toBe("ERROR provenance: cannot read the log");
  });

  it("an empty log, a missing log, an empty folder and no argument", () => {
    expect(error(root(), log(""))).toBe("ERROR provenance: the log holds no records, so nothing was checked");
    expect(error(root(), join(work, "nothing-here"))).toBe("ERROR provenance: cannot read the log");
    const empty = join(work, "empty-folder");
    mkdirSync(empty);
    expect(error(root(), empty)).toMatch(/holds no \.jsonl file$/);
    expect(error(root())).toBe("ERROR provenance: usage: check-provenance.js LOG...");
  });

  it("a README without the section, a work order without a status, and no merged order", () => {
    expect(error(root("# x\n\n## Other\n"), log(LOG))).toBe("ERROR provenance: README.md has no `## How this was built` section");
    const dir = root();
    write(dir, "docs/tasks/004-nostatus.md", "# no status line\n");
    expect(error(dir, log(LOG))).toBe("ERROR provenance: docs/tasks/004-nostatus.md has no **Status:** line");
    const none = root(README, { "001-first": "open", "002-second": "open" });
    expect(error(none, log(LOG))).toBe("ERROR provenance: no work order in docs/tasks has status merged, so nothing was checked");
  });


  it("reads the section only up to the next heading", () => {
    const dir = root(README + "\n## After\n\n| [007](docs/tasks/007-x.md) | X | 5 | 5 |\n");
    expect(run(dir, log(LOG)).code).toBe(0);
  });
});

describe("P12 check-provenance.js: a slow reader", () => {
  it("gets the whole output, the result line included", () => {
    const row = "| [001](docs/tasks/001-first.md) | First | 1 | 100 |\n";
    const dir = root(README.replace(row, row.repeat(3001)));
    const r = readSlowly(dir, "check-provenance.js", [log(LOG)]);
    expect(r.lines.length).toBeGreaterThan(3000);
    expect(r.last).toMatch(/^FAIL provenance: 30\d\d problems \(first: order 001: more than one row/);
  });
});
