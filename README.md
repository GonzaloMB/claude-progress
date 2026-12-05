# claude-progress

**A progress bar above the prompt while Claude Code works.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Claude Code mod](https://img.shields.io/badge/Claude%20Code-mod-d97757.svg)
![Model calls: none](https://img.shields.io/badge/model%20calls-none-2ea44f.svg)

A spinner tells you Claude is busy. It does not tell you whether there is time for a coffee. This mod adds one line with how far along the request is, what Claude is doing right now and how long it has been.

![The progress bar above the prompt while a command runs](assets/progress.png)

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  ~52%  Bash: Run the tests · 1m 05s
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  60% · 3/5  Writing the fix · 2m 10s
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  100%  Done in 3m 12s · 24 steps
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  41 steps  Longer than usual · 9m 20s · Bash: Run the tests
```

The filled part is drawn in Claude's color, green when done and yellow when you interrupt or the request fails.

## Install

In Claude Code:

```
/plugin install progress --marketplace GonzaloMB/claude-progress
```

or from a terminal:

```sh
claude plugin install progress --marketplace GonzaloMB/claude-progress
```

Open a new session to load it.

## What you get

- The bar appears with each request and leaves 8 seconds after it ends. Nothing is shown while idle.
- `/progress` opens a pane with the task list, or with the last steps when there is none.
- `/progress off` hides the bar and `/progress on` brings it back. The choice is kept across sessions.

## How the percentage is worked out

| | |
| --- | --- |
| **With a task list** (`TodoWrite`, `TaskCreate`, `TaskUpdate`) | Exact: finished tasks, with the running one counted as half. It stays under 100% until the turn ends. |
| **Without one** | An estimate, marked with `~`. Claude Code does not say how much work is left, so the bar compares the time and steps of this request with a long one among your last 20 (four out of five are shorter). It only moves forward and fills when the turn really ends. |
| **Past that long one** | No percentage, because any number would be invented. A segment moves along the bar next to the steps done, what Claude is doing and the time spent. |

Only what Claude itself runs counts as a step: the tools of its sub-agents do not.

The idea of estimating from activity comes from [cc-progress-bar](https://github.com/jmartinez5120/cc-progress-bar).

## Requirements and limits

- Built for the terminal. The bar sits above the prompt on the terminal, the desktop app and mobile; VS Code has no such line and gets the `/progress` pane only. Outside the terminal it is only checked with the plugin test kit.
- After a resume the bar follows only the tasks Claude creates or updates from then on.
- Tried with Claude Code 2.1.332.

## Privacy and cost

It only counts tool calls Claude Code already makes and draws on screen. It never calls the model, adds nothing to your prompt and registers no tools, so it spends no credits. The durations and step counts of your last 20 requests are stored on your machine. No prompt text is stored.

## More mods for Claude Code

| Project | What it does |
| --- | --- |
| [claude-multi](https://github.com/GonzaloMB/claude-multi) | Run several Claude Code accounts as one: at a usage limit, the same conversation carries on in the next. |
| **claude-progress** | A progress bar above the prompt while Claude works. |
| [claude-thumbnails](https://github.com/GonzaloMB/claude-thumbnails) | Previews of the images you attach. |
| [claude-paste](https://github.com/GonzaloMB/claude-paste) | Edit a pasted block in a roomy panel before you send it. |
| [gonnawork](https://github.com/GonzaloMB/gonnawork) | A macOS workspace for coding with agents, with an installer for these mods. |

Each one installs on its own.

## Develop

```sh
claude plugin validate .
claude plugin test .
```

`tsconfig.json` extends the type files Claude Code writes into `.claude-plugin/types/` when it loads the mod, so a fresh clone can run `tsc` only after Claude Code has loaded it once.

## License

[MIT](LICENSE). Independent project, not affiliated with or endorsed by Anthropic.
