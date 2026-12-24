#!/usr/bin/env bash
# Refait toutes les images des README (plugins/*/docs/*.png et docs/banniere.png).
# Avec un argument, seulement celles dont le chemin le contient : ./generer.sh tracker-bars
# Prérequis : Node 20+, Python 3, Google Chrome (ou CHROME=/chemin/vers/chrome).
set -euo pipefail
cd "$(dirname "$0")"
REPO="$(cd ../.. && pwd)"
[ -d node_modules ] || npm install --silent
python3 make_data.py >/dev/null
for p in tracker-bars reglages; do
  sed "s#from 'claude-code'#from './shim.js'#" "$REPO/plugins/$p/hooks/register.tsx" > "$p.tsx"
  ./node_modules/.bin/esbuild "$p.tsx" --bundle --format=esm --platform=node \
    --jsx-factory=h --jsx-fragment=Fragment --outfile="$p.mjs" --log-level=warning
done
TZ=Europe/Paris node build.mjs "$REPO" "${1:-}"
