//! In-app sign-in for the `agy` CLI.
//!
//! `agy` has no login subcommand, but a print-mode run started while signed out
//! prints a Google sign-in URL to stderr and then waits (about 60 seconds) for
//! either the browser callback or an authorization code pasted on stdin.
//! Nothing reaches stdout until authentication succeeds, so the first stdout
//! line means the CLI is signed in; the process is killed at that point, before
//! the throwaway prompt is sent to a model.

use crate::agy::{resolve_agy_binary, AgyError};
use serde::Serialize;
use std::process::Stdio;
use std::sync::Arc;
use tauri::ipc::Channel;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::Mutex;

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AuthEvent {
    /// The sign-in page to open in the browser.
    Url { url: String },
    /// `agy` is signed in; the helper process has been stopped.
    SignedIn,
    /// The flow ended without signing in (timeout, bad code, cancelled).
    Failed { message: String },
}

#[derive(Clone, Default)]
pub struct AuthState {
    child: Arc<Mutex<Option<Child>>>,
    stdin: Arc<Mutex<Option<ChildStdin>>>,
}

impl AuthState {
    pub async fn cancel(&self) {
        self.stdin.lock().await.take();
        if let Some(mut child) = self.child.lock().await.take() {
            let _ = child.kill().await;
        }
    }

    pub async fn submit_code(&self, code: &str) -> Result<(), AgyError> {
        let code = code.trim();
        if code.is_empty() || code.contains('\n') || code.len() > 4096 {
            return Err(AgyError::SubcommandDisallowed(
                "authorization code is empty or invalid".into(),
            ));
        }
        let mut guard = self.stdin.lock().await;
        let stdin = guard.as_mut().ok_or(AgyError::NoActiveSession)?;
        stdin
            .write_all(format!("{code}\n").as_bytes())
            .await
            .map_err(AgyError::StdinWriteFailed)?;
        stdin.flush().await.map_err(AgyError::StdinWriteFailed)
    }
}

pub async fn start_sign_in(state: AuthState, on_event: Channel<AuthEvent>) -> Result<(), AgyError> {
    state.cancel().await;

    let binary = resolve_agy_binary();
    let mut child = Command::new(&binary)
        .args(["-p", "Reply with OK.", "--output-format", "stream-json"])
        .current_dir(std::env::temp_dir())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|source| AgyError::SpawnFailed {
            binary: binary.to_string_lossy().into_owned(),
            source,
        })?;

    let stdout = child
        .stdout
        .take()
        .ok_or(AgyError::MissingStdStream { stream: "stdout" })?;
    let stderr = child
        .stderr
        .take()
        .ok_or(AgyError::MissingStdStream { stream: "stderr" })?;
    *state.stdin.lock().await = child.stdin.take();
    *state.child.lock().await = Some(child);

    let last_error = Arc::new(Mutex::new(String::new()));

    let err_task = {
        let on_event = on_event.clone();
        let last_error = last_error.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let t = line.trim();
                if t.starts_with("https://") {
                    let _ = on_event.send(AuthEvent::Url { url: t.to_string() });
                } else if let Some(msg) = t
                    .strip_prefix("Error:")
                    .or_else(|| t.strip_prefix("error:"))
                {
                    *last_error.lock().await = msg.trim().to_string();
                }
            }
        })
    };

    tokio::spawn(async move {
        let mut lines = BufReader::new(stdout).lines();
        let signed_in = matches!(lines.next_line().await, Ok(Some(_)));
        if signed_in {
            state.cancel().await;
            let _ = on_event.send(AuthEvent::SignedIn);
            return;
        }
        // stdout closed without output: the process exited without signing in.
        let _ = err_task.await;
        let mut message = last_error.lock().await.clone();
        if message.is_empty() {
            message = "Sign-in did not complete.".into();
        }
        state.cancel().await;
        let _ = on_event.send(AuthEvent::Failed { message });
    });

    Ok(())
}

/// Opens a sign-in page in the default browser. Only the hosts used by the
/// `agy` sign-in flow are allowed, so the webview cannot open arbitrary URLs.
pub fn open_sign_in_url(url: &str) -> Result<(), AgyError> {
    const ALLOWED: [&str; 2] = [
        "https://accounts.google.com/",
        "https://antigravity.google/",
    ];
    if !ALLOWED.iter().any(|p| url.starts_with(p)) || url.chars().any(char::is_whitespace) {
        return Err(AgyError::SubcommandDisallowed(format!(
            "refusing to open URL: {url}"
        )));
    }
    std::process::Command::new("xdg-open")
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|source| AgyError::SpawnFailed {
            binary: "xdg-open".into(),
            source,
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use tauri::ipc::InvokeResponseBody;

    /// A stand-in for `agy` that mimics its signed-out print-mode behaviour.
    const FAKE_AGY: &str = r#"#!/bin/sh
echo "Authentication required. Please visit the URL to log in:" >&2
echo "  https://accounts.google.com/o/oauth2/auth?fake=1" >&2
echo "Or, paste the authorization code here and press Enter:" >&2
read code
if [ "$code" = "good-code" ]; then
  echo '{"event":"init"}'
  sleep 30
else
  echo "Error: invalid authorization code" >&2
  exit 1
fi
"#;

    async fn run_flow(code: &str) -> Vec<String> {
        let dir = std::env::temp_dir().join(format!("anticlient-auth-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("agy");
        std::fs::write(&script, FAKE_AGY).unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        std::env::set_var("AGY_BIN", &script);

        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<String>();
        let channel: Channel<AuthEvent> = Channel::new(move |body| {
            if let InvokeResponseBody::Json(s) = body {
                let _ = tx.send(s);
            }
            Ok(())
        });

        let state = AuthState::default();
        start_sign_in(state.clone(), channel).await.unwrap();

        let mut events = Vec::new();
        let first = tokio::time::timeout(std::time::Duration::from_secs(5), rx.recv()).await;
        events.push(first.unwrap().unwrap());
        state.submit_code(code).await.unwrap();
        let second = tokio::time::timeout(std::time::Duration::from_secs(5), rx.recv()).await;
        events.push(second.unwrap().unwrap());
        assert!(
            state.child.lock().await.is_none(),
            "helper process should be stopped"
        );
        events
    }

    // Both scenarios share AGY_BIN, so they run sequentially in one test.
    #[tokio::test]
    async fn sign_in_flow_succeeds_and_fails() {
        let ok = run_flow("good-code").await;
        assert!(
            ok[0].contains(r#""type":"url""#) && ok[0].contains("accounts.google.com"),
            "{ok:?}"
        );
        assert_eq!(ok[1], r#"{"type":"signed_in"}"#);

        let bad = run_flow("wrong").await;
        assert_eq!(
            bad[1],
            r#"{"type":"failed","message":"invalid authorization code"}"#
        );
    }

    #[test]
    fn only_sign_in_hosts_can_be_opened() {
        assert!(open_sign_in_url("https://example.com/").is_err());
        assert!(open_sign_in_url("http://accounts.google.com/").is_err());
        assert!(open_sign_in_url("https://accounts.google.com.evil.com/").is_err());
    }
}
