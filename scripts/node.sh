#!/bin/sh
# Runs the first Node.js that is new enough (22.18+), so an older default on PATH
# does not matter. Reads .env from the project folder if there is one.
ok() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=18)?0:1)' 2>/dev/null; }
root="$(cd "$(dirname "$0")/.." && pwd)"
for n in "${SEO_CREW_NODE:-}" "$(command -v node || true)" /opt/homebrew/opt/node@22/bin/node /usr/local/opt/node@22/bin/node; do
  if [ -n "$n" ] && [ -x "$n" ] && ok "$n"; then
    if [ "${1:-}" = "--which" ]; then echo "$n"; exit 0; fi
    if [ -f "$root/.env" ]; then exec "$n" --disable-warning=ExperimentalWarning --env-file="$root/.env" "$@"; fi
    exec "$n" --disable-warning=ExperimentalWarning "$@"
  fi
done
echo "Node.js 22.18 or newer is required (https://nodejs.org). Or set SEO_CREW_NODE to its path." >&2
exit 1
