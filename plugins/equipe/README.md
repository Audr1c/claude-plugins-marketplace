# equipe

Un mode de travail en équipe pour Claude Code, et un panneau qui montre les agents en direct. Il sert à tout type de travail : code, cours, article, présentation, fiche, projet.

La conversation (Opus) est le lead : elle recueille la demande, planifie, délègue et relit. L'utilisateur imagine et décide.

| Agent | Modèle | Rôle |
| --- | --- | --- |
| éclaireur | Haiku | retrouve où sont les choses |
| chercheur | Sonnet | cherche et vérifie, avec les sources |
| codeur | Sonnet | écrit et corrige le code |
| artisan | Sonnet | fabrique diapositives, schémas, fiches, mise en page |
| plume | Sonnet | écrit ou retouche du texte |
| contrôleur | Haiku | teste, compile, regarde le rendu |
| critique | Opus | relit avec un œil neuf, pour les livrables importants |

Les agents se nomment `equipe:<nom>`, sans accent.

Les agents consomment ton quota d'usage, chacun pour son propre compte. `critique` tourne sur Opus : il est réservé aux livrables importants.

Les skills et les agents marchent aussi dans le terminal.

## Utilisation

Le mode ne s'active qu'à la demande : Claude ne doit pas l'activer de lui-même.

- `/equipe <tâche>` (ou « mode équipe ») : active le mode et ouvre le panneau.
- `/equipe off` : revient au fonctionnement normal.
- `/equipe-panneau` : ouvre le panneau seul. Il montre tous les sous-agents de la session, même hors du mode équipe.

Tout le plugin s'active ou se désactive dans `/plugin`.

## Ce que montre le panneau

Chaque agent au travail a sa carte, rangée sous celui qui l'a lancé : nom, modèle, état, tâche, durée, action en cours, nombre d'appels d'outils et tokens. Les cinq derniers événements sont en dessous. Il n'y a aucun pourcentage d'avancement, parce que Claude Code n'en fournit pas.

**Repli.** 5 secondes après sa fin, un agent terminé ou arrêté se replie sur une ligne (tâche, tokens, durée) ; un échec reste déplié. Un clic sur la ligne la déplie, « Replier » fait l'inverse, et ce choix vaut jusqu'à ce que l'agent reparte. Un sous-agent replié cache ses descendants si aucun ne travaille ni n'a échoué, et indique leur nombre (`+2`).

**Répartition.** En haut, une barre et sa légende montrent les tokens par modèle (Opus, Sonnet, Haiku, autres).

**Tokens.** Ce sont les tokens lus pour la première fois plus les tokens écrits ; les relectures du cache sont exclues. Ils sont comptés depuis le chargement du plugin. Ceux du lead s'ajoutent à la fin de chaque tour. Pendant le travail, le chiffre d'un sous-agent est une estimation de l'application ; il se cale sur la mesure exacte à la fin de son tour.

| Mouvement | Ce qu'il veut dire |
| --- | --- |
| Le point d'une carte respire | l'agent travaille |
| Le point se fige, avec un avertissement | aucun signe depuis 90 secondes |
| Un point va du parent à l'agent | une tâche vient d'être déléguée |
| Un point revient vers le parent | l'agent a rendu son rapport |
| Les barres | les appels d'outils de la dernière minute, par tranches de 2 secondes |

Les animations s'arrêtent si la réduction des mouvements est activée, ou quand la fenêtre n'a pas le focus.

## Limites

- Le lead a pour consigne de ne pas modifier de fichiers, et les agents en lecture seule qui ont Bash de ne rien écrire, mais rien ne l'empêche techniquement.
- Le panneau est animé dans l'application de bureau et le terminal. Ailleurs, il est statique.
- Le modèle du lead est celui de la conversation : choisis Opus dans l'application.

## Installation

Le plugin fait partie de la marketplace [claude-plugins-marketplace](https://github.com/Audr1c/claude-plugins-marketplace). Deux commandes à lancer dans un terminal (PowerShell sous Windows) suffisent à l'installer :

```bash
claude plugin marketplace add Audr1c/claude-plugins-marketplace
claude plugin install equipe@audr1c
```

Puis tape `/reload-plugins` dans Claude Code, ou redémarre l'application. Si `claude` est introuvable, [installe d'abord Claude Code](https://code.claude.com/docs/en/quickstart). Dans l'application de bureau, `/plugin …` ouvre seulement la page des plugins : passe par le terminal.

Les trois réglages (implication, explication, challenge) dont parle le mode viennent du plugin [`reglages`](../reglages). Sans lui, le lead applique le niveau `medium`.

## Mise à jour

Dans un terminal :

```bash
claude plugin marketplace update audr1c
claude plugin update equipe@audr1c
```

Puis `/reload-plugins` dans Claude Code.

## Structure

```
.claude-plugin/plugin.json   manifeste du plugin
skills/equipe/SKILL.md       skill /equipe : les consignes du lead
agents/                      les sept agents, un fichier par agent
hooks/hooks.json             déclare le module du mod
hooks/register.tsx           le mod (panneau, /equipe-panneau)
hooks/card.tsx               carte d'un agent
hooks/link.tsx               liaisons animées entre les cartes
hooks/team.ts                état de l'équipe
hooks/format.ts              mise en forme des durées et des tokens
hooks/register.test.tsx      tests
types/index.d.ts             types propres au mod
tsconfig.json                configuration TypeScript
```

`.claude-plugin/types/` est régénéré par l'application (types de l'API des mods).

## Langue

Le skill, les agents et le panneau sont écrits en français.

## Licence

MIT, voir [LICENSE](../../LICENSE).
