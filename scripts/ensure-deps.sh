#!/bin/sh
# Install the dev-only type tooling (typescript + type stubs) into
# node_modules when missing. Used only by `make type`; npm caches stay in
# ./.local (set by with-node.sh, which this runs under). The shipped app
# never depends on any of this -- it stays plain JS with no build step.
set -eu

REPO=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$REPO"

if [ -x node_modules/.bin/tsc ]; then
  exit 0
fi
if [ -f package-lock.json ]; then
  npm ci --no-audit --no-fund
else
  npm install --no-audit --no-fund
fi
