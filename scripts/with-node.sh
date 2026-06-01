#!/bin/sh
# Ensure a usable Node (>=18) is on PATH, bootstrapping a pinned one into
# ./.local/ when the box has none, then exec the given command. Every
# Node-using Makefile target funnels through here so the toolchain
# self-installs on a bare "gpu namespace" with nothing preinstalled.
set -eu

REPO=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
LOCAL="$REPO/.local"
NODE_VERSION="v22.22.3"

# Keep npm + puppeteer caches inside the repo, never in $HOME.
export npm_config_cache="$LOCAL/npm-cache"
export PUPPETEER_CACHE_DIR="$LOCAL/puppeteer"

node_major() {
  node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0
}

usable_path_node() {
  command -v node >/dev/null 2>&1 || return 1
  [ "$(node_major)" -ge 18 ] 2>/dev/null
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

fetch() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$1" -o "$2"
  else
    wget -qO "$2" "$1"
  fi
}

bootstrap_node() {
  arch=$(uname -m)
  case "$arch" in
    x86_64) arch=x64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) echo "with-node: unsupported arch $arch" >&2; exit 1 ;;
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

if [ -x "$LOCAL/node/bin/node" ]; then
  PATH="$LOCAL/node/bin:$PATH"
elif usable_path_node; then
  :
else
  bootstrap_node
  PATH="$LOCAL/node/bin:$PATH"
fi
export PATH

exec "$@"
