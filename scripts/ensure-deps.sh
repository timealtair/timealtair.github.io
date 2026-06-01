#!/bin/sh
# Install the dev-only type tooling (typescript + type stubs) into
# node_modules when missing. Used only by `make type`; npm caches stay in
# ./.local (set by with-node.sh, which this runs under). The shipped app
# never depends on any of this -- it stays plain JS with no build step.
#
# --ignore-scripts: none of typescript/@types/* need install scripts, and
# this gate runs implicitly (make check, the pre-commit hook), so dependency
# lifecycle scripts must never auto-execute here. The committed lockfile is
# required so every install is pinned + integrity-checked (never floating).
set -eu

REPO=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$REPO"

if [ -x node_modules/.bin/tsc ]; then
  exit 0
fi
if [ ! -f package-lock.json ]; then
  echo "ensure-deps: package-lock.json missing; refusing to install with" \
    "floating versions. Restore the lockfile and retry." >&2
  exit 1
fi
npm ci --no-audit --no-fund --ignore-scripts
