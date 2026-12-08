# Anticlient

An open-source desktop app for the [Antigravity CLI](https://antigravity.google/docs/cli) (`agy`). It runs `agy` in the background and gives you a chat window with streaming output, image attachments, saved sessions and a slash-command menu, with no terminal required.

Built with Tauri v2, Rust, React and TypeScript. It is developed and tested on Ubuntu.

![A chat in Anticlient: tool calls in a timeline, followed by the agent's reply with a copyable code block](docs/screenshots/chat.png)

> Anticlient is a community project. It is not made by, endorsed by or affiliated with Google. "Antigravity" and `agy` belong to their owners.

## Features

- **Chat with `agy`.** Replies stream in as they are written. Tool calls show up in a timeline you can expand to see the full input and output.
- **Permission prompts.** When `agy` asks to run a tool, you approve or deny it inline.
- **Images.** Attach screenshots with the + button, by pasting (Ctrl+V) or by drag and drop.
- **Sessions per folder.** Pick a workspace folder, then browse and resume its past conversations. Each chat opens in its own tab.
- **Slash commands.** Type `/` to open a menu of commands, agent workflows and your installed skills. See [Slash commands](#slash-commands).
- **Model and effort pickers**, along with session options such as sandbox mode, `--continue` and project selection.
- **MCP servers, plugins and quota** are managed from a panel, so there's no need to run `agy mcp` or `agy plugin` by hand.

## Requirements

- Ubuntu 24.04 or newer (other Linux distributions with WebKitGTK 4.1 should work but are untested)
- [Node.js](https://nodejs.org/) 20+ and npm
- [Rust](https://rustup.rs/) (stable)
- The `agy` CLI, installed and signed in (see [First run](#first-run-sign-in-to-agy)). Anticlient finds it on `PATH`, in `~/.local/bin/agy`, or at the path in the `AGY_BIN` environment variable.

System libraries for Tauri:

```bash
sudo apt update
sudo apt install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev \
  librsvg2-dev patchelf build-essential curl wget file libxdo-dev libssl-dev
```

## Getting started

```bash
git clone https://github.com/tantasui/anticlient.git
cd anticlient
npm install
npm run tauri dev
```

`npm run tauri dev` opens the app with hot reload, which is the quickest way to work on it.

## First run: sign in to `agy`

Anticlient has no sign-in screen of its own. It uses whatever account the `agy` CLI is signed in to, so sign in once from a terminal before you open the app:

```bash
agy
```

Follow the sign-in prompt, then quit with `/exit`. The CLI saves your login, and Anticlient picks it up from then on. If you are already using `agy` in the terminal, there's nothing to do.

If replies never arrive or you see an authentication error in the app, run `agy` in a terminal again to check that you're still signed in.

## Install as a desktop app

Build a `.deb` package and install it:

```bash
npm run tauri build -- --bundles deb
sudo apt install ./src-tauri/target/release/bundle/deb/Anticlient_*_amd64.deb
```

If you set `CARGO_TARGET_DIR` (or `build.target-dir` in `~/.cargo/config.toml`), the package is under that directory instead of `src-tauri/target`. The build prints the full path when it finishes.

To update later, pull the latest code and run the same two commands again.

## Slash commands

Type `/` in the message box. Use the arrow keys to move, Tab or Enter to pick, and Esc to close the menu.

| Group | What happens | Examples |
| --- | --- | --- |
| App | Anticlient handles these itself, using its own controls in place of the CLI's terminal panels. | `/new` (`/clear`), `/model`, `/effort`, `/add-dir`, `/resume` (`/switch`), `/mcp`, `/plugin`, `/usage`, `/copy`, `/help` |
| Agent workflows | Sent to `agy` as typed. | `/plan`, `/goal`, `/grill-me`, `/browser`, `/boost`, `/swarm`, `/compact`, `/learn` |
| Skills | Sent to `agy` as typed. The menu lists skills from the workspace's `.agents/skills`, `~/.gemini/antigravity/skills` and the built-in skills. | `/brainstorming`, `/your-skill` |

![The slash command menu open above the message box](docs/screenshots/slash-menu.png)

Commands that only exist as terminal panels in the CLI's interactive mode (for example `/config`, `/diff`, `/keybindings` and `/statusline`) aren't available, because Anticlient runs `agy` in print mode.

## Sessions

Every conversation belongs to a workspace folder. Use the clock button (or `/resume`) to search a folder's past sessions and pick up where you left off.

![The session picker listing past conversations for a folder](docs/screenshots/sessions.png)

## How it works

Anticlient starts `agy` in print mode with `--input-format stream-json --output-format stream-json`. It writes your messages to the process's stdin and reads events back from stdout, one JSON object per line. The Rust side manages the process and sends each event to the UI over a Tauri channel.

```
src/                    React + TypeScript UI
  App.tsx               App state, tabs, sessions, slash command handling
  components/           Composer, event stream, popovers, icons
  lib/tauri.ts          Typed wrappers around the Rust commands
  lib/slashCommands.ts  Slash command catalog and matching
src-tauri/src/
  agy/config.rs         Session options -> agy CLI flags
  agy/process.rs        Spawns agy and streams its NDJSON events
  agy/events.rs         Typed event models (unknown events are kept, not dropped)
  agy/subcommands.rs    Allow-listed runner for agy models/mcp/plugin/usage/...
  agy/workspaces.rs     Finds saved conversations per folder
  agy/attachments.rs    Image staging and clipboard support
  agy/skills.rs         Finds skills for the slash menu
  commands.rs, lib.rs   Tauri command definitions and app setup
src-tauri/capabilities  Tauri permissions (the window can call only these commands)
```

## Contributing

Issues and pull requests are welcome.

1. Fork the repo and create a branch from `main`.
2. Make your change. Keep pull requests focused on one thing.
3. If you change the UI, update the screenshots in `docs/screenshots/`. Use demo data, not your own projects.
4. Check that everything still builds and the tests pass:
   ```bash
   npm run build
   cd src-tauri && cargo test && cargo clippy
   ```
5. Open a pull request that describes what changed and why. Include a screenshot for UI changes.

If you add a new Rust command, register it in `src-tauri/build.rs` and `src-tauri/src/lib.rs`, and add its `allow-…` permission to `src-tauri/capabilities/default.json`.

When reporting a bug, include your distro, your `agy --version` and steps to reproduce it.

## License

[MIT](LICENSE)
