#!/usr/bin/env node
import { readFileSync } from "node:fs";

// Exit codes (DESIGN.md 5.5): 0 PASS, 1 FAIL, 3 ERROR. Nothing else.
type ExitCode = 0 | 1 | 3;

interface CommandResult {
  line: string;
  code: ExitCode;
}

type Handler = (args: string[]) => CommandResult;

function readVersion(): string {
  const url = new URL("../package.json", import.meta.url);
  const pkg = JSON.parse(readFileSync(url, "utf8")) as { version: string };
  return pkg.version;
}

// Later tasks add validate, check, selftest, explain, drift as one entry each.
const commands: Record<string, Handler> = {};

// Flags that act as complete commands.
const flagCommands: Record<string, Handler> = {
  "--version": () => ({
    line: `PASS claims-lint version: ${readVersion()}`,
    code: 0,
  }),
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

function finish(result: CommandResult): void {
  process.stdout.write(result.line + "\n");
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
