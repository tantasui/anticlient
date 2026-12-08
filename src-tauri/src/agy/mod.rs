pub mod attachments;
pub mod config;
pub mod events;
pub mod process;
pub mod skills;
pub mod subcommands;
pub mod workspaces;

use std::env;
use std::path::PathBuf;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AgyError {
    #[error("Failed to spawn `agy` process ({binary}): {source}")]
    SpawnFailed {
        binary: String,
        #[source]
        source: std::io::Error,
    },

    #[error("Failed to capture child standard stream ({stream})")]
    MissingStdStream { stream: &'static str },

    #[error("No active `agy` session is currently running")]
    NoActiveSession,

    #[error("Failed to serialize NDJSON message: {0}")]
    SerializeFailed(#[from] serde_json::Error),

    #[error("Failed to write to `agy` stdin: {0}")]
    StdinWriteFailed(std::io::Error),

    #[error("Failed to terminate active `agy` process: {0}")]
    KillFailed(std::io::Error),

    #[error("Invalid subcommand request: {0}")]
    SubcommandDisallowed(String),

    #[error("`agy` subcommand failed (code {code:?}): {stderr}")]
    SubcommandFailed {
        code: Option<i32>,
        stderr: String,
    },

    #[error("Working directory does not exist: {0}")]
    InvalidWorkingDirectory(String),

    #[error("Invalid image attachment: {0}")]
    InvalidAttachment(String),

    #[error("Attachment file error: {0}")]
    AttachmentIo(std::io::Error),
}

/// Resolves the `agy` CLI executable path.
///
/// Checks `AGY_BIN` first, then searches `PATH` and `$HOME/.local/bin/agy` so
/// launching the desktop app outside an interactive login shell on Ubuntu still
/// locates the user's `agy` installation.
pub fn resolve_agy_binary() -> PathBuf {
    if let Ok(explicit) = env::var("AGY_BIN") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }

    if let Some(path_os) = env::var_os("PATH") {
        for dir in env::split_paths(&path_os) {
            let candidate = dir.join("agy");
            if candidate.is_file() {
                return candidate;
            }
        }
    }

    if let Ok(home) = env::var("HOME") {
        let local_bin = PathBuf::from(home).join(".local").join("bin").join("agy");
        if local_bin.is_file() {
            return local_bin;
        }
    }

    PathBuf::from("agy")
}
