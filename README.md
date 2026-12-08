# Anticlient — AGY Desktop GUI

A clean, lightweight desktop GUI client for the **Antigravity CLI (`agy`)** on Ubuntu, built with **Tauri v2**, **Rust (`tokio`, `serde`, `serde_json`, `thiserror`, `base64`)**, and **React + TypeScript + Vite**.

## Architecture

- **Rust Backend (`src-tauri/src/`)**
  - `agy/config.rs`: Maps `SessionConfig` directly to `agy` CLI flags (`--print=`, `--input-format stream-json`, `--output-format stream-json`, `--model`, `--agent`, `--mode`, `--effort`, repeatable `--add-dir`, `--project`, `--new-project`, `--remote-agent`, `--continue`, `--conversation`, `--sandbox`, `--dangerously-skip-permissions`, `--disable-slash-commands`).
  - `agy/events.rs`: Strongly-typed `serde` event models (`Init`, `StepUpdate`, `Result`, `PermissionRequest`, `Log`, `Stderr`, `Exited`) with a lossless `Raw(serde_json::Value)` fallback so unknown or future `stream-json` schemas never crash the parser.
  - `agy/process.rs`: Async bidirectional NDJSON process engine (`tokio::process::Command`) managing active `Child` + `ChildStdin` handles inside `AppState` (`Arc<tokio::sync::Mutex<...>>`), streaming `stdout`, `stderr`, and exit status concurrently over `tauri::ipc::Channel<AgyEvent>`.
  - `agy/subcommands.rs`: Validated async one-shot runner for `agy` management subcommands (`models`, `agents`, `conversations`, `mcp`, `plugin`, `usage`).
  - `commands.rs` & `lib.rs`: Exposes `start_agy_session`, `send_agy_message`, `stop_agy_session`, and `run_agy_subcommand`, and terminates any active child process cleanly on `tauri::RunEvent::Exit`.
  - `capabilities/default.json` & `build.rs`: Least-privilege Tauri v2 ACL scoping custom command permissions and `dialog:allow-open` exclusively to the `main` window.
- **React + TypeScript Frontend (`src/`)**
  - Clean, plain desktop interface with soft borders, neutral colors, and centered chat layout.
  - Reference image attachments via **Attach image** picker, **clipboard paste (`Ctrl+V`)**, or **drag-and-drop** (automatically staged into a workspace `--add-dir` cache and referenced via `@path` so `agy` can inspect images on any turn), with inline thumbnails and fullscreen lightbox preview.
  - Collapsible Left Sidebar (`+ New chat`, saved conversations resume, MCP server manager, Plugin manager, and visual Quota Usage bars).
  - Top Control Bar (live `IDLE` / `STREAMING` / `EXITED` badge, `STOP`, dynamic Model & Agent dropdowns, Mode & Effort selectors, flag chips, and native `+ ADD DIR` picker).
  - Auto-scrolling Event Stream grouping streaming `text_delta` chunks, collapsible tool/JSON cards, high-contrast red `stderr` cards, and interactive permission approval controls.
  - Multi-line Prompt Composer (`Enter` to send, `Shift+Enter` for newline, plus `RAW NDJSON` mode).

## Ubuntu Prerequisites & Running

Ensure Ubuntu 24.04+ WebKitGTK development headers and `agy` are installed:

```bash
sudo apt update
sudo apt install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev patchelf build-essential curl wget file libxdo-dev libssl-dev
```

Run in development mode:

```bash
npm install
npm run tauri dev
```

Build release bundle:

```bash
npm run tauri build
```
