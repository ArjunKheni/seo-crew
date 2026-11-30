#!/bin/sh
# One-command setup: installs pinned dependencies, checks the code and runs the
# offline demo. Nothing is published and no API key is needed.
#   ./setup.sh             everything
#   ./setup.sh --minimal   agents only: no model SDK, no starter site
set -eu
cd "$(dirname "$0")"
NODE="$(sh scripts/node.sh --which)"
PATH="$(dirname "$NODE"):$PATH"; export PATH
echo "Node $("$NODE" -v)"
if [ "${1:-}" = "--minimal" ]; then
  npm ci --no-fund --no-audit --omit=optional
else
  npm ci --no-fund --no-audit
  echo "Installing the starter site (image and Markdown libraries, open-licence fonts)"
  npm ci --no-fund --no-audit --prefix starter-site
fi
npm run --silent typecheck
npm run --silent catalog -- --check
sh scripts/node.sh src/demo.ts
cat <<'NEXT'

Setup complete. Next:
  npm run dashboard -- --demo            watch the nine agents work, in your browser
  npm run audit -- https://your-site     check your live site (read-only, no key)
  npm run init                           connect your own project
NEXT
