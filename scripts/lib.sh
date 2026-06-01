# Shared POSIX-sh helpers for the bootstrap scripts. Sourced, not executed.

# fetch URL OUTFILE -- download over HTTPS only, refusing any protocol
# downgrade even across redirects, and aborting a stalled transfer (no
# progress for ~60s, with wget retries capped) so a hung mirror can't block a
# commit/rebase forever. Stall-based, not a hard total cap, so a slow-but-
# progressing download is never killed. curl, falling back to wget.
fetch() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --proto '=https' --proto-redir '=https' \
      --connect-timeout 30 --speed-limit 1024 --speed-time 60 \
      "$1" -o "$2"
  else
    wget --https-only --tries=2 --connect-timeout=30 --read-timeout=60 \
      -qO "$2" "$1"
  fi
}

# sha256_of FILE -- print the file's lowercase SHA-256 hex digest.
sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}
