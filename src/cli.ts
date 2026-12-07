#!/usr/bin/env node
import { readFileSync } from "node:fs";

import { validateCommand } from "./commands/validate.js";
import type { CommandResult, Handler } from "./commands/validate.js";

function readVersion(): string {
  const url = new URL("../package.json", import.meta.url);
  const pkg = JSON.parse(readFileSync(url, "utf8")) as { version: string };
  return pkg.version;
}

// Later tasks add check, selftest, explain, drift as one entry each.
const commands: Record<string, Handler> = {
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

function run(argv: string[]): CommandResult {
  if (process.env["CLAIMS_LINT_TEST_FAULT"] === "1") {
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

function finish(result: CommandResult): void {
  const lines = [...(result.lines ?? []), result.line].map(oneLine);
  process.stdout.write(lines.join("\n") + "\n");
  process.exitCode = result.code;
}

function fault(e: unknown): void {
  const message = e instanceof Error ? e.message : String(e);
  finish({ line: `ERROR claims-lint: internal error: ${message}`, code: 3 });
}

process.on("uncaughtException", fault);
process.on("unhandledRejection", fault);

try {
  finish(run(process.argv.slice(2)));
} catch (e) {
  fault(e);
}
