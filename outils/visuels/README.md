# Visuels des README

Les images de `plugins/*/docs/` et `docs/banniere.png` ne sont pas des captures d'écran. Elles sont **rendues à partir du vrai code des mods** :

1. `make_data.py` fabrique un relevé fictif du tracker et un usage de session fictif. Aucune donnée réelle n'est utilisée.
2. `generer.sh` compile chaque `hooks/register.tsx` avec esbuild. Le module `claude-code` y est remplacé par `shim.js`.
3. `harness.mjs` simule le moteur des mods (état, horloge, fichiers, usage de session), appelle leurs vrais handlers `ui.render` (bande, pied du prompt, panneaux) et transforme les `Box`, `Text` et `Button` obtenus en HTML.
4. `build.mjs` place ce HTML dans une fenêtre d'application stylisée, en thème clair et sombre, puis fait la capture avec Chrome (puppeteer-core), en résolution ×2.

Pour tout refaire, par exemple après une modification d'un mod :

```bash
./outils/visuels/generer.sh
```

Pour ne refaire que les images d'un plugin : `./outils/visuels/generer.sh tracker-bars`. Celles de tracker-bars existent en anglais (`docs/en/`) et en français (`docs/`).

Prérequis : Node 20+, Python 3 et Google Chrome. Si Chrome est ailleurs, indique son chemin avec `CHROME=/chemin/vers/chrome`.

Le texte, les couleurs et les caractères braille viennent du code des mods. La fenêtre autour (barre de titre, message, champ du prompt) et les polices sont une mise en scène : l'application réelle peut différer légèrement.
