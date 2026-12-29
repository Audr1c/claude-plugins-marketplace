# equipe

[Français](README.fr.md)

A team mode for Claude Code: Claude plans and delegates to specialized agents, and a panel shows live what each one is doing. It works for code, but also for a course, an article or a presentation. You can also [add your own members](#add-a-member) to the team.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/en/panel-dark.png">
    <img src="docs/en/panel-light.png" width="460" alt="The Team panel: tokens per model, timeline of the agents, their cards, recent events, and an added member, Translator">
  </picture>
</p>

<sub>Images rendered from the mod's own code, with made-up data (see [outils/visuels](../../outils/visuels)).</sub>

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
| `/equipe-color` | changes the [colors](#colors) of the team |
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
    <img src="docs/en/card-light.png" width="560" alt="An agent's card: model, effort, duration, task, current action, calls and tokens, curve, context, modified files">
  </picture>
</p>

| On the card | What it says |
|---|---|
| First line | state, name, model, effort (from one bar for low to five for max) and duration |
| Task, then action | what it was given, and what it is doing right now |
| Alert and task list | the same call failing several times, and the planned steps; only when there are any |
| Figures | tool calls, tokens written (↑), new tokens read (↓), and tokens re-read from the cache, kept apart |
| Curve | the last minute: a bump at the end of each response, tokens written above and read below, and one tick per tool call |
| Context | share of the agent's compaction limit already taken (`autoCompactWindow` in its file: 200k for `coder`, `maker`, `critic` and `ghostwriter`; 150k for `researcher`; 100k for `scout`, `checker` and `writer`) |
| Last line | modified files, lines added and removed, buttons to collapse the card or open the agent's conversation |

The two halves of the curve have different scales, so their heights cannot be compared. Everywhere else, a token total adds up new tokens read and tokens written, without the cache. A finished agent collapses after 5 seconds, a failed one stays open. Click a collapsed line to open it again. Past 12 open cards, the oldest agents collapse too. At the very bottom, the log keeps the last 1000 events, in pages of 100 (50 past 12 active agents, or outside the desktop app and the terminal). A repeated event stays on one line, with a counter (×2). `/clear` and `/resume` reset the panel.

## Colors

`/equipe-color`, or the "Colors" button at the bottom of the panel, opens a section with a row of dots for each role and each member: click one to pick it, and "Default" to go back. Your choices are kept on your computer, from one conversation to the next. The same thing works by command:

| Command | Effect |
|---|---|
| `/equipe-color coder blue` | changes the color of a role or a member (a common name, `#RGB` or `#RRGGBB`) |
| `/equipe-color coder default` | gives it back its default color |
| `/equipe-color reset` | puts all the colors back to default |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/en/colors-dark.png">
    <img src="docs/en/colors-light.png" width="460" alt="The Colors section of the panel: a row of dots for each role and member">
  </picture>
</p>

## Your writing style (optional)

For `writer` and `ghostwriter` to write like you, put a style guide and a few sample texts in a folder, then give its path in `~/.claude/settings.json`:

```json
{ "env": { "EQUIPE_STYLE": "/path/to/my-style" } }
```

The plugin adds this path to the instructions of these two roles. Without it, they write plainly and imitate no style.

## Updates

Once a day at most, the plugin looks for a new version and tells you if there is one. The bottom of the panel has a button to check right away, and a button to install the new version when there is one. Then type `/reload-plugins`. Nothing installs without that click or `/equipe-update install`.

`/equipe-update` checks right away, and `/equipe-update off` turns the daily check off (`on` brings it back). If the button fails, update from a terminal, then type `/reload-plugins`:

```bash
claude plugin marketplace update audr1c
claude plugin update equipe@audr1c
```

## Limits and privacy

- The lead must not modify files itself (except a new member's sheet), and `scout` and `critic`, which have Bash, must not write anything. These are only instructions: nothing technically stops them.
- Tokens only come in at the end of each model response, so the figures move in steps. Files changed by a Bash command are not counted, only those that go through Edit and Write.
- The panel is made for the desktop app. The code also covers the terminal, with small bars for the calls instead of the curve, but this has not been checked in real use yet. Elsewhere, the panel is static and has no timeline.
- The panel sends none of your data. It only reads the published version number on GitHub, once a day at most and each time you ask for a check; `/equipe-update off` stops the daily reading.
- The panel never shows the text of a Bash command, only its description or, failing that, the program's name. File names and the agents' searches are visible, so keep that in mind before you share a screenshot.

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
