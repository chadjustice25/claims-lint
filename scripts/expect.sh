#!/usr/bin/env bash
# Runs one case: scripts/expect.sh CASE.expected -- COMMAND...
#
# CASE.expected holds `exit: N` and `last: LINE` (and a `command:` line, which
# is ignored here; expect-all.sh uses it). Blank lines and lines starting with
# `#` are ignored. COMMAND... is run as given. Its exit code must equal `exit:`
# and the last line of its stdout must equal `last:`, exactly.
#
# The last line printed is the result line. Exit 0 PASS, 1 FAIL, 3 ERROR.

error() {
  printf 'ERROR expect: %s\n' "$1"
  exit 3
}

if [ "$#" -lt 3 ] || [ "$2" != "--" ]; then
  error "usage: expect.sh CASE.expected -- COMMAND..."
fi

file=$1
shift 2

[ -f "$file" ] && [ -r "$file" ] || error "cannot read case file \"$file\""

name=$(basename "$file")
name=${name%.expected}

want_exit=""
want_last=""
have_last=0
while IFS= read -r line || [ -n "$line" ]; do
  line=${line%$'\r'}
  case "$line" in
    '#'*) continue ;;
  esac
  if [ -z "${line//[[:space:]]/}" ]; then
    continue
  fi
  case "$line" in
    command:*) ;;
    exit:*)
      value=${line#exit:}
      value=${value//[[:space:]]/}
      case "$value" in
        '' | *[!0-9]*) error "$file: malformed exit line \"$line\"" ;;
      esac
      want_exit=$value
      ;;
    last:*)
      value=${line#last:}
      want_last=${value# }
      have_last=1
      ;;
    *) error "$file: malformed line \"$line\"" ;;
  esac
done < "$file"

[ -n "$want_exit" ] || error "$file: no exit line"
[ "$have_last" -eq 1 ] || error "$file: no last line"

output=$("$@")
got_exit=$?
got_last=$(printf '%s\n' "$output" | tail -n 1)

if [ "$got_exit" -ne "$want_exit" ]; then
  printf 'FAIL expect: %s: expected exit %s, got %s\n' "$name" "$want_exit" "$got_exit"
  exit 1
fi
if [ "$got_last" != "$want_last" ]; then
  printf "FAIL expect: %s: last line differs: expected '%s', got '%s'\n" "$name" "$want_last" "$got_last"
  exit 1
fi
printf 'PASS expect: %s\n' "$name"
exit 0
