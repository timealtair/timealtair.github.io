#!/bin/sh
# Background static server (+ optional cloudflared tunnel) for the cloth app.
# All state (logs, pidfiles, bootstrapped cloudflared) stays in ./.local/.
# Subcommands: dev | tunnel | stop | logs
set -eu

REPO=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
LOCAL="$REPO/.local"
PORT="${PORT:-8000}"
export PORT
SERVE_LOG="$LOCAL/serve.log"
SERVE_PID="$LOCAL/serve.pid"
TUNNEL_LOG="$LOCAL/tunnel.log"
TUNNEL_PID="$LOCAL/tunnel.pid"
mkdir -p "$LOCAL"

alive() { [ -f "$1" ] && kill -0 "$(cat "$1")" 2>/dev/null; }

fetch() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$1" -o "$2"
  else
    wget -qO "$2" "$1"
  fi
}

wait_ready() { # logfile pattern pidfile label
  i=0
  while [ "$i" -lt 100 ]; do
    if ! alive "$3"; then
      echo "$4 failed to start:" >&2
      sed 's/^/  /' "$1" >&2 2>/dev/null || true
      exit 1
    fi
    grep -q "$2" "$1" 2>/dev/null && return 0
    sleep 0.1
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
  : > "$SERVE_LOG"
  setsid sh -c 'exec sh "$1" node "$2"' sh \
    "$REPO/scripts/with-node.sh" "$REPO/scripts/serve.mjs" \
    >> "$SERVE_LOG" 2>&1 < /dev/null &
  echo $! > "$SERVE_PID"
  wait_ready "$SERVE_LOG" "serving at" "$SERVE_PID" "server"
  echo "serving at http://127.0.0.1:$PORT/"
}

find_cloudflared() {
  if [ -x "$LOCAL/bin/cloudflared" ]; then
    echo "$LOCAL/bin/cloudflared"; return 0
  fi
  if command -v cloudflared >/dev/null 2>&1; then
    command -v cloudflared; return 0
  fi
  if [ -x "$HOME/.tools/cloudflared" ]; then
    echo "$HOME/.tools/cloudflared"; return 0
  fi
  arch=$(uname -m)
  case "$arch" in
    x86_64) a=amd64 ;;
    aarch64 | arm64) a=arm64 ;;
    *) echo "cloudflared: unsupported arch $arch" >&2; exit 1 ;;
  esac
  mkdir -p "$LOCAL/bin"
  base="https://github.com/cloudflare/cloudflared/releases/latest/download"
  echo "bootstrapping cloudflared into .local/bin ..." >&2
  fetch "$base/cloudflared-linux-$a" "$LOCAL/bin/cloudflared"
  chmod +x "$LOCAL/bin/cloudflared"
  echo "$LOCAL/bin/cloudflared"
}

start_tunnel() {
  cf=$(find_cloudflared)
  if alive "$TUNNEL_PID"; then
    echo "tunnel already running (pid $(cat "$TUNNEL_PID"))"
  else
    : > "$TUNNEL_LOG"
    setsid sh -c \
      'exec "$1" tunnel --url "http://127.0.0.1:$2" --no-autoupdate' \
      sh "$cf" "$PORT" >> "$TUNNEL_LOG" 2>&1 < /dev/null &
    echo $! > "$TUNNEL_PID"
  fi
  url=""
  i=0
  while [ "$i" -lt 150 ]; do
    if ! alive "$TUNNEL_PID"; then
      echo "tunnel failed to start:" >&2
      sed 's/^/  /' "$TUNNEL_LOG" >&2 2>/dev/null || true
      exit 1
    fi
    url=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' \
      "$TUNNEL_LOG" | head -n1 || true)
    [ -n "$url" ] && break
    sleep 0.2
    i=$((i + 1))
  done
  if [ -n "$url" ]; then
    echo "public URL: $url"
  else
    echo "tunnel: public URL not ready yet; run: make logs" >&2
  fi
}

stop_one() { # pidfile label
  if [ -f "$1" ]; then
    pid=$(cat "$1" 2>/dev/null || true)
    if [ -n "${pid:-}" ] && kill -0 "$pid" 2>/dev/null; then
      kill -TERM -- "-$pid" 2>/dev/null \
        || kill -TERM "$pid" 2>/dev/null || true
      echo "stopped $2 (pid $pid)"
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
  stop) stop_one "$TUNNEL_PID" tunnel; stop_one "$SERVE_PID" server ;;
  logs) show_logs ;;
  *) echo "usage: serve-bg.sh {dev|tunnel|stop|logs}" >&2; exit 2 ;;
esac
