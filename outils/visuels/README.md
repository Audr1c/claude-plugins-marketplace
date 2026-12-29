# Visuels des README

Les images de `plugins/*/docs/` et `docs/banniere.png` ne sont pas des captures d'écran. Elles sont **rendues à partir du vrai code des mods** :

1. `make_data.py` fabrique un relevé fictif du tracker et un usage de session fictif. Aucune donnée réelle n'est utilisée.
2. `generer.sh` compile chaque `hooks/register.tsx` avec esbuild (pour equipe, aussi ses modules `Client`). Le module `claude-code` y est remplacé par `shim.js`.
3. `harness.mjs` simule le moteur des mods (état, horloge, fichiers, usage de session), appelle leurs vrais handlers `ui.render` (bande, pied du prompt, panneaux) et transforme les `Box`, `Text`, `Button`, `Svg` et `Client` obtenus en HTML.
4. `build.mjs` place ce HTML dans une fenêtre d'application stylisée, en thème clair et sombre, puis fait la capture avec Chrome (puppeteer-core), en résolution ×2.

Pour equipe, le panneau ne s'écrit pas à la main : `scenario-equipe.mjs` décrit une session fictive (agents lancés, dont un membre ajouté, réponses du modèle, appels d'outils) dans les deux langues, et `harness.mjs` la rejoue dans les vrais handlers du mod (`agent.spawn`, `turn.start`, `turn.step`, `tool.call`, `turn.complete`) avec une horloge simulée. L'image montre ce que le code affiche à partir de ces événements.

Pour tout refaire, par exemple après une modification d'un mod :

```bash
./outils/visuels/generer.sh
```

Pour ne refaire que certaines images, donne un ou plusieurs morceaux de leur chemin : `./outils/visuels/generer.sh usage-bars`, ou `./outils/visuels/generer.sh equipe banniere`. Celles de usage-bars et d'equipe existent en anglais (`docs/en/`) et en français (`docs/`). La bannière est en français. Pour equipe, une paire montre les Paramètres, ouverts par leur vrai bouton, avec la grille de couleurs du Codeur dépliée et son contexte max réglé à 300 k. Les images `team-*.png` et `equipe-*.png` (le visuel « atelier ») sont un dessin, pas un rendu du code, et `generer.sh` ne les refait pas. La ligne des mises à jour (equipe et usage-bars) est « à jour » : le manifeste du dépôt tient lieu de GitHub, rien n'est demandé au réseau et `claude plugin` n'est jamais lancé.

Si le mod equipe est développé dans un autre dossier, `synchroniser.sh` le recopie dans `plugins/equipe/` sans Chrome : `agents/`, `skills/`, `hooks/` et `types/` (remplacés en entier), `tsconfig.json` et `.claude-plugin/plugin.json`. `README.md` et `docs/` ne sont pas touchés.

```bash
./outils/visuels/synchroniser.sh /chemin/vers/le/mod/equipe
```

Pour synchroniser puis refaire les images :

```bash
EQUIPE_SRC=/chemin/vers/le/mod/equipe ./outils/visuels/generer.sh equipe banniere
```

Prérequis : Node 20+, Python 3 et Google Chrome. Si Chrome est ailleurs, indique son chemin avec `CHROME=/chemin/vers/chrome`.

Le texte, les couleurs et les caractères braille viennent du code des mods. La fenêtre autour (barre de titre, messages, champ du prompt), la traduction des boîtes en HTML et les polices sont une mise en scène : l'application réelle peut différer légèrement.
