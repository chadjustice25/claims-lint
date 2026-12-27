#!/usr/bin/env node
import { checkCommand } from "./commands/check.js";
import { selftestCommand } from "./commands/selftest.js";
import { validateCommand } from "./commands/validate.js";
import type { CommandResult, Handler } from "./commands/validate.js";
import { readVersion } from "./commands/version.js";

// Later tasks add explain and drift as one entry each.
const commands: Record<string, Handler> = {
  check: checkCommand,
  selftest: selftestCommand,
  validate: validateCommand,
};

// Flags that act as complete commands.
const flagCommands: Record<string, Handler> = {
  "--version": (args) => {
    const extra = args[0];
    if (extra !== undefined) {
      return extra.startsWith("-")
        ? { line: `ERROR claims-lint: unknown flag "${extra}"`, code: 3 }
        : { line: `ERROR claims-lint: unexpected argument "${extra}"`, code: 3 };
    }
    return { line: `PASS claims-lint version: ${readVersion()}`, code: 0 };
  },
};

// Test-only (DESIGN.md 5.5). `1` throws inside `run`; `timer` and `reject` fail
// outside it, where only the two process listeners below can catch them.
const testFault = process.env["CLAIMS_LINT_TEST_FAULT"];

function run(argv: string[]): CommandResult {
  if (testFault === "1") {
    throw new Error("test fault");
  }
  const first = argv[0];
  if (first === undefined) {
    return { line: "ERROR claims-lint: no command given", code: 3 };
  }
  const flagHandler = Object.hasOwn(flagCommands, first)
    ? flagCommands[first]
    : undefined;
  if (flagHandler !== undefined) return flagHandler(argv.slice(1));
  if (first.startsWith("-")) {
    return { line: `ERROR claims-lint: unknown flag "${first}"`, code: 3 };
  }
  const handler = Object.hasOwn(commands, first) ? commands[first] : undefined;
  if (handler === undefined) {
    return { line: `ERROR claims-lint: unknown command "${first}"`, code: 3 };
  }
  return handler(argv.slice(1));
}

// Every printed line stays one physical line: control characters (U+0000 to
// U+001F and U+007F) are written as escapes. A backslash prints as itself.
function oneLine(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f]/g, (c) => {
    if (c === "\n") return "\\n";
    if (c === "\r") return "\\r";
    if (c === "\t") return "\\t";
    return "\\x" + (c.codePointAt(0) as number).toString(16).padStart(2, "0");
  });
}

// A reader that stops early (`check ... | head -1`) closes the pipe. That is the
// reader's choice, not a fault: stop writing and end with the code of the run.
let pipeClosed = false;
process.stdout.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code === "EPIPE" || e.code === "ERR_STREAM_DESTROYED") {
    pipeClosed = true;
    return;
  }
  throw e;
});

function finish(result: CommandResult): void {
  process.exitCode = result.code;
  if (pipeClosed) return;
  const lines = [...(result.lines ?? []), result.line].map(oneLine);
  process.stdout.write(lines.join("\n") + "\n");
}

let faulted = false;
function fault(e: unknown): void {
  // A fault while reporting a fault must not loop.
  if (faulted) {
    process.exitCode = 3;
    return;
  }
  faulted = true;
  const message = e instanceof Error ? e.message : String(e);
  finish({ line: `ERROR claims-lint: internal error: ${message}`, code: 3 });
}

process.on("uncaughtException", fault);
process.on("unhandledRejection", fault);

if (testFault === "timer") {
  setTimeout(() => {
    throw new Error("test fault (timer)");
  }, 0);
} else if (testFault === "reject") {
  void Promise.reject(new Error("test fault (reject)"));
} else {
  try {
    finish(run(process.argv.slice(2)));
  } catch (e) {
    fault(e);
  }
}
