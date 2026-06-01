#!/bin/sh
# Background static server (+ optional cloudflared tunnel) for the cloth app.
# All state (logs, pidfiles, bootstrapped cloudflared) stays in ./.local/.
# Subcommands: dev | tunnel | stop | logs
set -eu

REPO=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
LOCAL="$REPO/.local"
PORT="${PORT:-8000}"
export PORT
# Never let an inherited SERVE_ROOT/HOST widen what these targets expose: the
# tunnel needs only loopback, and the docroot is always public/.
unset SERVE_ROOT
HOST=127.0.0.1
export HOST
SERVE_LOG="$LOCAL/serve.log"
SERVE_PID="$LOCAL/serve.pid"
TUNNEL_LOG="$LOCAL/tunnel.log"
TUNNEL_PID="$LOCAL/tunnel.pid"
mkdir -p "$LOCAL"
. "$REPO/scripts/lib.sh"

alive() { [ -f "$1" ] && kill -0 "$(cat "$1")" 2>/dev/null; }

# spawn LOGFILE PIDFILE CMD... -- run CMD fully detached (setsid + closed
# stdin), logging to LOGFILE and recording its pid in PIDFILE.
spawn() {
  lf=$1
  pf=$2
  shift 2
  : > "$lf"
  setsid "$@" >> "$lf" 2>&1 < /dev/null &
  echo $! > "$pf"
  chmod 600 "$pf"
}

# wait_for LOGFILE PATTERN PIDFILE LABEL -- poll LOGFILE until PATTERN matches
# (echoing the first match) or the process dies / a timeout elapses.
wait_for() {
  i=0
  while [ "$i" -lt 150 ]; do
    if ! alive "$3"; then
      echo "$4 failed to start:" >&2
      sed 's/^/  /' "$1" >&2 2>/dev/null || true
      exit 1
    fi
    m=$(grep -m1 -oE "$2" "$1" 2>/dev/null || true)
    if [ -n "$m" ]; then printf '%s\n' "$m"; return 0; fi
    sleep 0.2
    i=$((i + 1))
  done
  echo "$4: timed out waiting for readiness" >&2
  exit 1
}

start_server() {
  if alive "$SERVE_PID"; then
    echo "server already running (pid $(cat "$SERVE_PID"))"
    return 0
  fi
  spawn "$SERVE_LOG" "$SERVE_PID" \
    sh "$REPO/scripts/with-node.sh" node "$REPO/scripts/serve.mjs"
  wait_for "$SERVE_LOG" 'serving at http://[^ ]+' "$SERVE_PID" server \
    >/dev/null
  echo "serving at http://127.0.0.1:$PORT/"
}

# Pinned cloudflared, SHA-256-verified before exec (mirrors the Node
# bootstrap). Bump CF_VERSION and both hashes together.
CF_VERSION="2026.5.2"
CF_SHA_AMD64=5286698547f03df745adb2355f04c12dde52ef425491e81f433642d695521886
CF_SHA_ARM64=5a4e8ce2701105271412059f44b6a0bf1ae4542b4d98ff3180c0c019443a5815

cf_expected() {
  case "$(uname -m)" in
    x86_64) echo "$CF_SHA_AMD64" ;;
    aarch64 | arm64) echo "$CF_SHA_ARM64" ;;
    *) echo "" ;;
  esac
}

install_cloudflared() {
  case "$(uname -m)" in
    x86_64) a=amd64 ;;
    aarch64 | arm64) a=arm64 ;;
    *) echo "cloudflared: unsupported arch $(uname -m)" >&2; exit 1 ;;
  esac
  want=$(cf_expected)
  mkdir -p "$LOCAL/bin"
  chmod 700 "$LOCAL/bin"
  url="https://github.com/cloudflare/cloudflared/releases/download"
  tmp="$LOCAL/bin/cloudflared.tmp"
  echo "bootstrapping cloudflared $CF_VERSION into .local/bin ..." >&2
  fetch "$url/$CF_VERSION/cloudflared-linux-$a" "$tmp"
  if [ "$(sha256_of "$tmp")" != "$want" ]; then
    echo "cloudflared: checksum mismatch; refusing to use it" >&2
    rm -f "$tmp"
    exit 1
  fi
  chmod +x "$tmp"
  mv "$tmp" "$LOCAL/bin/cloudflared"
}

find_cloudflared() {
  # A binary we bootstrapped is re-verified on every use (the cache dir is
  # otherwise trusted only as much as its filesystem perms).
  if [ -x "$LOCAL/bin/cloudflared" ] \
     && [ "$(sha256_of "$LOCAL/bin/cloudflared")" = "$(cf_expected)" ]; then
    echo "$LOCAL/bin/cloudflared"; return 0
  fi
  if command -v cloudflared >/dev/null 2>&1; then
    command -v cloudflared; return 0
  fi
  if [ -x "$HOME/.tools/cloudflared" ]; then
    echo "$HOME/.tools/cloudflared"; return 0
  fi
  install_cloudflared
  echo "$LOCAL/bin/cloudflared"
}

start_tunnel() {
  cf=$(find_cloudflared)
  if ! alive "$TUNNEL_PID"; then
    spawn "$TUNNEL_LOG" "$TUNNEL_PID" \
      "$cf" tunnel --url "http://127.0.0.1:$PORT" --no-autoupdate
  fi
  url=$(wait_for "$TUNNEL_LOG" \
    'https://[a-z0-9-]+\.trycloudflare\.com' "$TUNNEL_PID" tunnel)
  echo "public URL: $url"
  echo "WARNING: PUBLIC + UNAUTHENTICATED -- anyone with this URL can read" \
    "everything under public/. Stop it with: make stop" >&2
}

stop_one() { # pidfile label cmdline-pattern
  if [ -f "$1" ]; then
    pid=$(cat "$1" 2>/dev/null || true)
    cl="/proc/$pid/cmdline"
    if [ -n "${pid:-}" ] && kill -0 "$pid" 2>/dev/null; then
      if [ -r "$cl" ]; then
        # Only group-kill if the pid is still our program -- guards against
        # PID reuse and a tampered (group-writable) pidfile.
        if tr '\0' ' ' < "$cl" | grep -qF -- "$3"; then
          kill -TERM -- "-$pid" 2>/dev/null \
            || kill -TERM "$pid" 2>/dev/null || true
          echo "stopped $2 (pid $pid)"
        else
          echo "$2: pid $pid is not ours (stale pidfile); not killing" >&2
        fi
      else
        kill -TERM "$pid" 2>/dev/null || true
        echo "stopped $2 (pid $pid)"
      fi
    fi
    rm -f "$1"
  fi
}

show_logs() {
  for pair in "server:$SERVE_LOG" "tunnel:$TUNNEL_LOG"; do
    name=${pair%%:*}
    file=${pair#*:}
    echo "=== $name ($file) ==="
    if [ -f "$file" ]; then tail -n 40 "$file"; else echo "(no log yet)"; fi
  done
}

case "${1:-}" in
  dev) start_server ;;
  tunnel) start_server; start_tunnel ;;
  stop)
    stop_one "$TUNNEL_PID" tunnel "cloudflared tunnel"
    stop_one "$SERVE_PID" server "scripts/serve.mjs"
    ;;
  logs) show_logs ;;
  *) echo "usage: serve-bg.sh {dev|tunnel|stop|logs}" >&2; exit 2 ;;
esac
