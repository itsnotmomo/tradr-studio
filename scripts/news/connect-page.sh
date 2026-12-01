#!/bin/bash
# Connects ONE Instagram page to the poster (#380): opens a Chrome window for that page only, you sign in to that page's
# account (only that one), close the window, and the page is checked ("Connected" in Tradr Media → Settings → Pages).
#   scripts/news/connect-page.sh range_fx        (the page's id is shown in Settings → Pages)
cd "$(dirname "$0")/../.." || exit 1
[ -n "$1" ] || { echo "usage: scripts/news/connect-page.sh <page id, e.g. range_fx>"; exit 1; }
export PATH="$HOME/.nvm/versions/node/v20.19.5/bin:/usr/local/bin:/opt/homebrew/bin:$PATH"
exec node node_modules/tsx/dist/cli.mjs --env-file=.env.local --conditions=react-server scripts/news/poster.ts login "$1"
