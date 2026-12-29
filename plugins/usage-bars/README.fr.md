# Plugin Claude Usage

Anciennement tracker-bars. Si tu l'avais installé : `claude plugin uninstall tracker-bars@audr1c`, puis installe le nouveau et refais tes réglages de version et de langue avec `/bars`.

[English](README.md)

Mod pour l'application de bureau Claude (onglet Code) : des **barres d'usage au-dessus du prompt** pour la fenêtre de 5 h, la semaine et le contexte de la conversation, aux couleurs de [Claude Usage](https://github.com/Audr1c/claude-usage).

> **Compagnon de [Claude Usage](https://github.com/Audr1c/claude-usage)** : le tracker relève ton quota et l'affiche en jauges dans le navigateur ; ce mod en montre l'essentiel directement dans Claude Code. Chacun marche sans l'autre.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/bande-sombre.png">
  <img src="docs/bande-clair.png" alt="La bande du Plugin Claude Usage au-dessus du prompt : fenêtre de 5 h au-dessus du rythme, semaine avec de la marge, contexte">
</picture>

<sub>Images rendues à partir du code du mod, avec des données fictives (voir [outils/visuels](../../outils/visuels)).</sub>

- **Bleu** : fenêtre de 5 h (%⁵).
- **Clay** : semaine (%⁷).
- **Violet** : contexte de la conversation.
- **Rouge** : presque plein.

> **Non officiel.** Les pourcentages de quota viennent de ce que Claude Code reçoit d'Anthropic. Leur forme peut changer sans prévenir.

## Ce qu'il fait

- **Bande au-dessus du prompt** : une barre en braille par fenêtre. La partie pleine est la part **utilisée**. Un repère clair marque le **rythme**, c'est-à-dire la part de la fenêtre déjà écoulée : si la barre le dépasse, tu consommes plus vite que le temps ne passe. Un clic sur le bouton de la bande passe d'une version à l'autre. La ligne de contexte montre aussi les tokens utilisés sur le seuil d'auto-compactage et le maximum du modèle (`230k/400k (max 1M)`), un trait marque ce seuil, et après un `/compact` elle affiche la taille avant et après.
- **Trois versions** :
  - `mini` : des barres courtes, le repère de rythme et le pourcentage ;
  - `rythme` (par défaut) : des barres plus longues, l'heure du reset et le temps restant (`17h30 (1h25)`), puis la marge par rapport au rythme (`+21%⁵ marge`, négative et en rouge en cas de dépassement), le tout aligné en colonnes ;
  - `detail` : en plus, une estimation de « plein dans ~… » quand tu vas trop vite.

  ![Les trois versions de la bande : Mini, Rythme et Détail](docs/versions.png)

- **Alertes** : un toast quand la fenêtre de 5 h ou la semaine passe 75 % puis 90 %.
- **Panneau d'usage** : l'anneau du tracker, avec des points jusqu'à l'endroit où le rythme actuel mène au reset (au-delà d'un trait rouge quand la fenêtre se remplit avant), puis les mêmes colonnes que la bande. Avec le tracker, il ajoute de petits graphiques : fenêtres de 5 h restantes cette semaine, répartition par produit, fenêtre de 5 h heure par heure, coût API des 7 derniers jours par famille de modèles, et coût d'une fenêtre de 5 h pleine. Un bouton ouvre le tracker dans le navigateur, où se trouvent tous les détails.
- **Deux langues** : anglais par défaut, français avec `/bars lang fr` ou le bouton du panneau. Les dates, les nombres et les montants suivent la langue.
- **Mises à jour** : une fois par jour au plus, le mod lit son numéro de version publié sur GitHub. Quand une version plus récente existe, pour le mod ou pour le tracker qui tourne, un message le dit une fois. Le bas du panneau montre la version installée, la date de la dernière vérification et un bouton **Vérifier les mises à jour**, qui marche même quand la recherche quotidienne est coupée. Pour le mod, un bouton **Mettre à jour vers X** installe la nouvelle version (`claude plugin marketplace update audr1c`, puis `claude plugin update usage-bars@audr1c` dans la portée où tu l'as installé) ; tape ensuite `/reload-plugins`. En cas d'échec, le panneau dit pourquoi et donne la commande à copier. Le bouton n'apparaît que si la copie qui tourne vient de la marketplace, pas d'un dossier local. Pour le tracker, le panneau donne sa commande. Rien ne s'installe tout seul : seul ton clic (ou `/bars maj installer`) le fait, et il ne confirme jamais une commande à ta place. Aucune donnée d'usage n'est envoyée. `/bars maj off` coupe la recherche quotidienne.
- **Mémoire** : la version et la langue choisies restent d'une session à l'autre.

<p align="center"><img src="docs/panneau.png" width="560" alt="Le panneau Usage Claude : anneau et sa projection, quotas en colonnes, fenêtres restantes, répartition, usage par heure, coût API par jour, coût d'une fenêtre pleine"></p>

## Installation

Prérequis : l'**application de bureau Claude**, onglet **Code**. Les mods ne s'affichent pas dans le `claude` du terminal.

Le plugin fait partie de la marketplace [claude-plugins-marketplace](https://github.com/Audr1c/claude-plugins-marketplace). Deux commandes à lancer dans un terminal (PowerShell sous Windows) suffisent à l'installer :

```bash
claude plugin marketplace add Audr1c/claude-plugins-marketplace
claude plugin install usage-bars@audr1c
```

Puis tape `/reload-plugins` dans Claude Code, ou redémarre l'application. Si `claude` est introuvable, [installe d'abord Claude Code](https://code.claude.com/docs/en/quickstart). Dans l'application de bureau, `/plugin …` ouvre seulement la page des plugins : passe par le terminal.

Depuis une copie locale, remplace `Audr1c/claude-plugins-marketplace` par le chemin du dossier cloné :

```bash
git clone https://github.com/Audr1c/claude-plugins-marketplace.git
```

Mise à jour, dans un terminal, puis `/reload-plugins` dans Claude Code :

```bash
claude plugin marketplace update audr1c; claude plugin update usage-bars@audr1c
```

(`/plugin marketplace update audr1c` seul ne rafraîchit que le catalogue.) Pour mettre à jour le tracker lui-même : `python app/run.py update` dans son dossier.

Pour passer en français (à faire une seule fois) :

```
/bars lang fr
```

## Avec Claude Usage (optionnel)

Sans le tracker, les barres marchent : elles utilisent les chiffres que Claude Code reçoit à chaque échange.

Le tracker ([Claude Usage](https://github.com/Audr1c/claude-usage)) ajoute l'historique, le budget restant en fenêtres de 5 h, le coût au prix de l'API et l'avertissement avant l'expiration du jeton. Cette commande le télécharge **où tu veux** et ouvre sa configuration rapide (il faut Git et Python 3.8+) ; le panneau a un bouton qui la copie tant qu'aucun tracker n'est trouvé :

```bash
git clone https://github.com/Audr1c/claude-usage.git claude-usage; python claude-usage/app/run.py
```

Le mod cherche son dernier relevé dans cet ordre :

1. **Le dossier que tu lui indiques**, avec `/bars tracker <chemin absolu>` (par exemple `/bars tracker /home/moi/dev/claude-usage` ou `/bars tracker C:\Users\moi\claude-usage`). Ce choix est gardé d'une session à l'autre.
2. **Le serveur local du tracker** (`http://127.0.0.1:8765`). Il tourne quand le widget est ouvert, après `python app/run.py start`, ou dès la connexion si tu l'as activé dans la configuration rapide du tracker. Dans ce cas, il n'y a rien à régler.
3. Un dossier `claude-usage` rangé à côté de celui du mod (copie de développement).

`/bars tracker` sans argument dit d'où vient le relevé, et `/bars tracker auto` revient à la recherche automatique. Le bas du panneau indique l'âge du dernier relevé.

## Commandes

| Commande | Effet |
|---|---|
| `/bars` | passe à la version suivante (mini → rythme → detail) |
| `/bars mini` · `rythme` (ou `pace`) · `detail` | choisit une version |
| `/bars off` | masque les barres (`/bars` les ramène) |
| `/bars panneau` (ou `panel`) | ouvre le panneau d'usage |
| `/bars lang fr` · `lang en` | choisit la langue |
| `/bars tracker <chemin>` | indique le dossier de claude-usage |
| `/bars tracker` · `tracker auto` | dit d'où vient le relevé · revient à la recherche automatique |
| `/bars maj` · `maj on` · `maj off` (ou `update`) | cherche tout de suite une nouvelle version · active · coupe la recherche quotidienne |
| `/bars maj installer` (ou `update install`) | installe la nouvelle version du mod, puis `/reload-plugins` |

## Nouveautés

- **0.9.2** : après un clic, le panneau reste où il était au lieu de remonter tout seul ; un retour vers le haut arrivé juste après une descente est aussi annulé.
- **0.9.1** : un bouton cliqué ne garde plus le focus, ce qui réduit les sauts du panneau au défilement.
- **0.8.0** : vérification et installation des mises à jour depuis le panneau, ou avec `/bars maj installer`. Rien ne s'installe sans ton clic. `/bars maj` vérifie désormais même quand la recherche quotidienne est coupée.
- **0.7.0** : avis de mise à jour pour le mod et le tracker, et commande d'installation du tracker dans le panneau quand il n'est pas trouvé. La commande de mise à jour de ce README est corrigée.
- **0.6.0** : un panneau visuel. L'anneau du tracker avec sa projection au reset, les quotas en colonnes, des graphiques à la place des phrases, et un bouton pour ouvrir le tracker. Le détail des tokens et la valeur d'un %⁷ en dollars ne sont plus que sur la page du tracker. Les alertes (jeton expiré, erreur du tracker) passent en premier. Un jour sans mesure de ratio est un trou, plus un creux à zéro.
- **0.5.0** : l'anglais devient la langue par défaut, et le français est une option : `/bars lang fr`, ou le bouton du panneau. **Si tu utilisais déjà le mod, tape `/bars lang fr` une fois** pour le retrouver en français.
- **0.4.0** : la valeur d'un %⁷ en dollars tient compte des promotions (« usage ×2 ») et des changements de forfait, avec le tracker 1.2.0. Prix d'Opus 5.6 et Sonnet 5.6. Un forfait sans limite de 5 h n'affiche plus rien sur cette fenêtre.
- **0.3.0** : le repère de rythme s'affiche aussi en Mini et dans le panneau (5 h et semaine). Les lignes de la bande sont plus courtes et alignées en colonnes.
- **0.2.0** : le mod trouve le tracker où qu'il soit (`/bars tracker <chemin>` ou son serveur local), même quand le plugin est installé par la marketplace. Le panneau indique la source du relevé.
- **0.1.0** : première version.

## Structure

```
.claude-plugin/plugin.json   manifeste du plugin
hooks/hooks.json             déclare le module du mod
hooks/register.tsx           le mod (bande, panneau, commande /bars, alertes)
hooks/register.test.tsx      tests
types/index.d.ts             types propres au mod
README.md, README.fr.md      ce fichier, en anglais et en français
RESSOURCES.md                table des caractères braille utilisés
```

`.claude-plugin/types/` est régénéré par l'application (types de l'API des mods). Il est ignoré par Git.

## Licence

MIT, voir [LICENSE](../../LICENSE).
