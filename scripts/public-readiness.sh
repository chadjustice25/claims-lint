#!/usr/bin/env bash
# Is this repository fit to be public? scripts/public-readiness.sh --ci|--local
#
# DESIGN.md 9.6. Runs its items in the order of the table and stops at the
# first one that fails.
#   --ci     P1 P2 P3 P7 P9 P11 P13 P14           (no private input)
#   --local  P1 P2 P3 P4 P5 P6 P7 P9 P11 P12 P13 P14 P16
#            Private inputs, each a file outside this repository:
#              DENYLIST          P4  words, one per line, matched whole and without regard to case
#              PRIVATE_PATTERNS  P6  grep -E patterns, one per line
#              PRIVATE_RULES     P5, P16  a rules file
#              HARNESS_LOG       P12  the harness log: a file or a folder of .jsonl files
# Each item prints `ok P<n> <item>`. The last line printed is the result line:
# PASS public-readiness: <n> items, FAIL public-readiness: P<n> <what was found>
# or ERROR public-readiness: <reason>. Exit 0, 1 and 3.
#
# A check that could not run is an ERROR, never a pass: a missing tool, an
# unset, missing, empty or blank-lined private input, a pattern grep rejects, a
# shallow clone, a command that failed.
#
# Privacy: a private pattern, the line it matched and the text of a private file
# are never printed, in an error message either. Private patterns are given to
# grep and git only as a file, never on a command line, and the stderr of every
# tool that reads them is discarded. A file name or a commit that matches is
# counted, not named.
#
# Runs in bash 3.2, from any directory. The repository is the one this script
# is in. Nothing here changes a repository, a config or a visibility.

# An inherited `errexit` or `nounset` (SHELLOPTS) must not change the exit
# codes below, and an exported CDPATH must not change any `cd`.
set +e +u
unset CDPATH
export LC_ALL=C

name=public-readiness
EXPECTED_IDENTITY='Chad Justice <74884342+chadjustice25@users.noreply.github.com>'

error() {
  printf 'ERROR %s: %s\n' "$name" "$1"
  exit 3
}
fail() {
  printf 'FAIL %s: %s\n' "$name" "$1"
  exit 1
}
detail() { printf '  %s\n' "$1"; }

case "${1-}" in
  --ci | --local) mode=${1#--} ;;
  *) error "usage: public-readiness.sh --ci|--local" ;;
esac
[ "$#" -eq 1 ] || error "usage: public-readiness.sh --ci|--local"

self=$(dirname -- "$0")
here=$(cd "$self" && pwd -P) || error "cannot find the scripts folder"
root=$(cd "$here/.." && pwd -P) || error "cannot find the repository root"
cd "$root" || error "cannot enter the repository root"

for tool in git node grep tr wc sort mktemp rm cat head tail; do
  command -v "$tool" >/dev/null 2>&1 || error "the tool \"$tool\" is not installed"
done

tmp=$(mktemp -d "${TMPDIR:-/tmp}/public-readiness.XXXXXX") || error "cannot create a temporary folder"
[ -d "$tmp" ] || error "cannot create a temporary folder"
trap 'rm -rf "$tmp"' EXIT
trap 'exit 3' HUP INT TERM

top=$(git rev-parse --show-toplevel 2>/dev/null) || error "this folder is not inside a git repository"
top=$(cd "$top" 2>/dev/null && pwd -P) || error "cannot find the top of the git repository"
[ "$top" = "$root" ] || error "the scripts folder is not at the top of a git repository"

done_count=0
passed() {
  printf 'ok %s\n' "$1"
  done_count=$((done_count + 1))
}

# --- helpers -------------------------------------------------------------------

# A full clone with at least one commit. $1 = item ID.
need_full() {
  local s rc
  s=$(git rev-parse --is-shallow-repository 2>/dev/null)
  rc=$?
  [ "$rc" -eq 0 ] || error "$1: cannot tell whether this clone is shallow"
  case "$s" in
    false) ;;
    true) error "$1: this is a shallow clone, so the history cannot be checked; fetch all of it first" ;;
    *) error "$1: cannot tell whether this clone is shallow" ;;
  esac
  git rev-list --all -n 1 >"$tmp/first-commit" 2>/dev/null || error "$1: cannot list the commits"
  [ -s "$tmp/first-commit" ] || error "$1: the repository has no commits, so there is no history to check"
}

# Runs grep on a file and puts the number of matching lines in $count. Uses
# $mode_g (fixed or regex) and $list_g. Exit 0 and 1 of grep are the only ones
# that mean "searched".
count_in() {
  local rc
  count=""
  if [ "$mode_g" = fixed ]; then
    grep -a -c -i -w -F -f "$list_g" -- "$1" >"$tmp/count" 2>/dev/null
  else
    grep -a -c -E -f "$list_g" -- "$1" >"$tmp/count" 2>/dev/null
  fi
  rc=$?
  case "$rc" in 0 | 1) ;; *) error "$id_g: grep could not search (exit $rc)" ;; esac
  read -r count <"$tmp/count"
  case "$count" in '' | *[!0-9]*) error "$id_g: grep gave no count" ;; esac
}

# Does the text in $tmp/name match the private list? Sets $matched to 1 or 0.
name_matches() {
  local rc
  if [ "$mode_g" = fixed ]; then
    grep -a -q -i -w -F -f "$list_g" -- "$tmp/name" >/dev/null 2>&1
  else
    grep -a -q -E -f "$list_g" -- "$tmp/name" >/dev/null 2>&1
  fi
  rc=$?
  case "$rc" in
    0) matched=1 ;;
    1) matched=0 ;;
    *) error "$id_g: grep could not search (exit $rc)" ;;
  esac
}

utf8_locale() {
  local c
  for c in C.UTF-8 en_US.UTF-8 en_US.utf8 C.utf8; do
    if [ "$(LC_ALL=$c locale charmap 2>/dev/null)" = "UTF-8" ]; then
      printf '%s' "$c"
      return 0
    fi
  done
  return 1
}

# git writes a name that is not plain ASCII as escape codes unless
# core.quotePath is false, and a private word in such a name would be missed.
git_plain() { git -c core.quotePath=false "$@"; }

# P4 and P6: $1 = item ID, $2 = list file, $3 = fixed|regex.
# Searches the tracked files, their names, every commit reachable from any ref
# (patch and message) and the ref names and tag messages. Prints counts.
scan_private() {
  id_g=$1
  list_g=$2
  mode_g=$3
  local loc rc line f n total tree_lines tree_files named_files name_hits hist_lines ref_lines
  need_full "$id_g"
  loc=$(utf8_locale) || error "$id_g: no UTF-8 locale is installed, so a search without regard to case cannot be trusted"
  export LC_ALL="$loc"

  # The tracked files.
  git ls-files -z >"$tmp/names0" 2>/dev/null || error "$id_g: git ls-files failed"
  [ -s "$tmp/names0" ] || error "$id_g: the repository tracks no file, so there is nothing to search"
  if [ "$mode_g" = fixed ]; then
    git_plain grep -a -c -i -w -F -f "$list_g" >"$tmp/tree" 2>/dev/null
  else
    git_plain grep -a -c -E -f "$list_g" >"$tmp/tree" 2>/dev/null
  fi
  rc=$?
  case "$rc" in 0 | 1) ;; *) error "$id_g: git grep could not search the tracked files (exit $rc)" ;; esac
  tree_lines=0
  tree_files=0
  named_files=0
  : >"$tmp/shown"
  while IFS= read -r line || [ -n "$line" ]; do
    [ -n "$line" ] || continue
    f=${line%:*}
    n=${line##*:}
    case "$n" in '' | *[!0-9]*) error "$id_g: git grep gave a line that cannot be read" ;; esac
    tree_lines=$((tree_lines + n))
    tree_files=$((tree_files + 1))
    printf '%s\n' "$f" >"$tmp/name"
    name_matches
    if [ "$matched" -eq 1 ]; then
      named_files=$((named_files + 1))
    elif [ "$tree_files" -le 10 ]; then
      printf '%s (%s lines)\n' "$f" "$n" >>"$tmp/shown"
    fi
  done <"$tmp/tree"

  # The names of the tracked files.
  tr '\0' '\n' <"$tmp/names0" >"$tmp/names"
  count_in "$tmp/names"
  name_hits=$count

  # Every commit reachable from any ref: its message and its patch, merges
  # against each parent, binary files as text.
  git_plain log --all --text -p -m --root -U0 --no-color --no-ext-diff --no-textconv \
    --format='%x01%H%n%B' >"$tmp/hist" 2>/dev/null
  rc=$?
  [ "$rc" -eq 0 ] || error "$id_g: git log failed (exit $rc)"
  count_in "$tmp/hist"
  hist_lines=$count

  # Ref names and tag messages.
  git for-each-ref --format='%(refname)%0a%(contents)' >"$tmp/refs" 2>/dev/null
  rc=$?
  [ "$rc" -eq 0 ] || error "$id_g: git for-each-ref failed (exit $rc)"
  count_in "$tmp/refs"
  ref_lines=$count

  total=$((tree_lines + name_hits + hist_lines + ref_lines))
  if [ "$total" -gt 0 ]; then
    if [ -s "$tmp/shown" ]; then
      while IFS= read -r line; do detail "tracked file: $line"; done <"$tmp/shown"
    fi
    if [ "$named_files" -gt 0 ]; then detail "$named_files tracked files have a matching name and are not named here"; fi
    if [ "$hist_lines" -gt 0 ]; then
      local shown=0 commits=0
      git rev-list --all >"$tmp/revs" 2>/dev/null || error "$id_g: git rev-list failed"
      while IFS= read -r line || [ -n "$line" ]; do
        [ -n "$line" ] || continue
        git_plain show --text -m --root -U0 --no-color --no-ext-diff --no-textconv --format=%B "$line" >"$tmp/one" 2>/dev/null
        rc=$?
        [ "$rc" -eq 0 ] || error "$id_g: git show failed (exit $rc)"
        count_in "$tmp/one"
        if [ "$count" -gt 0 ]; then
          commits=$((commits + 1))
          if [ "$shown" -lt 10 ]; then
            detail "commit ${line:0:12}: $count matching lines"
            shown=$((shown + 1))
          fi
        fi
      done <"$tmp/revs"
      if [ "$commits" -gt "$shown" ]; then detail "and $((commits - shown)) more commits"; fi
    fi
    export LC_ALL=C
    fail "$id_g $total matching lines: $tree_lines in $tree_files tracked files, $name_hits in file names, $hist_lines in history, $ref_lines in ref names or tag messages"
  fi
  export LC_ALL=C
}

# A private input that is a list of lines. $1 = variable name, $2 = fixed|regex.
check_list() {
  local var=$1 kind=$2 path line n=0 rc size clean
  path=${!var}
  [ -n "$path" ] || error "$var is not set"
  [ -f "$path" ] && [ -r "$path" ] || error "$var does not name a readable file"
  size=$(wc -c <"$path" 2>/dev/null) || error "$var cannot be read"
  size=$((size + 0))
  [ "$size" -gt 0 ] || error "$var is empty"
  clean=$(tr -d '\000' <"$path" 2>/dev/null | wc -c) || error "$var cannot be read"
  [ "$((clean + 0))" -eq "$size" ] || error "$var holds a NUL byte"
  while IFS= read -r line || [ -n "$line" ]; do
    n=$((n + 1))
    case "$line" in *$'\r'*) error "$var has a carriage return (line $n); save it with plain line ends" ;; esac
    case "$line" in *[![:space:]]*) ;; *) error "$var has a blank line (line $n)" ;; esac
  done <"$path"
  [ "$n" -gt 0 ] || error "$var holds no usable line"
  if [ "$kind" = regex ]; then
    grep -E -f "$path" </dev/null >/dev/null 2>&1
    rc=$?
    [ "$rc" -eq 1 ] || error "$var has a pattern that grep -E rejects"
    printf '\n' | grep -E -q -f "$path" >/dev/null 2>&1
    rc=$?
    case "$rc" in
      1) ;;
      0) error "$var has a pattern that matches the empty string, so it would match every line" ;;
      *) error "$var has a pattern that grep -E rejects" ;;
    esac
  fi
}

# A private input that is a file with some content. $1 = variable name.
check_file() {
  local var=$1 path line
  path=${!var}
  [ -n "$path" ] || error "$var is not set"
  [ -f "$path" ] && [ -r "$path" ] || error "$var does not name a readable file"
  [ -s "$path" ] || error "$var is empty"
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in *[![:space:]]*) return 0 ;; esac
  done <"$path"
  error "$var holds nothing but blank lines"
}

# HARNESS_LOG: a file, or a folder with at least one .jsonl file; no blank line.
check_log() {
  local path=${HARNESS_LOG-} f n found=0 line
  [ -n "$path" ] || error "HARNESS_LOG is not set"
  check_one() {
    [ -f "$1" ] && [ -r "$1" ] || error "HARNESS_LOG holds a file that cannot be read"
    [ -s "$1" ] || error "HARNESS_LOG holds an empty file"
    n=0
    while IFS= read -r line || [ -n "$line" ]; do
      n=$((n + 1))
      case "$line" in *[![:space:]]*) ;; *) error "HARNESS_LOG has a blank line (line $n of one file)" ;; esac
    done <"$1"
  }
  if [ -d "$path" ]; then
    for f in "$path"/*.jsonl; do
      [ -e "$f" ] || continue
      found=$((found + 1))
      check_one "$f"
    done
    [ "$found" -gt 0 ] || error "HARNESS_LOG is a folder with no .jsonl file"
  elif [ -e "$path" ]; then
    check_one "$path"
  else
    error "HARNESS_LOG names nothing that exists"
  fi
}

# Runs a node script of this repository and keeps its output in $tmp/run.out.
# Sets $run_last to the last line and $run_rc to the exit code. The two must
# agree: node itself exits 1 when a script crashes, and that is not a FAIL.
run_node() {
  node "$@" >"$tmp/run.out" 2>/dev/null
  run_rc=$?
  run_last=$(tail -n 1 "$tmp/run.out")
  case "$run_rc:$run_last" in
    "0:PASS "* | "1:FAIL "* | "3:ERROR "*) ;;
    *)
      run_last="$1 ended with exit code $run_rc and no result line"
      run_rc=crash
      ;;
  esac
}

# --- the items -----------------------------------------------------------------

p1() {
  local line in_section=0 headings=0 bullets=0 n rest i limits want c1 c2 c3 c4 c5 c6 c7 c8 c9 cx rc
  [ -f README.md ] && [ -r README.md ] || error "P1: cannot read README.md"
  c1=0 c2=0 c3=0 c4=0 c5=0 c6=0 c7=0 c8=0 c9=0 cx=0
  while IFS= read -r line || [ -n "$line" ]; do
    line=${line%$'\r'}
    if [ "$line" = "## What this does not do" ]; then
      headings=$((headings + 1))
      in_section=1
      continue
    fi
    case "$line" in '## '*) in_section=0 ;; esac
    [ "$in_section" -eq 1 ] || continue
    case "$line" in
      '- **L'*)
        bullets=$((bullets + 1))
        rest=${line#'- **L'}
        n=${rest%%.\*\**}
        case "$n" in
          1) c1=$((c1 + 1)) ;; 2) c2=$((c2 + 1)) ;; 3) c3=$((c3 + 1)) ;;
          4) c4=$((c4 + 1)) ;; 5) c5=$((c5 + 1)) ;; 6) c6=$((c6 + 1)) ;;
          7) c7=$((c7 + 1)) ;; 8) c8=$((c8 + 1)) ;; 9) c9=$((c9 + 1)) ;;
          *) cx=$((cx + 1)) ;;
        esac
        ;;
    esac
  done <README.md
  [ "$headings" -eq 1 ] || fail "P1 README.md has $headings lines \"## What this does not do\", not 1"
  for i in 1 2 3 4 5 6 7 8 9; do
    eval "n=\$c$i"
    [ "$n" -eq 1 ] || fail "P1 README.md has $n bullets for L$i in that section, not 1"
  done
  [ "$cx" -eq 0 ] || fail "P1 README.md has $cx bullets in that section that are not L1 to L9"

  [ -f examples/jane-doe/rules.yaml ] && [ -f examples/wrenfield-aq/rules.yaml ] || error "P1: the example rules files are missing"
  node --input-type=module -e '
import { readFileSync } from "node:fs";
import { parseDocument } from "yaml";
const seen = new Set();
for (const f of process.argv.slice(1)) {
  const doc = parseDocument(readFileSync(f, "utf8"));
  if (doc.errors.length > 0) process.exit(2);
  const d = doc.toJS();
  if (!d || !Array.isArray(d.rules)) process.exit(2);
  for (const r of d.rules) {
    const list = r && Array.isArray(r.known_limits) ? r.known_limits : [];
    for (const k of list) if (k && typeof k.limit === "string") seen.add(k.limit);
  }
}
process.stdout.write([...seen].sort().join("\n") + "\n");
' examples/jane-doe/rules.yaml examples/wrenfield-aq/rules.yaml >"$tmp/limits" 2>/dev/null
  rc=$?
  [ "$rc" -eq 0 ] || error "P1: cannot read the known_limits of the example rules (exit $rc)"
  for i in 1 2 3 4 5 8 9; do
    grep -q -x -F "L$i" "$tmp/limits" 2>/dev/null
    rc=$?
    case "$rc" in
      0) ;;
      1) fail "P1 no known_limits fixture in the example rules names L$i" ;;
      *) error "P1: grep could not search the known_limits (exit $rc)" ;;
    esac
  done

  [ -d tests ] || error "P1: there is no tests folder"
  # L6 by T-NSZ-07 (also written in a list, as "T-NSZ-04, 05, 06, 07"), L7 by T-NET-01.
  grep -r -l -E --include='*.test.*' -e 'T-NSZ-([0-9]+, )*07([^0-9]|$)' tests >"$tmp/found6" 2>/dev/null
  rc=$?
  case "$rc" in
    0) ;;
    1) fail "P1 no test file names T-NSZ-07 (the test for L6)" ;;
    *) error "P1: grep could not search the tests (exit $rc)" ;;
  esac
  grep -r -l -E --include='*.test.*' -e 'T-NET-01([^0-9]|$)' tests >"$tmp/found7" 2>/dev/null
  rc=$?
  case "$rc" in
    0) ;;
    1) fail "P1 no test file names T-NET-01 (the test for L7)" ;;
    *) error "P1: grep could not search the tests (exit $rc)" ;;
  esac
  passed "P1 README limits L1 to L9 each have a fixture or a test"
}

p2() {
  local rc
  [ -f LICENSE ] && [ -r LICENSE ] || fail "P2 there is no readable LICENSE file"
  [ -s LICENSE ] || fail "P2 LICENSE is empty"
  grep -q -i -E '^[[:space:]]*placeholder' LICENSE 2>/dev/null
  rc=$?
  case "$rc" in
    0) fail "P2 LICENSE is still the placeholder" ;;
    1) ;;
    *) error "P2: grep could not read LICENSE (exit $rc)" ;;
  esac
  passed "P2 licence chosen"
}

p3() {
  local rc n scanned
  need_full P3
  command -v gitleaks >/dev/null 2>&1 || error "P3: gitleaks is not installed, so the secret scan could not run"
  gitleaks git --no-banner --no-color --redact -f json -r "$tmp/gitleaks.json" --log-opts=--all "$root" >"$tmp/gitleaks.log" 2>&1
  rc=$?
  scanned=$(grep -E -o '[0-9]+ commits scanned' "$tmp/gitleaks.log" 2>/dev/null | head -n 1)
  scanned=${scanned%% *}
  case "$rc" in
    0)
      case "$scanned" in '' | *[!0-9]*) error "P3: gitleaks exited 0 without saying how many commits it scanned" ;; esac
      [ "$scanned" -gt 0 ] || error "P3: gitleaks scanned no commit, so nothing was checked"
      [ -f "$tmp/gitleaks.json" ] || error "P3: gitleaks wrote no report"
      n=$(tr -d '[:space:]' <"$tmp/gitleaks.json")
      [ "$n" = "[]" ] || error "P3: gitleaks exited 0 but its report is not empty"
      ;;
    1)
      grep -q '"RuleID"' "$tmp/gitleaks.json" 2>/dev/null || error "P3: gitleaks failed without a finding"
      n=$(grep -c '"RuleID"' "$tmp/gitleaks.json" 2>/dev/null)
      fail "P3 gitleaks found $n possible secrets; run: gitleaks git --no-banner --redact ."
      ;;
    *) error "P3: gitleaks exited $rc" ;;
  esac
  passed "P3 no secrets in tree or history ($scanned commits scanned)"
}

p4() {
  scan_private P4 "$DENYLIST" fixed
  passed "P4 no denylisted word in files, names, history or refs"
}

p5() {
  local ex
  [ -f dist/text/normalize.js ] || error "P5: dist/ is missing; run npm run build first"
  for ex in examples/jane-doe/rules.yaml examples/wrenfield-aq/rules.yaml; do
    run_node scripts/term-overlap.js "$ex" "$PRIVATE_RULES"
    case "$run_rc" in
      0) ;;
      1) fail "P5 ${run_last#FAIL term-overlap: }" ;;
      *) error "P5: ${run_last#ERROR term-overlap: }" ;;
    esac
  done
  passed "P5 no rule term is shared with the private rules"
}

p6() {
  scan_private P6 "$PRIVATE_PATTERNS" regex
  passed "P6 no private path or file name in files, names, history or refs"
}

p7() {
  local h a c bad=0 total=0 first=""
  need_full P7
  git log --all --format='%H%x1f%an <%ae>%x1f%cn <%ce>' >"$tmp/ids" 2>/dev/null || error "P7: git log failed"
  [ -s "$tmp/ids" ] || error "P7: git log printed no commit"
  while IFS=$'\037' read -r h a c || [ -n "$h" ]; do
    [ -n "$h" ] || continue
    total=$((total + 1))
    if [ "$a" != "$EXPECTED_IDENTITY" ] || [ "$c" != "$EXPECTED_IDENTITY" ]; then
      bad=$((bad + 1))
      [ -n "$first" ] || first=${h:0:12}
      [ "$bad" -le 10 ] && detail "commit ${h:0:12} has another author or committer"
    fi
  done <"$tmp/ids"
  [ "$total" -gt 0 ] || error "P7: no commit was read"
  [ "$bad" -eq 0 ] || fail "P7 $bad of $total commits have an author or committer other than the maintainer's noreply identity (first: $first)"
  passed "P7 every commit has the maintainer's noreply identity ($total commits)"
}

p9() {
  local rc n line shown=0 commits=0
  need_full P9
  git log --all --format=%B >"$tmp/msgs" 2>/dev/null || error "P9: git log failed"
  git for-each-ref --format='%(contents)' >>"$tmp/msgs" 2>/dev/null || error "P9: git for-each-ref failed"
  grep -c -i -E 'Claude-Session:|claude\.ai/code/session' "$tmp/msgs" >"$tmp/count" 2>/dev/null
  rc=$?
  case "$rc" in 0 | 1) ;; *) error "P9: grep could not search the messages (exit $rc)" ;; esac
  read -r n <"$tmp/count"
  case "$n" in '' | *[!0-9]*) error "P9: grep gave no count" ;; esac
  if [ "$n" -gt 0 ]; then
    git rev-list --all >"$tmp/revs" 2>/dev/null || error "P9: git rev-list failed"
    while IFS= read -r line || [ -n "$line" ]; do
      [ -n "$line" ] || continue
      git show -s --format=%B "$line" >"$tmp/one" 2>/dev/null || error "P9: git show failed"
      if grep -q -i -E 'Claude-Session:|claude\.ai/code/session' "$tmp/one" 2>/dev/null; then
        commits=$((commits + 1))
        if [ "$shown" -lt 10 ]; then
          detail "commit ${line:0:12}"
          shown=$((shown + 1))
        fi
      fi
    done <"$tmp/revs"
    fail "P9 $n lines name a Claude session in commit messages or tag messages ($commits commits)"
  fi
  passed "P9 no session trailer or link in any commit message"
}

p11() {
  [ -f scripts/check-deps.js ] || error "P11: scripts/check-deps.js is missing"
  run_node scripts/check-deps.js
  case "$run_rc" in
    0) ;;
    1) fail "P11 ${run_last#FAIL check-deps: }" ;;
    *) error "P11: ${run_last#ERROR check-deps: }" ;;
  esac
  passed "P11 zero model calls and no network (check-deps)"
}

p12() {
  [ -f scripts/check-provenance.js ] || error "P12: scripts/check-provenance.js is missing"
  run_node scripts/check-provenance.js "$HARNESS_LOG"
  case "$run_rc" in
    0) ;;
    1) fail "P12 ${run_last#FAIL provenance: }" ;;
    *) error "P12: ${run_last#ERROR provenance: }" ;;
  esac
  passed "P12 the README build table matches the log"
}

p13() {
  local f files=0 uses=0 ln rc re
  re='@[0-9a-f]{40}([[:space:]"#'"'"']|$)'
  for f in .github/workflows/*.yml .github/workflows/*.yaml; do
    [ -f "$f" ] || continue
    files=$((files + 1))
    grep -n -E '^[[:space:]]*(-[[:space:]]+)?["'"'"']?uses["'"'"']?[[:space:]]*:' "$f" >"$tmp/uses" 2>/dev/null
    rc=$?
    case "$rc" in 0 | 1) ;; *) error "P13: grep could not read $f (exit $rc)" ;; esac
    while IFS= read -r ln || [ -n "$ln" ]; do
      [ -n "$ln" ] || continue
      uses=$((uses + 1))
      if ! [[ $ln =~ $re ]]; then
        fail "P13 $f line ${ln%%:*} has a uses: that is not pinned to a full commit SHA"
      fi
    done <"$tmp/uses"
  done
  [ "$files" -gt 0 ] || error "P13: there is no workflow file in .github/workflows, so nothing was checked"
  [ "$uses" -gt 0 ] || error "P13: no uses: line was found in $files workflow files, so nothing was checked"
  passed "P13 every action is pinned ($uses uses: lines)"
}

p14() {
  local rc n
  git ls-files -z >"$tmp/names0" 2>/dev/null || error "P14: git ls-files failed"
  [ -s "$tmp/names0" ] || error "P14: the repository tracks no file"
  tr '\0' '\n' <"$tmp/names0" >"$tmp/names"
  grep -i -E 'private' "$tmp/names" >"$tmp/privatefiles" 2>/dev/null
  rc=$?
  case "$rc" in 0 | 1) ;; *) error "P14: grep could not search the file names (exit $rc)" ;; esac
  if [ "$rc" -eq 0 ]; then
    n=$(wc -l <"$tmp/privatefiles")
    while IFS= read -r line; do detail "tracked: $line"; done <"$tmp/privatefiles"
    fail "P14 $((n + 0)) tracked files have \"private\" in their name"
  fi
  [ -f package.json ] || error "P14: package.json is missing"
  node -e '
try {
  const p = JSON.parse(require("node:fs").readFileSync("package.json", "utf8"));
  process.exit(p.private === true ? 0 : 1);
} catch {
  process.exit(2);
}
' >/dev/null 2>&1
  rc=$?
  case "$rc" in
    0) ;;
    1) fail "P14 package.json does not say \"private\": true" ;;
    *) error "P14: package.json could not be read" ;;
  esac
  passed "P14 no private file tracked, package is private"
}

p16() {
  [ -f dist/cli.js ] || error "P16: dist/cli.js is missing; run npm run build first"
  [ -f README.md ] && [ -f docs/DESIGN.md ] || error "P16: README.md or docs/DESIGN.md is missing"
  node dist/cli.js check README.md docs/DESIGN.md --rules "$PRIVATE_RULES" --scope whole >/dev/null 2>&1
  case $? in
    0) ;;
    1) fail "P16 the repository's prose has errors against the private rules; run the check yourself to read them" ;;
    *) error "P16: claims-lint could not judge the prose against the private rules; run the check yourself to see why" ;;
  esac
  passed "P16 the repository's prose passes the private rules"
}

# --- run -----------------------------------------------------------------------

if [ "$mode" = local ]; then
  check_list DENYLIST fixed
  check_list PRIVATE_PATTERNS regex
  check_file PRIVATE_RULES
  check_log
  items="p1 p2 p3 p4 p5 p6 p7 p9 p11 p12 p13 p14 p16"
  want_count=13
else
  items="p1 p2 p3 p7 p9 p11 p13 p14"
  want_count=8
fi

for item in $items; do
  "$item"
done

[ "$done_count" -eq "$want_count" ] || error "internal: $done_count of $want_count items ran"
printf 'PASS %s: %s items\n' "$name" "$done_count"
exit 0
