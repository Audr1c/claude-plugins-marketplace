# reglages

Trois **réglages de collaboration** avec Claude, chacun de `low` à `ultra` :

| Réglage | Question | low | ultra |
|---|---|---|---|
| **Implication** | Qui imagine, qui décide ? | Claude décide, tu relis | tu es l'auteur, Claude exécute |
| **Explication** | Jusqu'où détailler ? | la réponse seule | mini-cours pour retenir |
| **Challenge** | À quel point te contredire ? | corrige les erreurs (10 %) | avocat du diable (80 %) |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pied-sombre.png">
  <img src="docs/pied-clair.png" alt="Les niveaux de reglages en braille à droite du pied du prompt (entourés), et le panneau Réglages">
</picture>

<sub>Images rendues à partir du code du mod, avec des données fictives (voir [outils/visuels](../../outils/visuels)).</sub>

Les cinq niveaux sont `low`, `medium`, `high`, `xhigh` et `ultra` (alias `0` à `4`). Par défaut, les trois réglages sont en `medium`.

Le plugin contient deux choses :

- **3 skills**, `/implication`, `/explication` et `/challenge`, qui changent le niveau et disent à Claude comment se comporter. Ils marchent partout où Claude Code lit des skills : terminal, application de bureau, extensions d'IDE.
- **Un mod** pour l'application de bureau (onglet Code). Il affiche les trois niveaux à droite du pied du prompt, sous forme d'un caractère braille coloré par réglage. Le bouton ⚙ ouvre un panneau pour les changer à la souris.

## Utilisation

```
/explication high          un niveau précis
/challenge 4               même chose avec l'alias numérique
/implication plus          un cran de plus (ou « moins »)
/challenge                 sans argument : affiche l'état sans rien changer
/reglages                  ouvre le panneau (mod)
/reglages reset            remet les trois réglages en medium (mod)
```

Le langage naturel marche aussi, en français ou en anglais : « explique plus », « challenge-moi à fond », « laisse-moi décider », « just the answer », « push back more »… Claude charge alors le skill concerné.

Après chaque changement, Claude affiche la ligne d'état :

```
Implication medium · Explication high · Challenge medium
```

Un réglage vaut jusqu'à la fin de la conversation. Une demande ponctuelle (« explique-moi ce point en détail ») ne change pas le niveau.

## Installation

Le plugin fait partie de la marketplace [claude-plugins-marketplace](https://github.com/Audr1c/claude-plugins-marketplace). Deux commandes à lancer dans un terminal (PowerShell sous Windows) suffisent à l'installer :

```bash
claude plugin marketplace add Audr1c/claude-plugins-marketplace
claude plugin install reglages@audr1c
```

Puis tape `/reload-plugins` dans Claude Code, ou redémarre l'application. Si `claude` est introuvable, [installe d'abord Claude Code](https://code.claude.com/docs/en/quickstart). Dans l'application de bureau, `/plugin …` ouvre seulement la page des plugins : passe par le terminal.

Depuis une copie locale, remplace `Audr1c/claude-plugins-marketplace` par le chemin du dossier cloné :

```bash
git clone https://github.com/Audr1c/claude-plugins-marketplace.git
```

Mise à jour, dans un terminal : `claude plugin marketplace update audr1c; claude plugin update reglages@audr1c`, puis `/reload-plugins` dans Claude Code.

Une fois installés depuis le plugin, les skills s'appellent `/reglages:implication`, etc. Le raccourci `/implication` marche tant qu'aucun autre skill ne porte ce nom.

### Optionnel : rappel permanent dans CLAUDE.md

Les skills ne sont lus que quand un niveau change. Pour que Claude applique les niveaux `medium` dès le premier message, sans charger de skill, colle le bloc de [CLAUDE.md.exemple](CLAUDE.md.exemple) dans ton `~/.claude/CLAUDE.md`.

## Comment le mod suit les niveaux

- Le mod observe les appels aux skills `implication`, `explication` et `challenge`. Il n'affiche que ce qui a vraiment été appliqué : un skill refusé ou en erreur ne change rien à l'affichage.
- Un changement fait à la souris dans le panneau n'est pas envoyé tout de suite. Il part en une seule note courte, avec l'état final, au prochain message que tu envoies.
- Les niveaux ne survivent pas à la conversation : une nouvelle session repart en `medium`.

## Structure

```
.claude-plugin/plugin.json   manifeste du plugin
skills/implication/SKILL.md  skill /implication
skills/explication/SKILL.md  skill /explication
skills/challenge/SKILL.md    skill /challenge
hooks/hooks.json             déclare le module du mod
hooks/register.tsx           le mod (pied du prompt, panneau, /reglages)
hooks/register.test.tsx      tests
types/index.d.ts             types propres au mod
CLAUDE.md.exemple            bloc optionnel pour ~/.claude/CLAUDE.md
```

`.claude-plugin/types/` est régénéré par l'application (types de l'API des mods). Il est ignoré par Git.

## Langue

Les skills et le mod sont écrits en français. Claude répond dans la langue de ton message, et les skills reconnaissent aussi les demandes en anglais.

## Licence

MIT, voir [LICENSE](../../LICENSE).
