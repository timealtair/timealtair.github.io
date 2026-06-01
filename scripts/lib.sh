# Shared POSIX-sh helpers for the bootstrap scripts. Sourced, not executed.

# fetch URL OUTFILE -- download over HTTPS only, refusing any protocol
# downgrade even across redirects, with curl, falling back to wget.
fetch() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --proto '=https' --proto-redir '=https' "$1" -o "$2"
  else
    wget --https-only -qO "$2" "$1"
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
