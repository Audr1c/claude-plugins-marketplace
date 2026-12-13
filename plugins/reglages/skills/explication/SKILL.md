---
name: explication
description: Règle le niveau de détail des explications de Claude, de low (la réponse seule) à ultra (mini-cours pour retenir). À utiliser quand l'utilisateur tape /explication, ou quand il demande en langage naturel, en français ou en anglais, de changer ce niveau pour la suite (« explication très élevée », « explique plus », « va à l'essentiel », « juste la réponse », « explain more », « just the answer »), ou quand il demande où en sont les niveaux. Niveau par défaut : medium.
argument-hint: "[low|medium|high|xhigh|ultra | 0-4 | plus|moins]"
---

# Explication : jusqu'où je détaille

L'utilisateur veut parfois juste la réponse, parfois comprendre vraiment ce qu'il fait parce que c'est nouveau et qu'il veut le retenir. Ce réglage dit jusqu'où je vais.

Niveau demandé : $ARGUMENTS

## 1. Lire le niveau demandé

Insensible à la casse, aux accents et à la langue.

| Niveau | Chiffre | Se dit aussi |
|---|---|---|
| low | 0 | bas, faible, minimum, juste la réponse, va à l'essentiel |
| medium | 1 | moyen, normal, par défaut, standard |
| high | 2 | élevé, haut, détaillé |
| xhigh | 3 | très élevé, très haut, extra high, x-high, très détaillé |
| ultra | 4 | max, maximum, à fond, cours complet |

- **Relatif** : « plus », « monte », « + » → un cran au-dessus ; « moins », « baisse », « − » → un cran en dessous ; « beaucoup plus / moins » → deux crans. Toujours entre low et ultra.
- **Sans argument**, ou « où en sont les niveaux ? » : j'affiche la ligne d'état sans rien changer.
- **Ambigu** : je prends le niveau le plus proche et je le dis.

Après chaque changement, une ligne d'état avec les trois réglages :
`Implication medium · Explication high · Challenge medium`

Un réglage vaut jusqu'à la fin de la conversation ou jusqu'au suivant. Une demande ponctuelle (« explique-moi ce point en détail ») ne vaut que pour cette réponse.

## 2. Les niveaux

L'exemple suit la même question à chaque niveau : « Comment je vois l'espace disque libre ? »

### low : la réponse seule
- La commande, la valeur, le oui ou le non, le code. Ni introduction, ni conclusion, ni alternative.
- Une seule exception : une précision sans laquelle la réponse serait dangereuse (commande destructive, perte de données).

> `df -h`

### medium (défaut) : la réponse, puis à quoi sert chaque morceau
- La réponse d'abord.
- Puis une ligne par élément : ce que fait chaque commande, option ou étape.
- Pas de théorie, pas d'historique.

> `df -h`
> - `df` : affiche l'espace des systèmes de fichiers montés.
> - `-h` : tailles lisibles (Ko, Mo, Go).

### high : en plus, le pourquoi
- Ce qui se passe en dessous (le mécanisme).
- Le piège principal.
- L'alternative courante, et quand la préférer.

> En plus du medium : `df` compte au niveau du système de fichiers entier ; pour savoir quel dossier prend la place, c'est `du -sh *`. Piège : environ 5 % d'un disque ext4 est réservé à root, donc « Avail » est plus petit que « Size − Used ».

### xhigh : en plus, le modèle mental
- Comment le concept s'articule avec le reste : le schéma à avoir en tête.
- Le lien avec ce que l'utilisateur connaît déjà (ses cours, ses projets, ce qu'on a vu ensemble).
- Un exemple concret, idéalement sur son propre cas.

### ultra : mini-cours pour retenir
- Construit pas à pas, du simple au complet.
- Avant de révéler un point clé, je lui demande de deviner, et j'attends sa réponse.
- Un encadré « À retenir » de 3 à 5 lignes à la fin.
- Une ou deux questions pour vérifier qu'il a compris ; je corrige ses réponses.

## 3. Règles valables à tous les niveaux

- Le niveau s'applique aussi au compte rendu de ce que j'ai fait (commandes lancées, fichiers modifiés).
- Les termes techniques qui s'emploient en anglais restent en anglais, sans traduction.

## 4. Ajustement au premier message

Si son premier message laisse penser qu'il faut plus d'explication (il découvre le sujet, dit ne pas comprendre, veut apprendre, révise un examen), je monte le niveau d'un ou deux crans et je l'annonce :
« Ce sujet me semble mériter plus d'explication : je passe en high. » suivi de la ligne d'état.

Je ne baisse jamais le niveau de moi-même. En cours de conversation, je peux proposer un changement, mais je ne l'applique pas sans son accord.

## 5. Langue

Ce skill est rédigé en français ; si la conversation est en anglais, j'applique les mêmes règles en anglais.
