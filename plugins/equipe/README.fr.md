# equipe

[English](README.md)

Un mode de travail en équipe pour Claude Code : Claude planifie et délègue à des agents spécialisés, et un panneau montre en direct ce que fait chacun. Il sert pour du code, mais aussi pour un cours, un article ou une présentation. Tu peux aussi [ajouter tes propres membres](#ajouter-un-membre) à l'équipe.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/equipe-sombre.png">
    <img src="docs/equipe-clair.png" width="760" alt="Dessin de l'équipe au travail, chaque membre à son bureau. Tu donnes une tâche, Ajoute un export CSV, au lead, qui planifie et relit. Le lead délègue à l'éclaireur, au chercheur, à l'artisan, à la plume, au prête-plume, au critique et au codeur, et chacun lui rend son travail. Le codeur délègue les tests au contrôleur.">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/panneau-sombre.png">
    <img src="docs/panneau-clair.png" width="460" alt="Le panneau Équipe : tokens par modèle, frise des agents, leurs cartes avec les étapes de chacun, le log, et un membre ajouté, Traducteur">
  </picture>
</p>

<sub>À part le dessin de l'équipe, les images sont rendues à partir du code du mod, avec des données fictives (voir [outils/visuels](../../outils/visuels)).</sub>

## Installation

Le plugin fait partie de la marketplace [claude-plugins-marketplace](https://github.com/Audr1c/claude-plugins-marketplace). Dans un terminal (PowerShell sous Windows) :

```bash
claude plugin marketplace add Audr1c/claude-plugins-marketplace
claude plugin install equipe@audr1c
```

Puis tape `/reload-plugins` dans Claude Code, ou redémarre l'application. Si `claude` est introuvable, [installe d'abord Claude Code](https://code.claude.com/docs/en/quickstart). Pour les versions suivantes, voir [Mises à jour](#mises-à-jour).

## Utilisation

| Commande | Effet |
|---|---|
| `/equipe <tâche>` | active le mode, ouvre le panneau et lance la tâche |
| `/equipe-off` | revient au fonctionnement normal |
| `/equipe-add <membre>` | ajoute un membre à ton équipe |
| `/equipe-panel` | ouvre le panneau seul, qui suit aussi les sous-agents lancés hors du mode |
| `/equipe-lang fr` · `en` | choisit la langue du panneau |
| `/equipe-color` | ouvre les [paramètres](#paramètres), ou change une couleur |
| `/equipe-style <dossier>` | règle le dossier de [ton style d'écriture](#ton-style-décriture-facultatif) |
| `/equipe-update` | cherche une [nouvelle version](#mises-à-jour) |

Claude Code propose ces commandes dans son menu quand tu tapes `/equipe`. Les formes avec une espace (`/equipe add …`, `/equipe off`, etc.) marchent aussi.

Le mode ne s'active qu'à ta demande (Claude a pour consigne de ne pas le lancer de lui-même), et il reste actif jusqu'à `/equipe-off` ou la fin de la conversation. Tu décides de l'orientation ; la conversation principale, appelée le lead, planifie, délègue et relit.

Le panneau est en anglais par défaut : tape `/equipe-lang fr` une fois, et ce choix est gardé d'une conversation à l'autre. Le lead parle ta langue, quelle que soit celle du panneau. Les consignes données aux agents sont écrites en anglais.

**Les agents consomment ton quota**, chacun pour son propre travail. Opus, le plus cher des trois modèles utilisés, sert au lead, à `ghostwriter` et à `critic`. Le lead a donc pour consigne de n'appeler que les rôles utiles, de garder `ghostwriter` pour les textes à rendre et `critic` pour les livrables importants.

## L'équipe

| Rôle | Nom affiché en français | Modèle | Effort | À quoi il sert |
|---|---|---|---|---|
| lead | Lead | Opus (à choisir) | celui de la conversation | parler avec toi, planifier, déléguer, relire |
| `scout` | Éclaireur | Haiku | non fixé | retrouver un fichier, un appel, un passage |
| `researcher` | Chercheur | Sonnet | non fixé | chercher et vérifier une information, avec ses sources |
| `coder` | Codeur | Sonnet | non fixé | écrire et corriger du code |
| `maker` | Artisan | Sonnet | non fixé | faire des diapositives, des schémas, des fiches, de la mise en page |
| `writer` | Plume | Sonnet | medium | écrire les brouillons et les documents de travail |
| `ghostwriter` | Prête-plume | Opus | high | écrire les textes rendus ou envoyés en ton nom |
| `checker` | Contrôleur | Haiku | non fixé | tester, compiler, regarder le rendu |
| `critic` | Critique | Opus | non fixé | relire avec un œil neuf |

Le lead tourne sur le modèle de la conversation : choisis Opus avant de commencer. Quand l'effort n'est pas fixé, il dépend du modèle de l'agent. Un agent qui tourne sur le même modèle que la conversation suit l'effort de celle-ci.

## Ajouter un membre

S'il manque un métier à l'équipe, décris-le :

```
/equipe-add un traducteur, de l'anglais au français
```

Claude te montre la fiche du membre (ce qu'il fait, son modèle, ses outils) et attend ton oui. Il crée ensuite `~/.claude/agents/equipe-traducteur.md`. Le membre est disponible en quelques secondes, sans redémarrer ; s'il n'apparaît pas, redémarre l'application. Le lead l'appelle quand une tâche correspond à sa description, et le panneau lui donne sa propre couleur (il y en a cinq, ensuite elles se répètent).

Ce fichier est à toi : les mises à jour du plugin n'y touchent pas. Modifie-le pour changer le membre, supprime-le pour le retirer. Tu peux aussi l'écrire à la main, à partir du modèle de [SKILL.md](skills/equipe/SKILL.md#adding-a-member), ou le ranger dans le `.claude/agents/` d'un projet pour le réserver à ce projet. Son nom doit commencer par `equipe-` : c'est ainsi que le lead et le panneau reconnaissent un membre.

## Lire le panneau

Le bouton ⁂, à droite du pied du prompt, ouvre le panneau. Chaque agent a une limite de compaction, et la barre de contexte de sa carte est une part de cette limite.

En haut, une barre répartit les tokens par modèle. La frise montre ensuite qui a travaillé et quand : un trait épais au travail, un trait fin en attente d'autres agents, rien le reste du temps. Chaque agent a enfin sa carte, rangée sous celui qui l'a lancé.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/carte-sombre.png">
    <img src="docs/carte-clair.png" width="560" alt="La carte d'un agent : modèle, effort, durée, un chevron pour la replier, tâche, une bulle avec les deux dernières étapes et celle en cours, appels et tokens, courbe, contexte, fichiers modifiés">
  </picture>
</p>

| Sur la carte | Ce que ça dit |
|---|---|
| Première ligne | état, nom, modèle, effort (de une barre pour low à cinq pour max) et durée |
| Tâche, puis bulle d'activité | ce qu'on lui a confié, puis ses deux dernières étapes avec leur durée, et celle en cours ; quand l'agent réfléchit, l'étape est un court extrait de ce qu'il pense |
| Alerte et liste de tâches | un même appel qui échoue plusieurs fois, et les étapes prévues ; seulement s'il y en a |
| Chiffres | appels d'outils, tokens écrits (↑), nouveaux tokens lus (↓), et tokens lus dans le cache (« cache read »), à part |
| Courbe | la dernière minute : une bosse à la fin de chaque réponse, tokens écrits en haut et lus en bas, et un trait par appel d'outil |
| Contexte | la part de la limite de compaction de l'agent déjà occupée : le contexte max choisi dans les [paramètres](#paramètres) ou, par défaut, celui de son fichier (`autoCompactWindow` : 200k pour `coder`, `maker`, `critic` et `ghostwriter` ; 150k pour `researcher` ; 100k pour `scout`, `checker` et `writer`) |
| Dernière ligne | fichiers modifiés, lignes ajoutées et retirées, bouton pour ouvrir la conversation de l'agent |

Les hauteurs du haut et du bas de la courbe n'ont pas la même échelle, donc elles ne se comparent pas. Partout ailleurs, un total de tokens additionne les nouveaux tokens lus et les tokens écrits, sans le cache.

Un agent terminé se replie au bout de 5 secondes, un échec reste ouvert. Le chevron en haut à droite ouvre ou replie une carte, et un clic sur une ligne repliée la rouvre. En haut du panneau, « Tout replier » replie toutes les cartes d'un coup, y compris celles des agents au travail ; un agent lancé ensuite s'ouvre normalement. Au-delà de 12 cartes ouvertes, les agents les plus anciens se replient aussi. Quand un agent a fini, un balai à côté du chevron le retire du panneau ; ses tokens restent comptés.

Sous les cartes, le log garde les 1000 derniers événements, par pages de 100 (50 au-delà de 12 agents actifs, ou ailleurs qu'au bureau et au terminal). Un événement répété reste sur une seule ligne, avec un compteur (×2). Le log a son propre balai, qui vide l'affichage sans rien effacer ; un bouton permet ensuite de réafficher les événements cachés. `/clear` et `/resume` remettent le panneau à zéro.

## Paramètres

Le bouton « Paramètres » en bas du panneau, ou `/equipe-color`, ouvre cette page :

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/parametres-sombre.png">
    <img src="docs/parametres-clair.png" width="460" alt="La page Paramètres du panneau : contexte max et couleur de chaque rôle, puis le rapport rendu au lead, la consigne donnée par le lead, le nombre d'agents en parallèle, et la langue">
  </picture>
</p>

| Réglage | Ce que tu peux choisir |
|---|---|
| Contexte max, par rôle | 100k, 150k, 200k, 300k ou 400k ; un astérisque marque la valeur par défaut. Il vaut pour les prochains agents lancés, et ne peut que baisser la fenêtre du modèle. Le lead garde celui de la session. Pour un membre que tu as ajouté, la page affiche seulement la valeur : règle-la dans la fiche du membre (`autoCompactWindow`) |
| Couleur, par rôle et par membre | clique sur la case pour ouvrir une grille, puis choisis une couleur ; « Par défaut » revient en arrière |
| Rapport rendu au lead | court, normal (par défaut) ou détaillé |
| Consigne donnée par le lead | réduite à l'essentiel, ou complète (par défaut) |
| Agents en parallèle | sans limite (par défaut), ou au plus 1, 2, 3, 4, 6 ou 8 au travail en même temps. Au-delà, le lancement est refusé, et le lead (ou l'agent qui l'a demandé) a pour consigne d'attendre ou de faire cette partie lui-même |
| Langue de l'interface | anglais ou français, comme `/equipe-lang` |

Tes choix sont gardés sur ton ordinateur, d'une conversation à l'autre. Les couleurs se changent aussi par commande :

| Commande | Effet |
|---|---|
| `/equipe-color codeur bleu` | change la couleur d'un rôle ou d'un membre (un nom courant, `#RGB` ou `#RRGGBB`) |
| `/equipe-color codeur default` | lui rend sa couleur par défaut |
| `/equipe-color reset` | remet toutes les couleurs par défaut |

## Ton style d'écriture (facultatif)

Pour que `writer` et `ghostwriter` écrivent comme toi, range dans un dossier un guide de style et quelques textes d'exemple, puis tape :

```
/equipe-style ~/mon-style
```

Claude vérifie que le dossier existe, te montre la ligne qu'il va écrire dans tes réglages et attend ton accord. Le prochain `writer` ou `ghostwriter` lancé s'en sert, sans redémarrage. `/equipe-style` seul affiche le dossier actuel, et `/equipe-style off` le retire.

Tu peux aussi le régler à la main : ajoute `EQUIPE_STYLE`, avec un chemin absolu, au bloc `env` de `~/.claude/settings.json`, en gardant ce que le fichier contient déjà :

```json
{ "env": { "EQUIPE_STYLE": "/chemin/vers/mon-style" } }
```

Le plugin ajoute ce chemin à la consigne des deux rôles. `ghostwriter` choisit les textes les plus proches de ce qu'il doit écrire : un `README.md` dans le dossier, qui dit ce qu'est chaque texte, l'aide à choisir. Sans lui, ils écrivent sobrement, sans imiter de style.

## Mises à jour

Une fois par jour au plus, le plugin cherche une nouvelle version et te prévient s'il y en a une. En bas du panneau, un bouton permet de vérifier tout de suite, et un autre d'installer la nouvelle version quand il y en a une. Tape ensuite `/reload-plugins`. Rien ne s'installe sans ce clic ou `/equipe-update install`.

`/equipe-update` vérifie tout de suite, et `/equipe-update off` coupe la vérification quotidienne (`on` la remet). Si le bouton échoue, fais la mise à jour dans un terminal, puis tape `/reload-plugins` :

```bash
claude plugin marketplace update audr1c
claude plugin update equipe@audr1c
```

## Limites et vie privée

- Le lead ne doit pas modifier de fichiers lui-même (sauf la fiche d'un nouveau membre et le réglage du dossier de style), et `scout` et `critic`, qui ont accès à Bash, ne doivent rien écrire. Ce sont seulement des consignes : rien ne les en empêche techniquement.
- Les tokens n'arrivent qu'à la fin de chaque réponse du modèle, donc les chiffres avancent par à-coups. Les fichiers modifiés par une commande Bash ne sont pas comptés, seulement ceux passés par Edit et Write.
- Le panneau est fait pour l'application de bureau. Le code prévoit aussi le terminal, avec de petites barres d'appels à la place de la courbe, mais ce n'est pas encore vérifié en conditions réelles. Ailleurs, le panneau est statique et sans frise.
- Le panneau n'envoie aucune de tes données. Il lit seulement le numéro de version publié sur GitHub, une fois par jour au plus et chaque fois que tu demandes une vérification ; `/equipe-update off` coupe la lecture quotidienne.
- Quand un agent lance une commande Bash, le panneau n'en affiche pas le texte, seulement la description ou, à défaut, le nom du programme. Les noms de fichiers et les recherches des agents, eux, sont visibles. L'extrait de ce que pense un agent et le rapport d'une carte terminée peuvent aussi citer un fichier ou une commande : pense-y avant de partager une capture. Le plugin n'écrit pas l'extrait de pensée sur le disque et ne le garde pas dans le log.
- Le réglage du contexte max repose sur un comportement de Claude Code qui n'est pas documenté et pourrait changer.

## Structure

```
.claude-plugin/plugin.json   manifeste du plugin
skills/equipe/SKILL.md       le mode /equipe : les consignes du lead, le modèle de fiche d'un membre
agents/                      les huit agents, un fichier chacun
hooks/                       le mod : panneau, suivi des agents, textes dans les deux langues, tests
docs/                        les images des deux README
```

## Licence

MIT, voir [LICENSE](../../LICENSE).
