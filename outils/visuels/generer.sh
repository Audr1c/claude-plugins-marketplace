#!/usr/bin/env bash
# Refait toutes les images des README (plugins/*/docs/*.png et docs/banniere.png).
# Avec des arguments, seulement celles dont le chemin en contient un : ./generer.sh tracker-bars banniere
# EQUIPE_SRC=<dossier du mod equipe> synchronise d'abord plugins/equipe (synchroniser.sh).
# Prérequis : Node 20+, Python 3, Google Chrome (ou CHROME=/chemin/vers/chrome).
set -euo pipefail
cd "$(dirname "$0")"
REPO="$(cd ../.. && pwd)"
[ -d node_modules ] || npm install --silent
if [ -n "${EQUIPE_SRC:-}" ]; then ./synchroniser.sh "$EQUIPE_SRC"; fi
python3 make_data.py >/dev/null
for p in tracker-bars reglages; do
  sed "s#from 'claude-code'#from './shim.js'#" "$REPO/plugins/$p/hooks/register.tsx" > "$p.tsx"
  ./node_modules/.bin/esbuild "$p.tsx" --bundle --format=esm --platform=node \
    --jsx-factory=h --jsx-fragment=Fragment --outfile="$p.mjs" --log-level=warning
done
# equipe : plusieurs fichiers, et des modules Client bundlés à part.
for m in register card timeline journal link; do
  out=equipe-$m.mjs
  [ "$m" = register ] && out=equipe.mjs
  ./node_modules/.bin/esbuild "$REPO/plugins/equipe/hooks/$m.tsx" --bundle --format=esm --platform=node \
    --alias:claude-code=./shim.js --tsconfig-raw='{}' --jsx-factory=h --jsx-fragment=Fragment --outfile="$out" --log-level=warning
done
TZ=Europe/Paris node build.mjs "$REPO" "$@"
