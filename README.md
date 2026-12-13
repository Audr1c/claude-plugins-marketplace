# Marketplace Claude Code d'Audr1c

Une **marketplace** Claude Code est un catalogue de plugins. Une fois ajoutée, elle permet d'installer et de mettre à jour ces plugins avec `/plugin`.

| Plugin | Ce qu'il fait |
|---|---|
| [`tracker-bars`](plugins/tracker-bars) | Barres d'usage au-dessus du prompt : fenêtre de 5 h, semaine, contexte, avec un repère de rythme. Compagnon de [claude-usage-tracker (QuotaClaude)](https://github.com/Audr1c/QuotaClaude). |
| [`reglages`](plugins/reglages) | Réglages implication, explication et challenge : 3 skills et un mod qui affiche les niveaux sous le prompt. |

## Installation

Dans Claude Code (terminal ou onglet Code de l'application de bureau) :

```
/plugin marketplace add Audr1c/claude-plugins-marketplace
/plugin install tracker-bars@audr1c
/plugin install reglages@audr1c
```

Pour mettre à jour le catalogue et les plugins :

```
/plugin marketplace update audr1c
```

Les mods (bandes, panneaux, pied du prompt) ne s'affichent que dans l'**application de bureau**. Les skills de `reglages` marchent partout.

## Structure

```
.claude-plugin/marketplace.json   le catalogue
plugins/tracker-bars/             un plugin par dossier, avec son README
plugins/reglages/
```

## Ajouter un plugin

1. Crée `plugins/mon-plugin/` avec un `.claude-plugin/plugin.json`.
2. Ajoute son entrée dans `.claude-plugin/marketplace.json` :

   ```json
   {
     "name": "mon-plugin",
     "description": "…",
     "version": "0.1.0",
     "source": "./plugins/mon-plugin"
   }
   ```

3. Vérifie avec `claude plugin validate .`, puis commit et push.

Pour publier une nouvelle version d'un plugin, monte `version` dans son `plugin.json` et dans le catalogue.

## Licence

MIT, voir [LICENSE](LICENSE).
