#!/usr/bin/env bash
# Runs every case in each DIR: scripts/expect-all.sh DIR...
#
# For each *.expected file (sorted by name) it runs `node dist/cli.js` with the
# words of the file's `command:` line and checks the result as expect.sh does.
# Prints `ok <case>` or the case's FAIL line, then one result line.
# Exit 0 PASS, 1 FAIL, 3 ERROR.
#
# The words of a `command:` line are split on whitespace with no quoting, so an
# argument cannot contain a space.

# An inherited `errexit` or `nounset` (SHELLOPTS) must not change the exit
# codes below, and an exported CDPATH must not change any `cd`.
set +e +u
unset CDPATH
export LC_ALL=C

error() {
  printf 'ERROR expect-all: %s\n' "$1"
  exit 3
}

self=$(dirname -- "$0")
here=$(cd "$self" && pwd) || error "cannot find the scripts folder"
root=$(cd "$here/.." && pwd) || error "cannot find the repository root"
cd "$root" || error "cannot enter the repository root"

if [ "$#" -eq 0 ]; then
  error "usage: expect-all.sh DIR..."
fi
[ -f dist/cli.js ] || error "dist/cli.js does not exist; run npm run build"

total=0
failed=0
first=""
dirs=0

for dir in "$@"; do
  case "$dir" in
    *[[:cntrl:]]*) error "directory name holds a control character" ;;
  esac
  [ -d "$dir" ] || error "directory \"$dir\" does not exist"
  dirs=$((dirs + 1))
  found=0
  for file in "$dir"/*.expected; do
    [ -f "$file" ] || continue
    case "$file" in
      *[[:cntrl:]]*) error "case file name holds a control character" ;;
    esac
    found=$((found + 1))
    total=$((total + 1))
    name=${file##*/}
    name=${name%.expected}

    command_line=""
    has_command=0
    while IFS= read -r line || [ -n "$line" ]; do
      line=${line%$'\r'}
      case "$line" in
        command:*)
          [ "$has_command" -eq 0 ] || error "$file: duplicate command line"
          command_line=${line#command:}
          has_command=1
          ;;
      esac
    done < "$file"
    words=()
    if [ "$has_command" -eq 1 ]; then
      read -r -a words <<< "$command_line"
    fi
    if [ "${#words[@]}" -eq 0 ]; then
      error "$file: no command line"
    fi

    result=$("$here/expect.sh" "$file" -- node dist/cli.js "${words[@]}")
    code=$?
    last=$(printf '%s\n' "$result" | tail -n 1)
    case "$code" in
      0) printf 'ok %s\n' "$name" ;;
      1)
        printf '%s\n' "$last"
        failed=$((failed + 1))
        if [ -z "$first" ]; then first=$name; fi
        ;;
      *) error "${last#ERROR expect: }" ;;
    esac
  done
  [ "$found" -gt 0 ] || error "directory \"$dir\" holds no cases"
done

if [ "$failed" -gt 0 ]; then
  printf 'FAIL expect-all: %s of %s cases failed (first: %s)\n' "$failed" "$total" "$first"
  exit 1
fi
printf 'PASS expect-all: %s cases in %s directories\n' "$total" "$dirs"
exit 0
