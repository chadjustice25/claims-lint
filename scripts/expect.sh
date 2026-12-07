#!/usr/bin/env bash
# Runs one case: scripts/expect.sh CASE.expected -- COMMAND...
#
# CASE.expected holds `exit: N` (one decimal number, 0 to 255) and `last: LINE`
# (and a `command:` line, which is ignored here; expect-all.sh uses it). Blank
# lines and lines starting with `#` are ignored. A second `exit:` or `last:`
# line is an error. COMMAND... is run as given. Its exit code must equal
# `exit:` and the last line of its stdout must equal `last:`, exactly.
#
# The last line of stdout is the text after the last newline that ends a line
# (or, when stdout does not end in a newline, the text after the last newline).
# Stdout goes to a temporary file and is compared as bytes, so a blank last
# line, a NUL byte or a missing final newline is seen, not hidden.
#
# The last line printed is the result line. Exit 0 PASS, 1 FAIL, 3 ERROR.

# An inherited `errexit` or `nounset` (SHELLOPTS) must not change the exit
# codes below, and an exported CDPATH must not change any `cd`.
set +e +u
unset CDPATH
export LC_ALL=C

error() {
  printf 'ERROR expect: %s\n' "$1"
  exit 3
}

if [ "$#" -lt 3 ] || [ "$2" != "--" ]; then
  error "usage: expect.sh CASE.expected -- COMMAND..."
fi

file=$1
shift 2

case "$file" in
  *[[:cntrl:]]*) error "case file name holds a control character" ;;
esac

[ -f "$file" ] && [ -r "$file" ] || error "cannot read case file \"$file\""

name=${file##*/}
name=${name%.expected}

want_exit=""
want_last=""
have_exit=0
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
      [ "$have_exit" -eq 0 ] || error "$file: duplicate exit line"
      have_exit=1
      value=${line#exit:}
      value=${value#"${value%%[![:space:]]*}"}
      value=${value%"${value##*[![:space:]]}"}
      case "$value" in
        '' | *[!0-9]*) error "$file: malformed exit line \"$line\"" ;;
      esac
      if [ "${#value}" -gt 3 ] || [ "$((10#$value))" -gt 255 ]; then
        error "$file: malformed exit line \"$line\""
      fi
      want_exit=$((10#$value))
      ;;
    last:*)
      [ "$have_last" -eq 0 ] || error "$file: duplicate last line"
      have_last=1
      value=${line#last:}
      want_last=${value# }
      ;;
    *) error "$file: malformed line \"$line\"" ;;
  esac
done < "$file"

[ "$have_exit" -eq 1 ] || error "$file: no exit line"
[ "$have_last" -eq 1 ] || error "$file: no last line"

tmp=$(mktemp -d "${TMPDIR:-/tmp}/expect.XXXXXX") || error "cannot create a temporary folder"
[ -d "$tmp" ] || error "cannot create a temporary folder"
trap 'rm -rf "$tmp"' EXIT
trap 'exit 3' HUP INT TERM

"$@" > "$tmp/out"
got_exit=$?

# The last line of stdout, with its newline when it has one: `tail -n 1`.
tail -n 1 "$tmp/out" > "$tmp/line"
printf '\n' > "$tmp/nl"
size=$(wc -c < "$tmp/line")
size=$((size + 0))
if [ "$size" -gt 0 ] && tail -c 1 "$tmp/line" | cmp -s - "$tmp/nl"; then
  if [ "$size" -eq 1 ]; then
    : > "$tmp/got"
  else
    head -c "$((size - 1))" "$tmp/line" > "$tmp/got"
  fi
else
  cp "$tmp/line" "$tmp/got"
fi
printf '%s' "$want_last" > "$tmp/want"

if [ "$got_exit" -ne "$want_exit" ]; then
  printf 'FAIL expect: %s: expected exit %s, got %s\n' "$name" "$want_exit" "$got_exit"
  exit 1
fi
if ! cmp -s "$tmp/got" "$tmp/want"; then
  # Control characters, a NUL among them, print as ? so the line stays one line.
  shown_got=$(tr '\000-\037\177' '?' < "$tmp/got")
  shown_want=$(printf '%s' "$want_last" | tr '\000-\037\177' '?')
  printf "FAIL expect: %s: last line differs: expected '%s', got '%s'\n" "$name" "$shown_want" "$shown_got"
  exit 1
fi
printf 'PASS expect: %s\n' "$name"
exit 0
