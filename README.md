# claude-progress

**A progress bar for Claude Code's task list, above the prompt.**

While Claude works through a task list, one line above the prompt shows how far it is and what it is doing now. `/progress` opens the whole list.

## What you get

```
▰▰▰▱▱▱▱▱▱▱ 3/10 · Running tests · /progress
```

- The bar follows Claude's own task list: the `TodoWrite`, `TaskCreate` and `TaskUpdate` tool calls. A subagent's private `TodoWrite` list is left out.
- `/progress` opens a pane with every task: ✓ done, ▸ running, ○ waiting.
- The line disappears when everything is done. `/clear` and a resume empty the list.
- A tool call that fails changes nothing.

## Where it works

Built for the terminal. The bar sits above the prompt on the terminal, the desktop app and mobile; VS Code has no such line and gets the `/progress` pane only. Outside the terminal it is only checked with the plugin test kit, not in those apps.

## Limits

- After a resume the list starts empty, and the bar follows only the tasks Claude creates or updates from then on.
- `/progress` runs at once, even while Claude is working.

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

## It costs nothing to run

It only reads tool calls Claude Code already makes and draws on screen. It never calls the model, adds nothing to your prompt and registers no tools, so it spends no credits.

## Develop

```sh
claude plugin validate .
claude plugin test .
```

`tsconfig.json` extends the type files Claude Code writes into `.claude-plugin/types/` when it loads the mod, so a fresh clone can run `tsc` only after Claude Code has loaded it once.

## Part of a family

Built beside [claude-multi](https://github.com/GonzaloMB/claude-multi), which runs several Claude Code accounts as one. This mod does not need it.

## License

MIT
