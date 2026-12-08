use crate::agy::attachments::ensure_attachments_dir;
use crate::agy::config::SessionConfig;
use crate::agy::events::AgyEvent;
use crate::agy::{resolve_agy_binary, AgyError};
use serde_json::{json, Value};
use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tauri::ipc::Channel;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::Mutex;

/// Shared application state holding the active `agy` child process and its stdin pipe.
#[derive(Clone)]
pub struct AppState {
    pub child: Arc<Mutex<Option<Child>>>,
    pub stdin: Arc<Mutex<Option<ChildStdin>>>,
    pub session_generation: Arc<AtomicU64>,
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}

impl AppState {
    pub fn new() -> Self {
        Self {
            child: Arc::new(Mutex::new(None)),
            stdin: Arc::new(Mutex::new(None)),
            session_generation: Arc::new(AtomicU64::new(0)),
        }
    }

    /// Safely terminates any currently active `agy` process and clears stored pipes.
    pub async fn stop_active_session(&self) -> Result<(), AgyError> {
        // Drop stdin first so `agy` sees EOF immediately.
        {
            let mut stdin_guard = self.stdin.lock().await;
            let _ = stdin_guard.take();
        }

        let existing_child = {
            let mut child_guard = self.child.lock().await;
            child_guard.take()
        };

        if let Some(mut child) = existing_child {
            // If the child has not exited yet, send SIGKILL and reap it.
            match child.try_wait() {
                Ok(Some(_)) => {}
                _ => {
                    if let Err(err) = child.kill().await {
                        // Ignore InvalidInput / NotFound if process exited concurrently.
                        if err.kind() != std::io::ErrorKind::InvalidInput
                            && err.kind() != std::io::ErrorKind::NotFound
                        {
                            return Err(AgyError::KillFailed(err));
                        }
                    }
                    let _ = child.wait().await;
                }
            }
        }

        Ok(())
    }

    /// Serializes a single NDJSON object line to the active `agy` child's `stdin` and flushes it.
    pub async fn send_ndjson(&self, payload: &Value) -> Result<(), AgyError> {
        let mut line = serde_json::to_string(payload)?;
        line.push('\n');

        let mut stdin_guard = self.stdin.lock().await;
        let stdin = stdin_guard.as_mut().ok_or(AgyError::NoActiveSession)?;

        stdin
            .write_all(line.as_bytes())
            .await
            .map_err(AgyError::StdinWriteFailed)?;
        stdin.flush().await.map_err(AgyError::StdinWriteFailed)?;

        Ok(())
    }
}

/// Spawns a new bidirectional NDJSON `agy` session, replacing any running session,
/// and streams `stdout`, `stderr`, and `Exited` events through `on_event`.
pub async fn spawn_session(
    config: SessionConfig,
    initial_prompt: Option<String>,
    on_event: Channel<AgyEvent>,
    state: &AppState,
) -> Result<(), AgyError> {
    // 1. Kill and clean up any pre-existing session first.
    state.stop_active_session().await?;

    // 2. Determine working directory if specified (or fall back to first `--add-dir` if valid).
    let requested_cwd = config
        .cwd
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);

    if let Some(ref dir) = requested_cwd {
        if !Path::new(dir).is_dir() {
            return Err(AgyError::InvalidWorkingDirectory(dir.clone()));
        }
    }

    // 3. Build `tokio::process::Command` with `kill_on_drop(true)` and piped stdio.
    let binary = resolve_agy_binary();
    let binary_display = binary.to_string_lossy().into_owned();
    let mut cli_args = config.to_cli_args();

    // Ensure the selected workspace folder (`cwd`) is explicitly registered as `--add-dir`
    // so `agy` associates the conversation summary with this workspace folder.
    if let Some(ref dir) = requested_cwd {
        if !config.add_dirs.iter().any(|d| d.trim() == dir) {
            cli_args.push("--add-dir".to_string());
            cli_args.push(dir.clone());
        }
    }

    // Automatically grant workspace read access to the staged image attachments cache
    // so reference pictures uploaded or pasted at any turn can be inspected by `agy`.
    if let Ok(att_dir) = ensure_attachments_dir() {
        let att_str = att_dir.to_string_lossy().into_owned();
        if !config.add_dirs.iter().any(|d| d.trim() == att_str) {
            cli_args.push("--add-dir".to_string());
            cli_args.push(att_str);
        }
    }

    let mut cmd = Command::new(&binary);
    cmd.args(&cli_args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    if let Some(ref dir) = requested_cwd {
        cmd.current_dir(dir);
    } else if let Some(first_dir) = config
        .add_dirs
        .iter()
        .map(|s| s.trim())
        .find(|s| !s.is_empty() && Path::new(s).is_dir())
    {
        cmd.current_dir(first_dir);
    }

    let mut child = cmd.spawn().map_err(|source| AgyError::SpawnFailed {
        binary: binary_display,
        source,
    })?;

    let mut child_stdin = child
        .stdin
        .take()
        .ok_or(AgyError::MissingStdStream { stream: "stdin" })?;
    let child_stdout = child
        .stdout
        .take()
        .ok_or(AgyError::MissingStdStream { stream: "stdout" })?;
    let child_stderr = child
        .stderr
        .take()
        .ok_or(AgyError::MissingStdStream { stream: "stderr" })?;

    // 4. Write the optional initial prompt as the first NDJSON `user` turn before storing stdin.
    if let Some(prompt_text) = initial_prompt
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let user_msg = json!({
            "event": "user",
            "message": {
                "content": prompt_text
            }
        });
        let mut encoded = serde_json::to_string(&user_msg)?;
        encoded.push('\n');

        child_stdin
            .write_all(encoded.as_bytes())
            .await
            .map_err(AgyError::StdinWriteFailed)?;
        child_stdin
            .flush()
            .await
            .map_err(AgyError::StdinWriteFailed)?;
    }

    // 5. Register active `Child` and `ChildStdin` in `AppState` under a fresh generation ID.
    let generation = state.session_generation.fetch_add(1, Ordering::SeqCst) + 1;
    {
        let mut child_guard = state.child.lock().await;
        *child_guard = Some(child);
    }
    {
        let mut stdin_guard = state.stdin.lock().await;
        *stdin_guard = Some(child_stdin);
    }

    // 6. Spawn concurrent stdout reader, stderr reader, and exit monitor tasks.
    let stdout_channel = on_event.clone();
    let stdout_task = tokio::spawn(async move {
        let mut lines = BufReader::new(child_stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if line.trim().is_empty() {
                continue;
            }
            let event = AgyEvent::parse_stdout_line(&line);
            if stdout_channel.send(event).is_err() {
                break;
            }
        }
    });

    let stderr_channel = on_event.clone();
    let stderr_task = tokio::spawn(async move {
        let mut lines = BufReader::new(child_stderr).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let cleaned = strip_carriage_spinner(&line);
            if cleaned.is_empty() {
                continue;
            }
            if stderr_channel.send(AgyEvent::Stderr(cleaned)).is_err() {
                break;
            }
        }
    });

    let monitor_state = state.clone();
    let exit_channel = on_event;
    tokio::spawn(async move {
        // Wait for stdout and stderr pipes to drain completely so all output events
        // arrive before `AgyEvent::Exited`, without holding the `child` mutex while running.
        let _ = tokio::join!(stdout_task, stderr_task);

        let mut exit_code: Option<i32> = None;

        if monitor_state.session_generation.load(Ordering::SeqCst) == generation {
            {
                let mut stdin_guard = monitor_state.stdin.lock().await;
                if monitor_state.session_generation.load(Ordering::SeqCst) == generation {
                    let _ = stdin_guard.take();
                }
            }

            let maybe_child = {
                let mut child_guard = monitor_state.child.lock().await;
                if monitor_state.session_generation.load(Ordering::SeqCst) == generation {
                    child_guard.take()
                } else {
                    None
                }
            };

            if let Some(mut finished_child) = maybe_child {
                if let Ok(status) = finished_child.wait().await {
                    exit_code = status.code();
                }
            }
        }

        let _ = exit_channel.send(AgyEvent::Exited { code: exit_code });
    });

    Ok(())
}

/// Strips transient terminal carriage-return progress frames (`\r⠋ ...`) so stderr
/// messages render cleanly in the GUI log feed.
fn strip_carriage_spinner(raw: &str) -> String {
    if let Some(last_segment) = raw.rsplit('\r').next() {
        last_segment.trim_end().to_string()
    } else {
        raw.trim_end().to_string()
    }
}
