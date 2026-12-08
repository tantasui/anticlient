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
- **Sign in from the app.** If `agy` isn't signed in, a dialog walks you through Google sign-in. No terminal needed.
- **MCP servers, plugins and quota** are managed from a panel, so there's no need to run `agy mcp` or `agy plugin` by hand.

## Requirements

- Ubuntu 24.04 or newer (other Linux distributions with WebKitGTK 4.1 should work but are untested)
- [Node.js](https://nodejs.org/) 20+ and npm
- [Rust](https://rustup.rs/) (stable)
- The `agy` CLI, installed. You can sign in from the app (see [First run](#first-run-sign-in)). Anticlient finds it on `PATH`, in `~/.local/bin/agy`, or at the path in the `AGY_BIN` environment variable.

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

## First run: sign in

Anticlient uses the account the `agy` CLI is signed in to. If you already use `agy` in a terminal, there's nothing to do.

If `agy` isn't signed in, Anticlient shows a sign-in dialog when it starts. Click **Sign in with Google**, finish in your browser, and paste the authorization code into the dialog if the page shows one. The login is saved by `agy`, so the terminal and the app share it. You can open the dialog again at any time with `/login` or the **Sign in** button in the top bar.

You can also sign in from a terminal by running `agy` and following the prompt.

## Install

Download a package from the [latest release](https://github.com/tantasui/anticlient/releases/latest). All builds are x86_64.

| Distro | File | Install |
| --- | --- | --- |
| Debian, Ubuntu and derivatives | `Anticlient_<version>_amd64.deb` | `sudo apt install ./Anticlient_*_amd64.deb` |
| Fedora, RHEL, openSUSE | `Anticlient-<version>-1.x86_64.rpm` | `sudo dnf install ./Anticlient-*.x86_64.rpm` (openSUSE: `sudo zypper install`) |
| Any distro | `Anticlient_<version>_amd64.AppImage` | `chmod +x Anticlient_*.AppImage && ./Anticlient_*.AppImage` |
| Any distro (plain binary) | `anticlient-<version>-linux-x86_64.tar.gz` | Unpack and run `./anticlient`. Needs WebKitGTK 4.1 and GTK 3 installed. |

Each release also has a `SHA256SUMS.txt` for checking your download: `sha256sum -c SHA256SUMS.txt --ignore-missing`.

### Build from source

```bash
npm run tauri build -- --bundles deb
sudo apt install ./src-tauri/target/release/bundle/deb/Anticlient_*_amd64.deb
```

If you set `CARGO_TARGET_DIR` (or `build.target-dir` in `~/.cargo/config.toml`), the package is under that directory instead of `src-tauri/target`. The build prints the full path when it finishes. To update later, pull the latest code and run the same two commands again.

## Slash commands

Type `/` in the message box. Use the arrow keys to move, Tab or Enter to pick, and Esc to close the menu.

| Group | What happens | Examples |
| --- | --- | --- |
| App | Anticlient handles these itself, using its own controls in place of the CLI's terminal panels. | `/new` (`/clear`), `/model`, `/effort`, `/add-dir`, `/resume` (`/switch`), `/mcp`, `/plugin`, `/usage`, `/login`, `/copy`, `/help` |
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
  agy/auth.rs           In-app sign-in using agy's own login flow
  commands.rs, lib.rs   Tauri command definitions and app setup
src-tauri/capabilities  Tauri permissions (the window can call only these commands)
```

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, project layout and the checks to run before you open a pull request.

When reporting a bug, include your distro, your `agy --version` and steps to reproduce it.

## License

[MIT](LICENSE)
