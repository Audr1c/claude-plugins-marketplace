#!/usr/bin/env bash
# Recopie le mod equipe d'un dossier source vers plugins/equipe, sans Chrome.
# Usage : ./synchroniser.sh /chemin/vers/le/mod/equipe
# agents/, skills/, hooks/ et types/ sont remplacés en entier. README.md et docs/ ne sont pas touchés ;
# les types générés (.claude-plugin/types) et les dossiers .claude ne se copient pas.
set -euo pipefail
SRC="${1:?Usage : synchroniser.sh <dossier du mod equipe>}"
DEST="$(cd "$(dirname "$0")/../.." && pwd)/plugins/equipe"
DIRS="agents skills hooks types"
FILES="tsconfig.json .claude-plugin/plugin.json"

for d in $DIRS; do [ -d "$SRC/$d" ] || { echo "Manquant : $SRC/$d" >&2; exit 1; }; done
for f in $FILES; do [ -f "$SRC/$f" ] || { echo "Manquant : $SRC/$f" >&2; exit 1; }; done
[ "$(cd "$SRC" && pwd -P)" != "$(cd "$DEST" && pwd -P)" ] || { echo "La source est la destination." >&2; exit 1; }

mkdir -p "$DEST/.claude-plugin"
for d in $DIRS; do
  rm -rf "${DEST:?}/$d"
  cp -R "$SRC/$d" "$DEST/$d"
  find "$DEST/$d" -name .claude -prune -exec rm -rf {} +
done
for f in $FILES; do cp "$SRC/$f" "$DEST/$f"; done
echo "ok plugins/equipe synchronisé"
