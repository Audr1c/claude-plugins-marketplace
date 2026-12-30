# equipe

[Français](README.fr.md)

A team mode for Claude Code: Claude plans and delegates to specialized agents, and a panel shows live what each one is doing. It works for code, but also for a course, an article or a presentation. You can also [add your own members](#add-a-member) to the team.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/en/team-dark.png">
    <img src="docs/en/team-light.png" width="760" alt="Drawing of the team at work, each member at a desk. You give a task, Add a CSV export, to the lead, who plans and reviews. The lead delegates to the scout, researcher, maker, writer, ghostwriter, critic and coder, and each one hands back its work. The coder delegates the tests to the checker.">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/en/panel-dark.png">
    <img src="docs/en/panel-light.png" width="460" alt="The Team panel: tokens per model, timeline of the agents, their cards with the steps of each one, the log, and an added member, Translator">
  </picture>
</p>

<sub>Apart from the drawing of the team, the images are rendered from the mod's own code, with made-up data (see [outils/visuels](../../outils/visuels)).</sub>

## Installation

The plugin is part of the [claude-plugins-marketplace](https://github.com/Audr1c/claude-plugins-marketplace) marketplace. In a terminal (PowerShell on Windows):

```bash
claude plugin marketplace add Audr1c/claude-plugins-marketplace
claude plugin install equipe@audr1c
```

Then type `/reload-plugins` in Claude Code, or restart the app. If `claude` is not found, [install Claude Code first](https://code.claude.com/docs/en/quickstart). For later versions, see [Updates](#updates).

## Usage

| Command | Effect |
|---|---|
| `/equipe <task>` | turns the mode on, opens the panel and starts the task |
| `/equipe-off` | goes back to normal |
| `/equipe-add <member>` | adds a member to your team |
| `/equipe-panel` | opens the panel alone; it also follows subagents launched outside the mode |
| `/equipe-lang en` · `fr` | picks the panel's language |
| `/equipe-color` | opens the [settings](#settings), or changes a color |
| `/equipe-style <folder>` | sets the folder of [your writing style](#your-writing-style-optional) |
| `/equipe-update` | looks for a [new version](#updates) |

Claude Code suggests these commands in its menu when you type `/equipe`. The forms with a space (`/equipe add …`, `/equipe off`, and so on) work too.

The mode only starts when you ask for it (Claude is told never to turn it on by itself), and it stays on until `/equipe-off` or the end of the conversation. You decide where the work is going; the main conversation, called the lead, plans, delegates and reviews.

The panel is in English by default, and your choice of language carries over from one conversation to the next. The lead speaks your language, whatever the panel's. The instructions given to the agents are written in English.

**Agents use up your quota**, each for its own work. Opus, the most expensive of the three models used, runs the lead, `ghostwriter` and `critic`. So the lead is told to call only the roles it needs, and to keep `ghostwriter` for texts you hand in and `critic` for important deliverables.

## The team

| Role | Model | Effort | What it is for |
|---|---|---|---|
| lead | Opus (up to you) | the conversation's | talk with you, plan, delegate, review |
| `scout` | Haiku | not set | find a file, a call, a passage |
| `researcher` | Sonnet | not set | look up and check information, with its sources |
| `coder` | Sonnet | not set | write and fix code |
| `maker` | Sonnet | not set | make slides, diagrams, study sheets, layouts |
| `writer` | Sonnet | medium | write drafts and working documents |
| `ghostwriter` | Opus | high | write texts handed in or sent in your name |
| `checker` | Haiku | not set | test, compile, look at the result |
| `critic` | Opus | not set | review with fresh eyes |

The lead runs on the conversation's model: pick Opus before you start. When the effort is not set, it depends on the agent's model. An agent on the same model as the conversation follows the conversation's effort.

## Add a member

If a job is missing from the team, describe it:

```
/equipe-add a translator, English to French
```

Claude shows you the member's sheet (what it does, its model, its tools) and waits for your yes. It then creates `~/.claude/agents/equipe-translator.md`. The member is available within a few seconds, without a restart; if it does not show up, restart the app. The lead calls it when a task matches its description, and the panel gives it a color of its own (there are five, then they repeat).

This file is yours: plugin updates do not touch it. Edit it to change the member, delete it to remove the member. You can also write it by hand, from the template in [SKILL.md](skills/equipe/SKILL.md#adding-a-member), or put it in a project's `.claude/agents/` to keep it for that project. The name must start with `equipe-`: this is how the lead and the panel recognize a member.

## Reading the panel

The ⁂ button at the right of the prompt footer opens the panel. Each agent has a compaction limit, and the context bar on its card is a share of that limit.

At the top, a bar splits the tokens by model. The timeline then shows who worked and when: a thick line at work, a thin line while waiting for other agents, nothing the rest of the time. Below, each agent has its card, placed under the one that launched it.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/en/card-dark.png">
    <img src="docs/en/card-light.png" width="560" alt="An agent's card: model, effort, duration, a chevron to collapse it, task, a bubble with the last two steps and the one in progress, calls and tokens, curve, context, modified files">
  </picture>
</p>

| On the card | What it says |
|---|---|
| First line | state, name, model, effort (from one bar for low to five for max) and duration |
| Task, then activity bubble | what it was given, then its last two steps with their duration, and the one in progress; when the agent is thinking, the step is a short excerpt of its thoughts |
| Alert and task list | the same call failing several times, and the planned steps; only when there are any |
| Figures | tool calls, tokens written (↑), new tokens read (↓), and tokens read from the cache ("cache read"), kept apart |
| Curve | the last minute: a bump at the end of each response, tokens written above and read below, and one tick per tool call |
| Context | share of the agent's compaction limit already taken: the max context chosen in the [settings](#settings) or, by default, the one in its file (`autoCompactWindow`: 200k for `coder`, `maker`, `critic` and `ghostwriter`; 150k for `researcher`; 100k for `scout`, `checker` and `writer`) |
| Last line | modified files, lines added and removed, button to open the agent's conversation |

The two halves of the curve have different scales, so their heights cannot be compared. Everywhere else, a token total adds up new tokens read and tokens written, without the cache.

A finished agent collapses after 5 seconds, a failed one stays open. The chevron at the top right opens or collapses a card, and a click on a collapsed line opens it again. At the top of the panel, "Collapse all" collapses every card at once, including those of agents at work; an agent launched afterwards opens as usual. Past 12 open cards, the oldest agents collapse too. When an agent has ended, a broom next to the chevron removes it from the panel; its tokens still count.

Under the cards, the log keeps the last 1000 events, in pages of 100 (50 past 12 active agents, or outside the desktop app and the terminal). A repeated event stays on one line, with a counter (×2). The log has its own broom, which empties the display without deleting anything; a button then shows the hidden events again. `/clear` and `/resume` reset the panel.

## Settings

The "Settings" button at the bottom of the panel, or `/equipe-color`, opens this page:

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/en/settings-dark.png">
    <img src="docs/en/settings-light.png" width="460" alt="The Settings page of the panel: max context and color of each role, then the report sent back to the lead, the task message written by the lead, the number of agents in parallel, and the language">
  </picture>
</p>

| Setting | What you can choose |
|---|---|
| Max context, per role | 100k, 150k, 200k, 300k or 400k; an asterisk marks the default. It applies to the agents launched from then on, and can only lower the model's own window. The lead keeps the session's. For a member you added, the page only shows the value: set it in the member's file (`autoCompactWindow`) |
| Color, per role and per member | click the swatch to open a grid, then pick a color; "Default" goes back |
| Report sent back to the lead | short, normal (the default) or detailed |
| Task message written by the lead | essentials only, or complete (the default) |
| Agents in parallel | no limit (the default), or at most 1, 2, 3, 4, 6 or 8 at work at the same time. Past the limit, a launch is refused, and the lead (or the agent that asked for it) is told to wait or to do that part itself |
| Interface language | English or French, like `/equipe-lang` |

Your choices are kept on your computer, from one conversation to the next. Colors can also be changed by command:

| Command | Effect |
|---|---|
| `/equipe-color coder blue` | changes the color of a role or a member (a common name, `#RGB` or `#RRGGBB`) |
| `/equipe-color coder default` | gives it back its default color |
| `/equipe-color reset` | puts all the colors back to default |

## Your writing style (optional)

For `writer` and `ghostwriter` to write like you, put a style guide and a few sample texts in a folder, then type:

```
/equipe-style ~/my-style
```

Claude checks that the folder exists, shows you the line it will write in your settings and waits for your yes. The next `writer` or `ghostwriter` launched uses it, without a restart. `/equipe-style` alone shows the current folder, and `/equipe-style off` removes it.

You can also set it by hand: add `EQUIPE_STYLE`, with an absolute path, to the `env` block of `~/.claude/settings.json`, and keep what is already in the file:

```json
{ "env": { "EQUIPE_STYLE": "/path/to/my-style" } }
```

The plugin adds this path to the instructions of these two roles. `ghostwriter` picks the texts closest to what it has to write: a `README.md` in the folder that says what each text is helps it choose. Without it, they write plainly and imitate no style.

## Updates

Once a day at most, the plugin looks for a new version and tells you if there is one. The bottom of the panel has a button to check right away, and a button to install the new version when there is one. Then type `/reload-plugins`. Nothing installs without that click or `/equipe-update install`.

`/equipe-update` checks right away, and `/equipe-update off` turns the daily check off (`on` brings it back). If the button fails, update from a terminal, then type `/reload-plugins`:

```bash
claude plugin marketplace update audr1c
claude plugin update equipe@audr1c
```

## Limits and privacy

- The lead must not modify files itself (except a new member's sheet and the writing style setting), and `scout` and `critic`, which have Bash, must not write anything. These are only instructions: nothing technically stops them.
- Tokens only come in at the end of each model response, so the figures move in steps. Files changed by a Bash command are not counted, only those that go through Edit and Write.
- The panel is made for the desktop app. The code also covers the terminal, with small bars for the calls instead of the curve, but this has not been checked in real use yet. Elsewhere, the panel is static and has no timeline.
- The panel sends none of your data. It only reads the published version number on GitHub, once a day at most and each time you ask for a check; `/equipe-update off` stops the daily reading.
- When an agent runs a Bash command, the panel does not show its text, only its description or, failing that, the program's name. File names and the agents' searches are visible. The excerpt of an agent's thoughts and the report on a finished card can also quote a file or a command, so keep that in mind before you share a screenshot. The plugin does not write the excerpt of the thoughts to disk or keep it in the log.
- The max context setting relies on a behavior of Claude Code that is not documented and could change.

## Structure

```
.claude-plugin/plugin.json   plugin manifest
skills/equipe/SKILL.md       the /equipe mode: the lead's instructions, the template for a member
agents/                      the eight agents, one file each
hooks/                       the mod: panel, agent tracking, texts in both languages, tests
docs/                        the images of the two READMEs
```

## License

MIT, see [LICENSE](../../LICENSE).
