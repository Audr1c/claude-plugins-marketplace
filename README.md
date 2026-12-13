# Marketplace Claude Code d'Audr1c

Une **marketplace** Claude Code est un catalogue de plugins. Une fois ajoutée, elle permet d'installer et de mettre à jour ces plugins avec `/plugin`.

| Plugin | Ce qu'il fait | Dépôt |
|---|---|---|
| `tracker-bars` | Barres d'usage au-dessus du prompt : fenêtre de 5 h, semaine, contexte, avec un repère de rythme | [claude-tracker-bars](https://github.com/Audr1c/claude-tracker-bars) |
| `reglages` | Réglages implication, explication et challenge : 3 skills et un mod qui affiche les niveaux | [claude-reglages](https://github.com/Audr1c/claude-reglages) |

## Utilisation

Dans Claude Code (terminal ou onglet Code de l'application de bureau) :

```
/plugin marketplace add Audr1c/claude-plugins-marketplace
/plugin install tracker-bars@audr1c
/plugin install reglages@audr1c
```

Mettre à jour le catalogue et les plugins :

```
/plugin marketplace update audr1c
```

Les mods (bandes, panneaux, pied du prompt) ne s'affichent que dans l'**application de bureau**. Les skills de `reglages` marchent partout.

## Ajouter un plugin au catalogue

1. Publie le plugin dans son propre dépôt GitHub, avec un `.claude-plugin/plugin.json`.
2. Ajoute une entrée dans `.claude-plugin/marketplace.json` :

   ```json
   {
     "name": "mon-plugin",
     "description": "…",
     "version": "0.1.0",
     "source": { "source": "github", "repo": "Audr1c/mon-plugin" }
   }
   ```

3. Vérifie le fichier avec `claude plugin validate .`, puis commit et push.

## Licence

MIT.
