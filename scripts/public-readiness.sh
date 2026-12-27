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
# tool that reads them is discarded; so is all the output of git and gitleaks.
# A file name is printed only when neither private list matches it, tested as
# raw bytes: a name that a list matches is counted, not named, and when a list
# is set but cannot be used no name is printed. A private input is named by its
# variable, and a log by its number, never by its path.
#
# What it searches: the tracked files as they are on disk and as they are
# staged (an untracked or ignored file is not), every commit on every ref with
# merges shown against each parent, and every file name the history has held.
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

# The locale in which a name is tested without regard to case (empty when
# there is none: then no name can be tested, and none is printed).
utf8=$(utf8_locale) || utf8=""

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

# git writes a name that is not plain ASCII as escape codes unless
# core.quotePath is false, and a private word in such a name would be missed.
git_plain() { git -c core.quotePath=false "$@"; }

# What is wrong with a private list, or nothing: sets $list_problem to a text
# that starts with a verb ("is empty", "has a blank line (line 2)") and is empty
# when the list can be used. $1 = variable name, $2 = fixed|regex. Prints
# nothing and never says what the list holds.
list_check() {
  local var=$1 kind=$2 path line n=0 rc size clean bom
  list_problem=""
  path=${!var}
  [ -n "$path" ] || { list_problem="is not set"; return 1; }
  [ -f "$path" ] && [ -r "$path" ] || { list_problem="does not name a readable file"; return 1; }
  size=$(wc -c <"$path" 2>/dev/null) || { list_problem="cannot be read"; return 1; }
  size=$((size + 0))
  [ "$size" -gt 0 ] || { list_problem="is empty"; return 1; }
  clean=$(tr -d '\000' <"$path" 2>/dev/null | wc -c) || { list_problem="cannot be read"; return 1; }
  [ "$((clean + 0))" -eq "$size" ] || { list_problem="holds a NUL byte"; return 1; }
  # A byte order mark is part of the first word to grep, and silently stops it matching.
  bom=$(printf '\357\273\277')
  grep -a -q -F "$bom" "$path" >/dev/null 2>&1
  rc=$?
  case "$rc" in
    0) list_problem="holds a byte order mark; save it as UTF-8 without one"; return 1 ;;
    1) ;;
    *) list_problem="cannot be read"; return 1 ;;
  esac
  while IFS= read -r line || [ -n "$line" ]; do
    n=$((n + 1))
    case "$line" in *$'\r'*) list_problem="has a carriage return (line $n); save it with plain line ends"; return 1 ;; esac
    case "$line" in *[![:space:]]*) ;; *) list_problem="has a blank line (line $n)"; return 1 ;; esac
  done <"$path"
  [ "$n" -gt 0 ] || { list_problem="holds no usable line"; return 1; }
  if [ "$kind" = regex ]; then
    grep -E -f "$path" </dev/null >/dev/null 2>&1
    rc=$?
    [ "$rc" -eq 1 ] || { list_problem="has a pattern that grep -E rejects"; return 1; }
    printf '\n' | grep -E -q -f "$path" >/dev/null 2>&1
    rc=$?
    case "$rc" in
      1) ;;
      0) list_problem="has a pattern that matches the empty string, so it would match every line"; return 1 ;;
      *) list_problem="has a pattern that grep -E rejects"; return 1 ;;
    esac
  fi
  return 0
}

# A private input that is a list of lines. $1 = variable name, $2 = fixed|regex.
check_list() {
  list_check "$1" "$2" || error "$1 $list_problem"
}

# May this text be printed? Not when a private list matches it, and not when a
# list is set but cannot be used (then nothing can be tested). The text is
# given as raw bytes in $tmp/name, so that a name with a tab, a quote, a line
# break or an accent is tested as it is and not as git or the terminal writes
# it. A list that is not set at all (`--ci` without private inputs) holds
# nothing to protect. Sets $name_ok to 1 or 0.
name_ok=0
lv_DENYLIST=""
lv_PRIVATE_PATTERNS=""
text_ok() {
  local var kind loc rc
  name_ok=0
  for var in DENYLIST PRIVATE_PATTERNS; do
    [ -n "${!var-}" ] || continue
    case "$var" in DENYLIST) kind=fixed ;; *) kind=regex ;; esac
    if [ -z "$(eval "printf %s \"\$lv_$var\"")" ]; then
      if list_check "$var" "$kind"; then eval "lv_$var=ok"; else eval "lv_$var=bad"; fi
    fi
    [ "$(eval "printf %s \"\$lv_$var\"")" = ok ] || return 0
    [ -n "$utf8" ] || return 0
    if [ "$kind" = fixed ]; then
      LC_ALL=$utf8 grep -a -q -i -w -F -f "${!var}" -- "$tmp/name" >/dev/null 2>&1
    else
      LC_ALL=$utf8 grep -a -q -E -f "${!var}" -- "$tmp/name" >/dev/null 2>&1
    fi
    rc=$?
    [ "$rc" -eq 1 ] || return 0
  done
  name_ok=1
}

# A name for printing: control characters become "?". Sets $shown_name, or
# leaves it empty when the name must not be printed (see text_ok).
shown_name=""
show_name() {
  local raw=$1 plain
  shown_name=""
  printf '%s' "$raw" >"$tmp/name"
  text_ok
  [ "$name_ok" -eq 1 ] || return 0
  plain=$(printf '%s' "$raw" | LC_ALL=C tr '\001-\037\177' '?'; printf x)
  plain=${plain%x}
  printf '%s' "$plain" >"$tmp/name"
  text_ok
  [ "$name_ok" -eq 1 ] || return 0
  shown_name=$plain
}

# $1 = a line of text from a script of this repository that may hold a file name.
safe_text() {
  show_name "$1"
  if [ -n "$shown_name" ]; then
    printf '%s' "$shown_name"
  else
    printf '(withheld: it names a file that a private list matches)'
  fi
}

# The tracked files as they are on disk and as they are staged, written under
# $1 and $2. A tracked file that is not on disk any more is left out; one that
# is there and cannot be read is an ERROR. $3 = item ID.
snapshot_tracked() {
  local f dest
  rm -rf "$1" "$2"
  mkdir -p "$1" "$2" || error "$3: cannot make a temporary folder"
  git ls-files -z >"$tmp/names0" 2>/dev/null || error "$3: git ls-files failed"
  [ -s "$tmp/names0" ] || error "$3: the repository tracks no file, so there is nothing to search"
  while IFS= read -r -d '' f; do
    [ -e "$f" ] || [ -L "$f" ] || continue
    [ -d "$f" ] && [ ! -L "$f" ] && continue
    dest="$1/$f"
    mkdir -p -- "$(dirname -- "$dest")" || error "$3: cannot make a temporary folder"
    cp -P -- "$f" "$dest" >/dev/null 2>&1 || error "$3: a tracked file cannot be read, so it was not searched"
  done <"$tmp/names0"
  git checkout-index -a -f -q --prefix="$2/" >/dev/null 2>&1 || error "$3: git could not write out the staged files"
}

# Every tracked file that is on disk can be opened. $1 = item ID. Reads $tmp/names0.
tracked_readable() {
  local f
  while IFS= read -r -d '' f; do
    [ -e "$f" ] || [ -L "$f" ] || continue
    [ -d "$f" ] && continue
    [ -L "$f" ] && continue
    head -c 1 -- "$f" >/dev/null 2>&1 || error "$1: a tracked file cannot be read, so it was not searched"
  done <"$tmp/names0"
}

# P4 and P6: $1 = item ID, $2 = list file, $3 = fixed|regex.
# Searches the tracked files (as on disk, and as staged when that differs),
# their names, every file name the history has held, every commit reachable
# from any ref (patch and message) and the ref names and tag messages. Prints
# counts. A file name is printed only when no private list matches it.
scan_private() {
  id_g=$1
  list_g=$2
  mode_g=$3
  local loc rc line f n total tree_lines tree_files named_files name_hits hist_lines ref_lines
  local staged_lines staged_files s_lines
  need_full "$id_g"
  loc=$(utf8_locale) || error "$id_g: no UTF-8 locale is installed, so a search without regard to case cannot be trusted"
  export LC_ALL="$loc"

  # The tracked files, as they are on disk. A file that git cannot read makes
  # git write to stderr and still exit 0 or 1: that is an ERROR, not "no match".
  git ls-files -z >"$tmp/names0" 2>/dev/null || error "$id_g: git ls-files failed"
  [ -s "$tmp/names0" ] || error "$id_g: the repository tracks no file, so there is nothing to search"
  if [ "$mode_g" = fixed ]; then
    git_plain grep -a -c -z -i -w -F -f "$list_g" >"$tmp/tree" 2>"$tmp/gerr"
  else
    git_plain grep -a -c -z -E -f "$list_g" >"$tmp/tree" 2>"$tmp/gerr"
  fi
  rc=$?
  case "$rc" in 0 | 1) ;; *) error "$id_g: git grep could not search the tracked files (exit $rc)" ;; esac
  # Only git's own "error:" and "fatal:" lines count: a wrapper may write other noise.
  if grep -a -q -E '^(error|fatal): ' "$tmp/gerr" >/dev/null 2>&1; then
    error "$id_g: git could not read a tracked file, so it was not searched"
  fi
  tracked_readable "$id_g"
  tree_lines=0
  tree_files=0
  named_files=0
  : >"$tmp/shown"
  while IFS= read -r -d '' f && IFS= read -r n; do
    case "$n" in '' | *[!0-9]*) error "$id_g: git grep gave a line that cannot be read" ;; esac
    tree_lines=$((tree_lines + n))
    tree_files=$((tree_files + 1))
    show_name "$f"
    if [ -z "$shown_name" ]; then
      named_files=$((named_files + 1))
    elif [ "$tree_files" -le 10 ]; then
      printf 'tracked file: %s (%s lines)\n' "$shown_name" "$n" >>"$tmp/shown"
    fi
  done <"$tmp/tree"

  # The staged contents of the files whose working copy differs from them: a
  # file that is the same in both is already searched above.
  staged_lines=0
  staged_files=0
  : >"$tmp/staged"
  git diff --name-only -z --no-renames >"$tmp/changed" 2>/dev/null || error "$id_g: git diff failed"
  while IFS= read -r -d '' f; do
    sha=$(git rev-parse --verify -q ":0:$f" 2>/dev/null)
    [ -n "$sha" ] || error "$id_g: a tracked file has no staged version (is a merge unfinished?), so it was not searched"
    [ "$(git cat-file -t "$sha" 2>/dev/null)" = blob ] || continue
    git cat-file blob "$sha" >"$tmp/one" 2>/dev/null || error "$id_g: git could not read a staged file"
    count_in "$tmp/one"
    if [ "$count" -gt 0 ]; then
      printf '%s\0%s\n' "$f" "$count" >>"$tmp/staged"
      staged_lines=$((staged_lines + count))
      staged_files=$((staged_files + 1))
    fi
  done <"$tmp/changed"
  : >"$tmp/shown2"
  s_lines=0
  while IFS= read -r -d '' f && IFS= read -r n; do
    s_lines=$((s_lines + 1))
    show_name "$f"
    if [ -z "$shown_name" ]; then
      named_files=$((named_files + 1))
    elif [ "$s_lines" -le 10 ]; then
      printf 'staged file: %s (%s lines)\n' "$shown_name" "$n" >>"$tmp/shown2"
    fi
  done <"$tmp/staged"

  # The names of the tracked files and every name the history has held, each
  # one tested on its own: no prefix such as "+++ b/" before it, nothing after.
  git_plain log --all -m --root --no-renames --name-only -z --format= >"$tmp/histnames" 2>/dev/null
  rc=$?
  [ "$rc" -eq 0 ] || error "$id_g: git log failed (exit $rc)"
  cat "$tmp/names0" "$tmp/histnames" | sort -z -u >"$tmp/allnames0" 2>/dev/null || error "$id_g: sort failed"
  tr '\0' '\n' <"$tmp/allnames0" >"$tmp/names"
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

  total=$((tree_lines + staged_lines + name_hits + hist_lines + ref_lines))
  if [ "$total" -gt 0 ]; then
    while IFS= read -r line; do detail "$line"; done <"$tmp/shown"
    while IFS= read -r line; do detail "$line"; done <"$tmp/shown2"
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
    local extra=""
    if [ "$staged_lines" -gt 0 ]; then extra=", $staged_lines in $staged_files staged files that differ from the working copy"; fi
    fail "$id_g $total matching lines: $tree_lines in $tree_files tracked files, $name_hits in file names, $hist_lines in history, $ref_lines in ref names or tag messages$extra"
  fi
  export LC_ALL=C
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

# Runs inline node code (text in $1, run from the repository root so that it
# finds node_modules) and keeps what it printed in $tmp/inline.out; its first
# line is `OK`, `FAIL <text>` or `ERROR <text>`. Sets $inline_kind and $inline_text.
run_inline() {
  node --input-type=module -e "$1" >"$tmp/inline.out" 2>/dev/null
  local rc=$? first
  first=$(head -n 1 "$tmp/inline.out")
  inline_kind=${first%% *}
  inline_text=${first#* }
  case "$rc:$inline_kind" in
    0:OK | 0:FAIL | 0:ERROR) ;;
    *)
      inline_kind=ERROR
      inline_text="the check ended with exit code $rc and no result"
      ;;
  esac
}

# --- the items -----------------------------------------------------------------

# P1 reads the README as Markdown (what a reader sees: a comment or a code
# block shows nothing), the example rules with the tool's own loader (only
# rules that `selftest` runs count), and the tests as TypeScript (a test ID
# counts when it is in the title of an `it`, `test` or `describe`, not in a
# comment or a string). Output: OK, FAIL <text> or ERROR <text>.
IFS= read -r -d '' P1_CODE <<'EOF'
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { fromMarkdown } from "mdast-util-from-markdown";

const out = (kind, text) => {
  process.stdout.write(text === undefined ? `${kind}\n` : `${kind} ${text}\n`);
  process.exit(0);
};
const textOf = (n) => (n.value !== undefined ? n.value : (n.children ?? []).map(textOf).join(""));

let readme;
try {
  readme = readFileSync("README.md", "utf8");
} catch {
  out("ERROR", "P1: cannot read README.md");
}
const tree = fromMarkdown(readme);
const top = tree.children;
const HEADING = "What this does not do";
const at = [];
top.forEach((n, i) => {
  if (n.type === "heading" && n.depth === 2 && textOf(n).trim() === HEADING) at.push(i);
});
if (at.length !== 1) out("FAIL", `P1 README.md has ${at.length} lines "## ${HEADING}", not 1`);
let end = top.length;
for (let i = at[0] + 1; i < top.length; i++) {
  if (top[i].type === "heading" && top[i].depth <= 2) {
    end = i;
    break;
  }
}
const counts = new Array(10).fill(0);
let other = 0;
for (const n of top.slice(at[0] + 1, end)) {
  if (n.type !== "list") continue;
  for (const item of n.children) {
    const p = item.children[0];
    const first = p && p.type === "paragraph" ? p.children[0] : undefined;
    const m = first && first.type === "strong" ? /^L([1-9])\.$/.exec(textOf(first).trim()) : null;
    if (m) counts[Number(m[1])]++;
    else other++;
  }
}
for (let i = 1; i <= 9; i++) {
  if (counts[i] !== 1) out("FAIL", `P1 README.md has ${counts[i]} bullets for L${i} in that section, not 1`);
}
if (other !== 0) out("FAIL", `P1 README.md has ${other} bullets in that section that are not L1 to L9`);

// The fixtures of the rules that selftest runs: every rule that is not retired.
let loadRulesFile;
try {
  ({ loadRulesFile } = await import(pathToFileURL(join(process.cwd(), "dist", "rules", "load.js")).href));
} catch {
  out("ERROR", "P1: dist/ is missing; run npm run build first");
}
const limits = new Set();
for (const f of ["examples/jane-doe/rules.yaml", "examples/wrenfield-aq/rules.yaml"]) {
  let loaded;
  try {
    loaded = loadRulesFile(f);
  } catch {
    loaded = { ok: false };
  }
  if (!loaded.ok || !loaded.value || !Array.isArray(loaded.value.rules)) {
    out("ERROR", "P1: cannot read the known_limits of the example rules (exit 2)");
  }
  for (const r of loaded.value.rules) {
    if (!r || r.status === "retired" || !Array.isArray(r.known_limits)) continue;
    for (const k of r.known_limits) if (k && typeof k.limit === "string") limits.add(k.limit);
  }
}
for (const i of [1, 2, 3, 4, 5, 8, 9]) {
  if (!limits.has(`L${i}`)) out("FAIL", `P1 no known_limits fixture in the example rules names L${i}`);
}

// Test IDs, in the titles of declared tests.
const files = [];
const walk = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.isFile() && /\.test\.[cm]?[jt]sx?$/.test(e.name)) files.push(p);
  }
};
try {
  walk("tests");
} catch {
  out("ERROR", "P1: cannot read the tests folder");
}
// There is no TypeScript parser to import (the compiler in node_modules has no
// script API), so this reads the code as tokens: comments, strings, templates
// and regular expressions are skipped as wholes, and a test declaration is the
// name `it`, `test` or `describe` (or the same with `.only`) called with a
// string as its first argument. The ID must be in that string.
const DECLARE = new Set(["it", "test", "describe"]);
const MODIFIER = new Set(["only", "concurrent", "sequential"]);
const BEFORE_REGEX = new Set(["return", "typeof", "case", "in", "of", "delete", "void", "throw", "new", "else", "do", "yield", "await"]);
function tokens(src) {
  const out = [];
  const stack = []; // "template" resumes after a closing brace of ${ }
  let i = 0;
  let depth = 0;
  const prev = () => out[out.length - 1];
  const readTemplate = () => {
    // at i, just after a backtick or after the closing brace of a ${ }
    let text = "";
    while (i < src.length) {
      const c = src[i];
      if (c === "\\") {
        text += src[i + 1] ?? "";
        i += 2;
      } else if (c === "`") {
        i++;
        out.push({ t: "string", v: text });
        return;
      } else if (c === "$" && src[i + 1] === "{") {
        i += 2;
        out.push({ t: "template", v: text });
        stack.push(depth);
        depth = 0;
        return;
      } else {
        text += c;
        i++;
      }
    }
    out.push({ t: "string", v: text });
  };
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
    } else if (c === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") i++;
    } else if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end === -1 ? src.length : end + 2;
    } else if (c === '"' || c === "'") {
      let text = "";
      i++;
      while (i < src.length && src[i] !== c && src[i] !== "\n") {
        if (src[i] === "\\") {
          text += src[i + 1] ?? "";
          i += 2;
        } else text += src[i++];
      }
      i++;
      out.push({ t: "string", v: text });
    } else if (c === "`") {
      i++;
      readTemplate();
    } else if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (j < src.length && /[\w$]/.test(src[j])) j++;
      out.push({ t: "id", v: src.slice(i, j) });
      i = j;
    } else if (/[0-9]/.test(c)) {
      let j = i;
      while (j < src.length && /[\w.]/.test(src[j])) j++;
      out.push({ t: "num", v: src.slice(i, j) });
      i = j;
    } else if (c === "/") {
      const p = prev();
      const regex = !p || (p.t === "p" && !")]".includes(p.v)) || (p.t === "id" && BEFORE_REGEX.has(p.v));
      if (regex) {
        let inClass = false;
        i++;
        while (i < src.length && (inClass || src[i] !== "/") && src[i] !== "\n") {
          if (src[i] === "\\") i++;
          else if (src[i] === "[") inClass = true;
          else if (src[i] === "]") inClass = false;
          i++;
        }
        i++;
        while (i < src.length && /[a-z]/.test(src[i])) i++;
        out.push({ t: "num", v: "/" });
      } else {
        out.push({ t: "p", v: c });
        i++;
      }
    } else {
      if (c === "{") depth++;
      if (c === "}") {
        if (depth === 0 && stack.length > 0) {
          depth = stack.pop();
          i++;
          readTemplate();
          continue;
        }
        depth--;
      }
      out.push({ t: "p", v: c });
      i++;
    }
  }
  return out;
}
const titles = [];
for (const f of files) {
  let text;
  try {
    text = readFileSync(f, "utf8");
  } catch {
    out("ERROR", "P1: cannot read a test file");
  }
  const tk = tokens(text);
  for (let n = 0; n < tk.length; n++) {
    const a = tk[n];
    if (a.t !== "id" || !DECLARE.has(a.v)) continue;
    const before = tk[n - 1];
    if (before && before.t === "p" && before.v === ".") continue;
    let k = n + 1;
    if (tk[k] && tk[k].v === "." && tk[k + 1] && MODIFIER.has(tk[k + 1].v)) k += 2;
    if (!tk[k] || tk[k].t !== "p" || tk[k].v !== "(") continue;
    const arg = tk[k + 1];
    if (!arg || (arg.t !== "string" && arg.t !== "template")) continue;
    let title = arg.v;
    // A template with ${ } holes: its static parts, up to the closing backtick.
    if (arg.t === "template") {
      for (let m = k + 2; m < tk.length && m < k + 400; m++) {
        if (tk[m].t === "template") title += tk[m].v;
        else if (tk[m].t === "string") {
          title += tk[m].v;
          break;
        }
      }
    }
    titles.push(title);
  }
}
if (!titles.some((t) => /T-NSZ-([0-9]+, )*07([^0-9]|$)/.test(t))) out("FAIL", "P1 no test file names T-NSZ-07 (the test for L6)");
if (!titles.some((t) => /T-NET-01([^0-9]|$)/.test(t))) out("FAIL", "P1 no test file names T-NET-01 (the test for L7)");
out("OK");
EOF

p1() {
  [ -f README.md ] && [ -r README.md ] || error "P1: cannot read README.md"
  [ -f examples/jane-doe/rules.yaml ] && [ -f examples/wrenfield-aq/rules.yaml ] || error "P1: the example rules files are missing"
  [ -d tests ] || error "P1: there is no tests folder"
  [ -f dist/rules/load.js ] || error "P1: dist/ is missing; run npm run build first"
  run_inline "$P1_CODE"
  case "$inline_kind" in
    OK) ;;
    FAIL) fail "$inline_text" ;;
    *) error "$inline_text" ;;
  esac
  passed "P1 README limits L1 to L9 each have a fixture or a test"
}

# The MIT text, as three passages. White space is collapsed before comparing,
# so a line break or a double space does not matter; the copyright line is
# not compared at all.
p2() {
  local rc p flat
  [ -f LICENSE ] && [ -r LICENSE ] || fail "P2 there is no readable LICENSE file"
  [ -s LICENSE ] || fail "P2 LICENSE is empty"
  grep -q -i -E '^[[:space:]]*placeholder' LICENSE 2>/dev/null
  rc=$?
  case "$rc" in
    0) fail "P2 LICENSE is still the placeholder" ;;
    1) ;;
    *) error "P2: grep could not read LICENSE (exit $rc)" ;;
  esac
  flat=$(tr -s '[:space:]' ' ' <LICENSE 2>/dev/null) || error "P2: cannot read LICENSE"
  for p in \
    'Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:' \
    'The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.' \
    'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.'; do
    case "$flat" in
      *"$p"*) ;;
      *) fail "P2 LICENSE does not hold the MIT licence text (DESIGN.md 9.5)" ;;
    esac
  done
  passed "P2 licence chosen"
}

# Runs gitleaks and reads its result. $1 = a label for the files of this run,
# the rest = the gitleaks command line without the report options. Sets
# $gl_found (the number of findings) and $gl_scanned (what its log says it scanned).
run_gitleaks() {
  local label=$1 rc n sfx=""
  shift
  [ "$label" = history ] || sfx=" ($label)"
  gitleaks "$@" --no-banner --no-color --redact -f json -r "$tmp/gl-$label.json" >"$tmp/gl-$label.log" 2>&1
  rc=$?
  case "$label" in
    history) gl_scanned=$(grep -E -o '[0-9]+ commits scanned' "$tmp/gl-$label.log" 2>/dev/null | head -n 1); gl_scanned=${gl_scanned%% *} ;;
    *) gl_scanned=$(grep -E -o 'scanned ~[0-9]+ bytes' "$tmp/gl-$label.log" 2>/dev/null | head -n 1); gl_scanned=${gl_scanned#scanned ~}; gl_scanned=${gl_scanned%% *} ;;
  esac
  gl_found=0
  case "$rc" in
    0)
      case "$gl_scanned" in '' | *[!0-9]*) error "P3: gitleaks exited 0 without saying how many commits it scanned$sfx" ;; esac
      [ "$gl_scanned" -gt 0 ] || error "P3: gitleaks scanned no commit, so nothing was checked$sfx"
      [ -f "$tmp/gl-$label.json" ] || error "P3: gitleaks wrote no report$sfx"
      n=$(tr -d '[:space:]' <"$tmp/gl-$label.json")
      [ "$n" = "[]" ] || error "P3: gitleaks exited 0 but its report is not empty$sfx"
      ;;
    1)
      grep -q '"RuleID"' "$tmp/gl-$label.json" 2>/dev/null || error "P3: gitleaks failed without a finding$sfx"
      gl_found=$(grep -c '"RuleID"' "$tmp/gl-$label.json" 2>/dev/null)
      ;;
    *) error "P3: gitleaks exited $rc$sfx" ;;
  esac
}

p3() {
  local scanned
  need_full P3
  command -v gitleaks >/dev/null 2>&1 || error "P3: gitleaks is not installed, so the secret scan could not run"
  # The history of every ref. `-m` makes git show a merge against each of its
  # parents: without it a merge shows no patch, and a secret that only the
  # merge brings in is never seen.
  run_gitleaks history git --log-opts="--all -m" "$root"
  [ "$gl_found" -eq 0 ] || fail "P3 gitleaks found $gl_found possible secrets; run: gitleaks git --no-banner --redact --log-opts=\"--all -m\" ."
  scanned=$gl_scanned
  # The tracked files, as they are on disk and as they are staged. An
  # untracked or ignored file is not scanned.
  snapshot_tracked "$tmp/disk" "$tmp/staged-tree" P3
  run_gitleaks disk dir "$tmp/disk"
  [ "$gl_found" -eq 0 ] || fail "P3 gitleaks found $gl_found possible secrets in the tracked files as they are on disk"
  run_gitleaks staged dir "$tmp/staged-tree"
  [ "$gl_found" -eq 0 ] || fail "P3 gitleaks found $gl_found possible secrets in the staged files"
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
    1) fail "P11 $(safe_text "${run_last#FAIL check-deps: }")" ;;
    *) error "P11: $(safe_text "${run_last#ERROR check-deps: }")" ;;
  esac
  passed "P11 zero model calls and no network (check-deps)"
}

p12() {
  [ -f scripts/check-provenance.js ] || error "P12: scripts/check-provenance.js is missing"
  run_node scripts/check-provenance.js "$HARNESS_LOG"
  case "$run_rc" in
    0) ;;
    1) fail "P12 $(safe_text "${run_last#FAIL provenance: }")" ;;
    *) error "P12: $(safe_text "${run_last#ERROR provenance: }")" ;;
  esac
  passed "P12 the README build table matches the log"
}

# P13 reads each workflow as YAML and tests every `uses` value (of a job and of
# a step): it ends in @ and 40 hex digits, or it is a local path (./...).
# A comment, a name or a string elsewhere cannot satisfy it.
IFS= read -r -d '' P13_CODE <<'EOF'
import { readFileSync, readdirSync } from "node:fs";
import { LineCounter, isAlias, isMap, isScalar, isSeq, parseDocument } from "yaml";

const out = (kind, text) => {
  process.stdout.write(text === undefined ? `${kind}\n` : `${kind} ${text}\n`);
  process.exit(0);
};
const dir = ".github/workflows";
let names;
try {
  names = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();
} catch {
  names = [];
}
if (names.length === 0) out("ERROR", "P13: there is no workflow file in .github/workflows, so nothing was checked");
let uses = 0;
for (const f of names) {
  let text;
  try {
    text = readFileSync(`${dir}/${f}`, "utf8");
  } catch {
    out("ERROR", `P13: cannot read the workflow file ${dir}/${f}`);
  }
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines });
  if (doc.errors.length > 0) out("ERROR", `P13: ${dir}/${f} does not parse as YAML`);
  const res = (n) => (isAlias(n) ? n.resolve(doc) : n);
  const get = (map, key) => {
    map = res(map);
    if (!isMap(map)) return undefined;
    for (const p of map.items) if (isScalar(p.key) && p.key.value === key) return p.value;
    return undefined;
  };
  const check = (holder) => {
    const v = get(holder, "uses");
    if (v === undefined) return;
    uses++;
    const line = (res(holder) && lines.linePos((v.range ?? res(holder).range ?? [0])[0]).line) || 1;
    const value = isScalar(res(v)) ? res(v).value : undefined;
    if (typeof value !== "string") out("FAIL", `P13 ${dir}/${f} line ${line} has a uses: that is not a string`);
    if (value.startsWith("./")) return;
    if (!/^[^\s@]+@[0-9a-f]{40}$/.test(value)) out("FAIL", `P13 ${dir}/${f} line ${line} has a uses: that is not pinned to a full commit SHA`);
  };
  const jobs = get(doc.contents, "jobs");
  const jobsMap = res(jobs);
  if (isMap(jobsMap)) {
    for (const j of jobsMap.items) {
      check(j.value);
      const steps = res(get(j.value, "steps"));
      if (isSeq(steps)) for (const s of steps.items) check(s);
    }
  }
}
if (uses === 0) out("ERROR", `P13: no uses: line was found in ${names.length} workflow files, so nothing was checked`);
out("OK", String(uses));
EOF

p13() {
  run_inline "$P13_CODE"
  case "$inline_kind" in
    OK) ;;
    FAIL) fail "P13 $(safe_text "${inline_text#P13 }")" ;;
    *) error "P13: $(safe_text "${inline_text#P13: }")" ;;
  esac
  passed "P13 every action is pinned ($inline_text uses: lines)"
}

p14() {
  local rc n f
  git ls-files -z >"$tmp/names0" 2>/dev/null || error "P14: git ls-files failed"
  [ -s "$tmp/names0" ] || error "P14: the repository tracks no file"
  grep -a -z -i -E 'private' "$tmp/names0" >"$tmp/privatefiles" 2>/dev/null
  rc=$?
  case "$rc" in 0 | 1) ;; *) error "P14: grep could not search the file names (exit $rc)" ;; esac
  if [ "$rc" -eq 0 ]; then
    n=0
    while IFS= read -r -d '' f; do
      n=$((n + 1))
      show_name "$f"
      if [ -n "$shown_name" ]; then
        detail "tracked: $shown_name"
      fi
    done <"$tmp/privatefiles"
    fail "P14 $n tracked files have \"private\" in their name"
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
