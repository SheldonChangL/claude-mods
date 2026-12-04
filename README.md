# claude-mods

Mods for Claude Code (CLI and the Desktop app's Code tab), each in its own folder under `mods/`.

| Mod | What it does |
|---|---|
| [pillbar](mods/pillbar) | A capsule band above the prompt: the 5-hour and weekly plan usage, this session's context window, and the machine's CPU, memory and disk. The orange **Refine** capsule at its end has a model you pick (Opus by default, `/refine model …`) rewrite the draft in the prompt box: A says the same thing, clearer; B asks for a deeper version of the task (the outcome behind it, the raw material and methods an expert would use and an outside check that proves it right, or a technique from another field) and lists each thing it adds. B is skipped for plain operations, and a version that drops a file name, command or number of the draft is not shown. The one you choose replaces the draft for you to check and send. Each press is one model call on your own quota; `/refine off` hides it. |
| [clawd-run](mods/clawd-run) | While Claude works on a long turn, Clawd plays a side-scrolling platformer above the prompt, with the turn's tokens and cost. |
| [token-tank](mods/token-tank) | A pixel-art aquarium above the prompt: Claude's turns feed the fish, the fish spit coins onto the sand and you pick them up; a shop, feeding and levels live in a pane (`/fish`). |
| [ptt](mods/ptt) | A read-only PTT (批踢踢) pane (`/ptt`): the boards you pick and their new posts, a board's posts with a push-count filter, articles with their pushes, and the hot boards. No account; it reads www.ptt.cc's public pages, one at a time. |
| [merge-desk](mods/merge-desk) | A pane (`/merge`) that merges the branches an AI session left behind into main, one step at a time (preview, merge, push, clean up), without spending tokens; the next conversation is told what was integrated, so the model does not rescan git. |
| [plain-narrator](mods/plain-narrator) | A pane where Haiku explains, in plain language, what Claude is doing, with a side chat you can ask using the model you pick (Haiku, Sonnet, Opus, Fable, or the main conversation itself). Off until `/narrator` turns it on: it sends Claude's visible text and tool arguments to Haiku on your own quota. |

pillbar, clawd-run and token-tank share the band above the prompt and stack instead of replacing each other.

![token-tank above the prompt, pillbar beneath](mods/token-tank/docs/images/band-en.png)

## Install

From a terminal session of Claude Code, one line per mod (`y` to add the marketplace, then pick a scope):

```
/plugin install token-tank --marketplace SheldonChangL/claude-mods
```

From a shell: `claude plugin install token-tank --marketplace SheldonChangL/claude-mods`. The same works for `pillbar`, `clawd-run`, `plain-narrator`, `ptt` and `merge-desk`.

In the desktop app, where `/plugin` does not run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `SheldonChangL/claude-mods`, then **Add plugin**.

To run a mod from a checkout instead, point `CLAUDE_CODE_PLUGIN_DIRS` at the mods you want, colon-separated, in the `env` block of `~/.claude/settings.json`:

```json
{
  "env": {
    "CLAUDE_CODE_PLUGIN_DIRS": "/path/to/claude-mods/mods/pillbar:/path/to/claude-mods/mods/token-tank:/path/to/claude-mods/mods/plain-narrator"
  }
}
```

Then start a new session (on Desktop, restart the app).


pillbar's quota meters fill as soon as the engine reports usage. If the separate JetDeck mod is loaded, pillbar reads its daemon instead, so the meters fill without sending a message first; without it pillbar samples the machine itself.

## Develop

Each mod is self-contained. From a mod's folder:

```bash
claude plugin test .
claude plugin validate .
```

## What they touch

- Nothing leaves your machine except two kinds of request, both through your own Claude Code session: plain-narrator's calls to the Claude API (to Haiku, and only after `/narrator`), and ptt's GETs of www.ptt.cc's public pages (only after `/ptt`, one at a time; see [its README](mods/ptt/README.md#what-it-touches)).
- token-tank keeps its save in the plugin's own store under `~/.claude`; it reads the `language` row of your settings to pick its words.
- pillbar runs a small Node child from its own folder that samples CPU, memory and disk; it talks to the private JetDeck daemon only when `PILLBAR_JETDECK_DIR` names it.
- merge-desk runs `git` (no shell) in the session's repository when you press its buttons, plus a read-only listing on a conversation's first prompt; see [its README](mods/merge-desk/README.md#what-it-touches).
- No mod downloads code or runs a shell, and none writes outside `~/.claude` except merge-desk's git steps in your repository.

## Support

[![Buy the fish some food on Ko-fi](https://img.shields.io/badge/Ko--fi-buy%20the%20fish%20some%20food-ff5e5b?logo=ko-fi&logoColor=white)](https://ko-fi.com/sheldonchang)

These mods are free and open source. If one of them made your day a little better, a coffee on [Ko-fi](https://ko-fi.com/sheldonchang) is appreciated and never expected.
