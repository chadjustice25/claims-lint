// The three rules every flag that takes a value follows (DESIGN.md 5.1, T-EXIT-05):
// the word after the flag is its value, whatever it starts with; a missing or
// empty value, and a second use of the flag, are errors.

export type FlagValue = { ok: true; value: string } | { ok: false; message: string };

/** `name` is the value's name in the usage line (`FILE`, `PATH`, `ID,...`). */
export function flagValue(
  command: string,
  flag: string,
  name: string,
  value: string | undefined,
  seen: boolean,
): FlagValue {
  if (seen) return { ok: false, message: `${command} takes one ${flag} ${name}` };
  if (value === undefined || value === "") return { ok: false, message: `${command} needs ${flag} ${name}` };
  return { ok: true, value };
}
