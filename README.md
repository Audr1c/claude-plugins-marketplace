# Marketplace Claude Code d'Audr1c

![Plugins Claude Code : usage-bars, reglages et equipe, avec leurs commandes d'installation](docs/banniere.png)

Une **marketplace** Claude Code est un catalogue de plugins. Une fois ajoutée, elle permet d'installer et de mettre à jour ces plugins avec `/plugin`.

| Plugin | Ce qu'il fait |
|---|---|
| [Plugin Claude Usage](plugins/usage-bars) (`usage-bars`)<br><img src="plugins/usage-bars/docs/versions.png" width="360" alt=""> | Barres d'usage au-dessus du prompt : fenêtre de 5 h, semaine, contexte, avec un repère de rythme. En anglais par défaut, en français avec `/bars lang fr`. Compagnon de [Claude Usage](https://github.com/Audr1c/claude-usage). Anciennement `tracker-bars`. |
| [`reglages`](plugins/reglages)<br><img src="plugins/reglages/docs/pied-sombre.png" width="360" alt=""> | Réglages implication, explication et challenge : 3 skills et un mod qui affiche les niveaux sous le prompt. |
| [`equipe`](plugins/equipe)<br><img src="plugins/equipe/docs/carte-sombre.png" width="360" alt=""> | Mode équipe : Opus planifie, des agents spécialisés exécutent, avec un panneau qui montre les agents en direct. S'active avec `/equipe`, et `/equipe-add` y ajoute tes propres membres. Panneau en anglais par défaut, en français avec `/equipe-lang fr`, et mise à jour en un clic. Les agents consomment du quota. |

## Installation

Dans un terminal (PowerShell sous Windows) :

```bash
claude plugin marketplace add Audr1c/claude-plugins-marketplace
claude plugin install usage-bars@audr1c
claude plugin install reglages@audr1c
claude plugin install equipe@audr1c
```

Puis tape `/reload-plugins` dans Claude Code, ou redémarre l'application. Si `claude` est introuvable, [installe d'abord Claude Code](https://code.claude.com/docs/en/quickstart). Dans l'application de bureau, `/plugin …` ouvre seulement la page des plugins : passe par le terminal.

Pour mettre à jour le catalogue, puis chaque plugin, dans un terminal (ensuite `/reload-plugins` dans Claude Code) :

```bash
claude plugin marketplace update audr1c
claude plugin update usage-bars@audr1c
claude plugin update reglages@audr1c
claude plugin update equipe@audr1c
```

Les mods de `usage-bars` et de `reglages` (bande, panneaux, pied du prompt) ne s'affichent que dans l'**application de bureau**. Le panneau d'`equipe` est aussi prévu pour le terminal, mais n'y a pas encore été testé en conditions réelles. Les skills de `reglages` et d'`equipe` marchent partout.

## Structure

```
.claude-plugin/marketplace.json   le catalogue
plugins/usage-bars/             un plugin par dossier, avec son README et ses images (docs/)
plugins/reglages/
plugins/equipe/
docs/banniere.png                 la bannière ci-dessus
outils/visuels/                   le script qui produit toutes les images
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
