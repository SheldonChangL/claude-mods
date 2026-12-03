# prompt-refiner

Before a prompt you typed reaches Claude, a model you pick (Opus by default) rewrites it into two clearer versions, and a small dialog puts the one you choose in the prompt box for you to check and send.

- Both versions say the same thing as what you typed: A as short as it can be, B split into sentences or a list where the original has several parts (they may be identical). The refiner keeps who does what, the conditions, the order, when something may be done and your tone, and adds no facts, limits, steps, checks or questions; an ambiguity stays yours to settle.
- The dialog: **1** puts A in the prompt box in place of what you typed, **2** puts B there, and nothing is sent until you read it, change it if you like, and press Enter; that send is not refined again (a different prompt is), and a line above your message says it was A or B and whether you changed it. **3** skips refining and sends what you typed. "把原文放回輸入框" gives you back what you typed. Esc or 取消 sends nothing and leaves nothing behind.
- Only your own prompts are refined: slash commands, other plugins' messages, prompts typed while a turn runs and anything under 20 characters (`push main`, `跑一下測試`) go straight through with no model call. When both versions come back the same as what you typed, the dialog closes by itself and your prompt is sent as it is.
- The refiner reads the last few messages of the conversation, so "this" and "the one above" make sense. It runs at low effort with no thinking; the model is the one knob.

## Install

```
/plugin install prompt-refiner --marketplace SheldonChangL/claude-mods
```

Then `/refine on`.

## Commands

| Command | What it does |
|---|---|
| `/refine on` / `/refine off` | Turn it on or off (off by default; remembered across sessions) |
| `/refine model opus\|sonnet\|haiku\|fable` | Pick the model that refines (remembered) |
| `/refine` | Show whether it is on and which model |

The status line shows `refine: <model>` while it is on.

## Cost and privacy

Every refined prompt is one extra model call on your own quota, through Claude Code's own API client; expect a few seconds with Opus. The prompt and the last few messages are sent to that model and nowhere else.
