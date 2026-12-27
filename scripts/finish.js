// The end of a check script: all of its output at once, then the exit code.
//
// process.stdout.write followed by process.exit loses what a slow reader has
// not taken yet, and the result line is the last thing written. Here the
// output is written in full before the process ends.

import { writeSync } from "node:fs";

export function finish(code, lines) {
  const bytes = Buffer.from(lines.join("\n") + "\n");
  let at = 0;
  while (at < bytes.length) {
    try {
      at += writeSync(1, bytes, at);
    } catch (e) {
      if (e.code === "EAGAIN") {
        // The reader is slow: wait a little and go on.
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
        continue;
      }
      // The reader has gone: the exit code still says what was found.
      // Any other failure means that the result could not be given.
      process.exit(e.code === "EPIPE" ? code : 3);
    }
  }
  process.exit(code);
}
