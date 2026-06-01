#!/bin/sh
# Ensure a usable Node (>=18) is on PATH -- preferring one already on the box,
# else bootstrapping a pinned one into ./.local/ -- then exec the given
# command. Every Node-using Makefile target funnels through here so the
# toolchain self-installs on a bare "gpu namespace" with nothing preinstalled.
set -eu

REPO=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
LOCAL="$REPO/.local"
NODE_VERSION="v22.22.3"

# Keep npm + puppeteer caches inside the repo, never in $HOME.
export npm_config_cache="$LOCAL/npm-cache"
export PUPPETEER_CACHE_DIR="$LOCAL/puppeteer"
. "$REPO/scripts/lib.sh"

node_ok() {
  v=$("$1" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
  [ "$v" -ge 18 ] 2>/dev/null
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

bootstrap_node() {
  case "$(uname -m)" in
    x86_64) arch=x64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) echo "with-node: unsupported arch $(uname -m)" >&2; exit 1 ;;
  esac
  base="https://nodejs.org/dist/$NODE_VERSION"
  pkg="node-$NODE_VERSION-linux-$arch"
  mkdir -p "$LOCAL"
  tarball="$LOCAL/$pkg.tar.gz"
  sums="$LOCAL/SHASUMS256.txt"
  echo "with-node: bootstrapping $pkg into .local ..." >&2
  fetch "$base/$pkg.tar.gz" "$tarball"
  fetch "$base/SHASUMS256.txt" "$sums"
  expected=$(grep " $pkg.tar.gz\$" "$sums" | cut -d' ' -f1)
  actual=$(sha256_of "$tarball")
  if [ -z "$expected" ] || [ "$expected" != "$actual" ]; then
    echo "with-node: checksum mismatch for $pkg.tar.gz" >&2
    rm -f "$tarball" "$sums"
    exit 1
  fi
  tar -xzf "$tarball" -C "$LOCAL"
  rm -rf "$LOCAL/node"
  mv "$LOCAL/$pkg" "$LOCAL/node"
  rm -f "$tarball" "$sums"
}

# Resolution ladder (mirrors serve-bg.sh's find_cloudflared): a node already
# bootstrapped into .local, then PATH, then the portable ~/.tools install,
# else download. bootstrap_node runs in this shell so its exit aborts cleanly.
TOOLS_NODE="$HOME/.tools/node-current/bin"
if [ -x "$LOCAL/node/bin/node" ]; then
  NODE_BIN="$LOCAL/node/bin"
elif command -v node >/dev/null 2>&1 && node_ok node; then
  NODE_BIN=$(dirname "$(command -v node)")
elif [ -x "$TOOLS_NODE/node" ] && node_ok "$TOOLS_NODE/node"; then
  NODE_BIN="$TOOLS_NODE"
else
  bootstrap_node
  NODE_BIN="$LOCAL/node/bin"
fi

PATH="$NODE_BIN:$PATH"
export PATH
exec "$@"
