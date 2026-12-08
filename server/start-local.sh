#!/bin/sh
# TeXTogether: compile on this computer. Run ./start-local.sh (or double-click on a Mac) and keep the window open.
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null 2>&1 || { echo "Node.js is not installed. Get the LTS version from https://nodejs.org/ and run this again."; exit 1; }
[ -d node_modules ] || { echo "Installing, one time only..."; npm install --omit=dev --no-audit --no-fund || exit 1; }
exec node server.js --local
