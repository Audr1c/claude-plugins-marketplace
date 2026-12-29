# Claude Usage Plugin

Formerly tracker-bars. If you had it installed: `claude plugin uninstall tracker-bars@audr1c`, then install the new one; set your version and language again with `/bars`.

[Français](README.fr.md)

A mod for the Claude desktop app (Code tab): **usage bars above the prompt** for the 5-hour window, the week and the conversation's context, in the colors of [Claude Usage](https://github.com/Audr1c/claude-usage). In English by default, or in French.

> **Companion to [Claude Usage](https://github.com/Audr1c/claude-usage)**: the tracker records your quota and shows it as gauges in the browser; this mod shows the essentials right inside Claude Code. Each works without the other.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/en/band-dark.png">
  <img src="docs/en/band-light.png" alt="The Claude Usage Plugin band above the prompt: 5-hour window over pace, week with some slack, context">
</picture>

<sub>Images rendered from the mod's own code, with made-up data (see [outils/visuels](../../outils/visuels)).</sub>

- **Blue**: 5-hour window (%⁵).
- **Clay**: week (%⁷).
- **Purple**: conversation context.
- **Red**: nearly full.

> **Unofficial.** The quota percentages come from what Claude Code receives from Anthropic. Their format may change without notice.

## What it does

- **Band above the prompt**: one braille bar per window. The filled part is the share **used**. A light marker shows the **pace**, meaning the share of the window that has already gone by: if the bar is past it, you are using your quota faster than time is passing. The context line also shows the tokens used against the auto-compact threshold and the model's maximum (`230k/400k (max 1M)`), with a mark at that threshold, and after a `/compact` it shows the size before and after.
- **Three versions**:
  - `mini`: short bars, the pace marker and the percentage;
  - `pace` (default): longer bars, the reset time and the time left (`17:30 (1h25m)`), then the slack against the pace (`+21%⁵ slack`, negative and red when you are over it), all lined up in columns;
  - `detail`: also estimates "full in ~…" when you are going too fast.

  ![The three versions of the band: Mini, Pace and Detail](docs/en/versions.png)

- **Alerts**: a toast when the 5-hour window or the week passes 75%, then 90%.
- **Usage panel**: the tracker's ring, with dots up to where the current pace leads at the reset (past a red line when the window fills up first), then the same columns as the band. With the tracker, it adds small charts: 5-hour windows left this week, weekly breakdown by product, 5-hour window by hour, API cost of the last 7 days by model family, and what a full 5-hour window costs. A button opens the tracker in the browser, where all the details are.
- **Two languages**: English by default, French with `/bars lang fr` or the button in the panel. Dates, numbers and amounts follow the language.
- **Updates**: once a day at most, the mod reads its published version number on GitHub. When a newer one is out, for the mod or for the running tracker, one toast says so. The bottom of the panel shows the installed version, when it was last checked, and a **Check for updates** button, which works even with the daily check off. For the mod, an **Update to X** button installs the new version (`claude plugin marketplace update audr1c`, then `claude plugin update usage-bars@audr1c` in the scope you installed it in); type `/reload-plugins` afterwards. If it fails, the panel says why and gives the command to copy. The button only appears when the running copy comes from the marketplace, not from a local folder. For the tracker, the panel gives its command. Nothing installs itself: only your click (or `/bars update install`) does, and it never confirms a command on your behalf. No usage data is sent. `/bars updates off` turns the daily check off.
- **Memory**: the version and language you pick carry over from one session to the next.

<p align="center"><img src="docs/en/panel.png" width="560" alt="The Claude Usage Plugin panel: ring with its projection, quotas in columns, windows left, breakdown, usage by hour, API cost per day, cost of a full window"></p>

## Installation

You need the **Claude desktop app**, **Code** tab. Mods do not show in the terminal `claude`.

The plugin is part of the [claude-plugins-marketplace](https://github.com/Audr1c/claude-plugins-marketplace) marketplace. Run these two commands in a terminal (PowerShell on Windows) to install it:

```bash
claude plugin marketplace add Audr1c/claude-plugins-marketplace
claude plugin install usage-bars@audr1c
```

Then type `/reload-plugins` in Claude Code, or restart the app. If `claude` is not found, [install Claude Code first](https://code.claude.com/docs/en/quickstart). In the desktop app, `/plugin …` only opens the plugins page: use the terminal.

To install from a local copy, replace `Audr1c/claude-plugins-marketplace` with the path of the cloned folder:

```bash
git clone https://github.com/Audr1c/claude-plugins-marketplace.git
```

To update, in a terminal, then `/reload-plugins` in Claude Code:

```bash
claude plugin marketplace update audr1c; claude plugin update usage-bars@audr1c
```

(`/plugin marketplace update audr1c` alone only refreshes the catalog.) To update the tracker itself: `python app/run.py update` in its folder.

## With Claude Usage (optional)

The bars work without the tracker: they use the figures Claude Code receives with each exchange.

The tracker ([Claude Usage](https://github.com/Audr1c/claude-usage)) adds history, the remaining budget in 5-hour windows, the cost at API prices and a warning before its token expires. This command downloads it **wherever you like** and opens its quick setup (Git and Python 3.8+ needed); the panel has a button that copies it as long as no tracker is found:

```bash
git clone https://github.com/Audr1c/claude-usage.git claude-usage; python claude-usage/app/run.py
```

The mod looks for its latest reading in this order:

1. **The folder you give it**, with `/bars tracker <absolute path>` (for example `/bars tracker /home/me/dev/claude-usage` or `/bars tracker C:\Users\me\claude-usage`). This choice carries over from one session to the next.
2. **The tracker's local server** (`http://127.0.0.1:8765`). It runs when the widget is open, after `python app/run.py start`, or from login if you turned that on in the tracker's quick setup. In that case there is nothing to configure.
3. A `claude-usage` folder next to the mod's own (development copy).

`/bars tracker` with no argument says where the reading comes from, and `/bars tracker auto` goes back to automatic search. The bottom of the panel shows how old the last reading is.

## Commands

| Command | Effect |
|---|---|
| `/bars` | switches to the next version (mini → pace → detail) |
| `/bars mini` · `pace` · `detail` | picks a version |
| `/bars off` | hides the bars (`/bars` brings them back) |
| `/bars panel` | opens the usage panel |
| `/bars lang en` · `lang fr` | picks the language |
| `/bars tracker <path>` | sets the claude-usage folder |
| `/bars tracker` · `tracker auto` | says where the reading comes from · goes back to automatic search |
| `/bars update` · `update on` · `update off` (or `updates`) | looks for a new version now · turns the daily check on · off |
| `/bars update install` | installs the new version of the mod, then `/reload-plugins` |

The French names (`rythme`, `panneau`) work in both languages.

## What's new

- **0.9.2**: after a click, the panel stays where it was instead of scrolling back up on its own; a jump back up right after scrolling down is also undone.
- **0.9.1**: a clicked button no longer keeps the focus, so the panel jumps less when scrolling.
- **0.8.0**: check for updates and install them from the panel, or with `/bars update install`. Nothing is installed without your click. `/bars update` now checks even when the daily check is off.
- **0.7.0**: update notice for the mod and the tracker, and the tracker's install command in the panel when it is not found. The update command in this README is fixed.
- **0.6.0**: a visual panel. The tracker's ring with its projection at the reset, quotas in columns, charts instead of sentences, and a button to open the tracker. The token details and the dollar value of one %⁷ are now only on the tracker's page. Alerts (expired token, tracker error) come first. A day without a measured ratio is a gap, no longer a dip to zero.
- **0.5.0**: English is now the default language, and French is an option: `/bars lang fr`, or the button in the panel. **If you already used the mod in French, type `/bars lang fr` once** to get it back.
- **0.4.0**: the dollar value of one %⁷ accounts for promotions ("usage ×2") and plan changes, with tracker 1.2.0. Opus 5.6 and Sonnet 5.6 prices. A plan without a 5-hour limit no longer shows anything for that window.
- **0.3.0**: the pace marker also shows in Mini and in the panel (5-hour window and week). The band's lines are shorter and lined up in columns.
- **0.2.0**: the mod finds the tracker wherever it is (`/bars tracker <path>` or its local server), even when the plugin is installed from the marketplace. The panel shows the source of the reading.
- **0.1.0**: first version.

## Structure

```
.claude-plugin/plugin.json   plugin manifest
hooks/hooks.json             declares the mod's module
hooks/register.tsx           the mod (band, panel, /bars command, alerts, texts in both languages)
hooks/register.test.tsx      tests
types/index.d.ts             the mod's own types
README.md, README.fr.md      this file, in English and French
RESSOURCES.md                table of the braille characters used (in French)
```

`.claude-plugin/types/` is regenerated by the app (mod API types). Git ignores it.

## License

MIT, see [LICENSE](../../LICENSE).
