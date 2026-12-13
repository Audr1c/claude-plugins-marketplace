# tracker-bars

Mod pour l'application de bureau Claude (onglet Code) : des **barres d'usage au-dessus du prompt** pour la fenêtre de 5 h, la semaine et le contexte de la conversation, aux couleurs de [claude-usage-tracker](https://github.com/Audr1c/QuotaClaude).

> **Compagnon de [claude-usage-tracker (QuotaClaude)](https://github.com/Audr1c/QuotaClaude)** : le tracker relève ton quota et l'affiche en jauges dans le navigateur ; ce mod en montre l'essentiel directement dans Claude Code. Chacun marche sans l'autre.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/bande-sombre.png">
  <img src="docs/bande-clair.png" alt="La bande de tracker-bars au-dessus du prompt : fenêtre de 5 h au-dessus du rythme, semaine avec de la marge, contexte">
</picture>

<sub>Images rendues à partir du code du mod, avec des données fictives (voir [outils/visuels](../../outils/visuels)).</sub>

- **Bleu** : fenêtre de 5 h (%⁵).
- **Clay** : semaine (%⁷).
- **Violet** : contexte de la conversation.
- **Rouge** : presque plein.

> **Non officiel.** Les pourcentages de quota viennent de ce que Claude Code reçoit d'Anthropic. Leur forme peut changer sans prévenir.

## Ce qu'il fait

- **Bande au-dessus du prompt** : une barre en braille par fenêtre. La partie pleine est la part **utilisée**. Un repère clair marque le **rythme**, c'est-à-dire la part de la fenêtre déjà écoulée : si la barre le dépasse, tu consommes plus vite que le temps ne passe. Un clic sur le bouton de la bande passe d'une version à l'autre.
- **Trois versions** :
  - `mini` : des barres courtes et le pourcentage ;
  - `rythme` (par défaut) : des barres plus longues, la marge ou le dépassement par rapport au rythme, et le reset ;
  - `detail` : en plus, une estimation de « plein dans ~… » quand tu vas trop vite.

  ![Les trois versions de la bande : Mini, Rythme et Détail](docs/versions.png)

- **Alertes** : un toast quand la fenêtre de 5 h ou la semaine passe 75 % puis 90 %.
- **Panneau d'usage** : barres détaillées, heure de reset en heure locale, coût par famille de modèles (Opus, Sonnet, Fable, Haiku). Avec le tracker, il affiche aussi les fenêtres de 5 h qui restent avant le reset de la semaine, la valeur d'un %⁷ en dollars aux prix de l'API et l'âge du dernier relevé.
- **Mémoire** : la version choisie reste d'une session à l'autre.

<p align="center"><img src="docs/panneau.png" width="560" alt="Le panneau Usage Claude : quota, budget restant, répartition, coût des tokens, coût au prix de l'API"></p>

## Installation

Prérequis : l'**application de bureau Claude**, onglet **Code**. Les mods ne s'affichent pas dans le `claude` du terminal.

Le plugin fait partie de la marketplace [claude-plugins-marketplace](https://github.com/Audr1c/claude-plugins-marketplace). Deux commandes à taper dans le prompt suffisent à l'installer :

```
/plugin marketplace add Audr1c/claude-plugins-marketplace
/plugin install tracker-bars@audr1c
```

Depuis une copie locale, remplace `Audr1c/claude-plugins-marketplace` par le chemin du dossier cloné :

```bash
git clone https://github.com/Audr1c/claude-plugins-marketplace.git
```

Mise à jour : `/plugin marketplace update audr1c`.

## Avec claude-usage-tracker (optionnel)

Sans le tracker, les barres marchent : elles utilisent les chiffres que Claude Code reçoit à chaque échange.

Le tracker ajoute l'historique, le ratio 5 h → semaine, le coût aux prix de l'API et l'avertissement avant l'expiration du jeton. Le mod lit le dernier relevé ici :

```
<dossier du mod>/../claude-usage-tracker/app/data/latest.json
```

Pour en profiter, range les deux dossiers **côte à côte** :

```
mon-dossier/
├── tracker-bars/            ← ce mod (plugins/tracker-bars)
└── claude-usage-tracker/    ← https://github.com/Audr1c/QuotaClaude
```

> Un plugin installé depuis une marketplace est copié dans le cache de Claude Code : ce chemin relatif n'y mène nulle part. Le panneau dit alors « aucun relevé trouvé » et le reste fonctionne.

## Commandes

| Commande | Effet |
|---|---|
| `/bars` | passe à la version suivante (mini → rythme → detail) |
| `/bars mini` · `rythme` · `detail` | choisit une version |
| `/bars off` | masque les barres (`/bars` les ramène) |
| `/bars panneau` | ouvre le panneau d'usage |

## Structure

```
.claude-plugin/plugin.json   manifeste du plugin
hooks/hooks.json             déclare le module du mod
hooks/register.tsx           le mod (bande, panneau, commande /bars, alertes)
hooks/register.test.tsx      tests
types/index.d.ts             types propres au mod
RESSOURCES.md                table des caractères braille utilisés
```

`.claude-plugin/types/` est régénéré par l'application (types de l'API des mods). Il est ignoré par Git.

## Licence

MIT, voir [LICENSE](../../LICENSE).
