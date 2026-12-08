use crate::agy::{resolve_agy_binary, AgyError};
use std::process::Stdio;
use tokio::process::Command;

/// Validates that the requested subcommand arguments belong to the allowed
/// `agy` management surface (`models`, `agents`, `conversations`, `mcp`, `plugin`, `usage`).
fn validate_subcommand_args(args: &[String]) -> Result<(), AgyError> {
    let first = args
        .first()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AgyError::SubcommandDisallowed("Empty subcommand arguments".to_string()))?;

    match first {
        "models" | "agent" | "agents" | "usage" => Ok(()),
        "conversations" => {
            let action = args.get(1).map(|s| s.trim()).unwrap_or("");
            match action {
                "list" | "clean" | "compact" => Ok(()),
                other => Err(AgyError::SubcommandDisallowed(format!(
                    "Unsupported `conversations` action: '{other}' (allowed: list, clean, compact)"
                ))),
            }
        }
        "mcp" => {
            let action = args.get(1).map(|s| s.trim()).unwrap_or("");
            match action {
                "list" | "enable" | "disable" | "add" | "remove" => Ok(()),
                other => Err(AgyError::SubcommandDisallowed(format!(
                    "Unsupported `mcp` action: '{other}' (allowed: list, enable, disable, add, remove)"
                ))),
            }
        }
        "plugin" | "plugins" => {
            let action = args.get(1).map(|s| s.trim()).unwrap_or("");
            match action {
                "list" | "enable" | "disable" | "install" | "uninstall" => Ok(()),
                other => Err(AgyError::SubcommandDisallowed(format!(
                    "Unsupported `plugin` action: '{other}' (allowed: list, enable, disable, install, uninstall)"
                ))),
            }
        }
        other => Err(AgyError::SubcommandDisallowed(format!(
            "Subcommand '{other}' is not allowed (allowed: models, agents, conversations, mcp, plugin, usage)"
        ))),
    }
}

/// Runs a one-shot `agy` management subcommand asynchronously and returns cleaned `stdout`.
pub async fn execute_subcommand(args: Vec<String>) -> Result<String, AgyError> {
    validate_subcommand_args(&args)?;

    let binary = resolve_agy_binary();
    let binary_display = binary.to_string_lossy().into_owned();

    let output = Command::new(&binary)
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .output()
        .await
        .map_err(|source| AgyError::SpawnFailed {
            binary: binary_display,
            source,
        })?;

    let stdout_raw = String::from_utf8_lossy(&output.stdout);
    let stderr_raw = String::from_utf8_lossy(&output.stderr);

    let cleaned_stdout = clean_terminal_output(&stdout_raw);
    let cleaned_stderr = clean_terminal_output(&stderr_raw);

    if !output.status.success() {
        let detail = if !cleaned_stderr.is_empty() {
            cleaned_stderr
        } else if !cleaned_stdout.is_empty() {
            cleaned_stdout
        } else {
            "Subcommand exited with non-zero status".to_string()
        };
        return Err(AgyError::SubcommandFailed {
            code: output.status.code(),
            stderr: detail,
        });
    }

    if !cleaned_stdout.is_empty() {
        Ok(cleaned_stdout)
    } else {
        Ok(cleaned_stderr)
    }
}

/// Cleans carriage-return spinner overwrites (e.g. `\r⠋ Fetching usage...`) from
/// CLI subcommand output while preserving line structure and tabs.
fn clean_terminal_output(input: &str) -> String {
    let mut lines = Vec::new();
    for raw_line in input.lines() {
        let after_cr = raw_line.rsplit('\r').next().unwrap_or(raw_line);
        lines.push(after_cr.trim_end());
    }
    lines.join("\n").trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_allowed_subcommands() {
        assert!(validate_subcommand_args(&["models".into()]).is_ok());
        assert!(validate_subcommand_args(&["agents".into()]).is_ok());
        assert!(validate_subcommand_args(&["usage".into(), "--json".into()]).is_ok());
        assert!(validate_subcommand_args(&["conversations".into(), "list".into()]).is_ok());
        assert!(validate_subcommand_args(&["mcp".into(), "list".into()]).is_ok());
        assert!(
            validate_subcommand_args(&["plugin".into(), "list".into(), "--json".into()]).is_ok()
        );
        assert!(validate_subcommand_args(&["update".into()]).is_err());
        assert!(validate_subcommand_args(&["mcp".into(), "unknown".into()]).is_err());
    }

    #[test]
    fn strips_spinner_carriage_returns() {
        let sample = "\r⠋ Fetching usage...\r⠙ Fetching usage...\rQuota:\nGemini Models\t92%";
        assert_eq!(clean_terminal_output(sample), "Quota:\nGemini Models\t92%");
    }
}
