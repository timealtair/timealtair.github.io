# Shared POSIX-sh helpers for the bootstrap scripts. Sourced, not executed.

# fetch URL OUTFILE -- download with curl, falling back to wget.
fetch() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$1" -o "$2"
  else
    wget -qO "$2" "$1"
  fi
}
