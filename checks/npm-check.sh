#!/usr/bin/env bash
# Gate for every claims-lint work order: the project's own `npm run check`
# (type check, then vitest), plus an ownership check when the harness runs it.
# Exit codes: 0 PASS, 1 FAIL (the work is wrong), 3 ERROR (could not judge).
# The last line printed is the result line: PASS|FAIL|ERROR npm-check: <text>.
set -u
name=npm-check
error() { echo "ERROR $name: $*" >&2; exit 3; }
fail()  { echo "FAIL $name: $*" >&2; exit 1; }

[ -f package.json ] || fail "no package.json at the worktree root; the skeleton (work order 001) creates it"
[ -f .nvmrc ] || fail "no .nvmrc at the worktree root; DESIGN.md section 9.1 requires a pinned Node version"

# Node must match .nvmrc. Fall back to nvm when the caller's PATH has another version.
want=$(tr -d ' \nv' < .nvmrc)
have=$(node -v 2>/dev/null | tr -d 'v')
if [ "${have%%.*}" != "${want%%.*}" ] && [ -s "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1091
  . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1 && nvm use --silent >/dev/null 2>&1
  have=$(node -v 2>/dev/null | tr -d 'v')
fi
[ "${have%%.*}" = "${want%%.*}" ] || error "Node ${have:-missing} on PATH, .nvmrc wants $want; install it (nvm install) and rerun"
[ -d node_modules ] || error "node_modules missing; run npm ci in the worktree first"

# Ownership: every changed or untracked path must be owned (HARNESS_OWNED is set by the harness).
owned_note="ownership not checked (HARNESS_OWNED unset)"
if [ -n "${HARNESS_OWNED:-}" ]; then
  base=$(git merge-base HEAD main 2>/dev/null) || error "cannot find the merge base with main"
  stray=""
  while IFS= read -r path; do
    [ -z "$path" ] && continue
    ok=""
    while IFS= read -r own; do
      [ -z "$own" ] && continue
      case "$own" in
        */) case "$path" in "$own"*) ok=1 ;; esac ;;
        *)  [ "$path" = "$own" ] && ok=1 ;;
      esac
      [ -n "$ok" ] && break
    done <<< "$HARNESS_OWNED"
    [ -z "$ok" ] && stray="$stray $path"
  done < <( { git diff --name-only "$base"; git ls-files --others --exclude-standard; } | sort -u )
  [ -n "$stray" ] && fail "changed paths the work order does not own:$(echo "$stray" | tr ' ' '\n' | head -5 | tr '\n' ' ')"
  owned_note="only owned paths changed"
fi

log=$(mktemp "${TMPDIR:-/tmp}/npm-check.XXXXXX") || error "cannot create a temp file"
trap 'rm -f "$log"' EXIT
NO_COLOR=1 FORCE_COLOR=0 npm run check >"$log" 2>&1
code=$?
if [ "$code" -ne 0 ]; then
  tail -n 40 "$log" >&2
  if grep -q 'Missing script: "check"' "$log"; then
    fail "package.json has no \"check\" script (DESIGN.md section 9.1)"
  fi
  fail "npm run check exited $code; the type check or a test failed (details above)"
fi

tests=$(grep -E '^ *Tests +[0-9]+ passed' "$log" | tail -1 | sed -E 's/^ *Tests +([0-9]+) passed.*/\1/')
files=$(grep -E '^ *Test Files +[0-9]+ passed' "$log" | tail -1 | sed -E 's/^ *Test Files +([0-9]+) passed.*/\1/')
[ -n "$tests" ] || error "npm run check exited 0 but printed no vitest summary; cannot tell what ran"
echo "PASS $name: type check clean, $tests tests passed in $files files; $owned_note"
