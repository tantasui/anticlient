use serde::{Deserialize, Serialize};

/// Agent execution mode flag (`--mode <accept-edits|auto|plan>`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ExecutionMode {
    AcceptEdits,
    Auto,
    Plan,
}

impl ExecutionMode {
    pub fn as_cli_str(self) -> &'static str {
        match self {
            Self::AcceptEdits => "accept-edits",
            Self::Auto => "auto",
            Self::Plan => "plan",
        }
    }
}

/// Reasoning effort flag (`--effort <low|medium|high|xhigh|max>`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReasoningEffort {
    Low,
    Medium,
    High,
    Xhigh,
    Max,
}

impl ReasoningEffort {
    pub fn as_cli_str(self) -> &'static str {
        match self {
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
            Self::Xhigh => "xhigh",
            Self::Max => "max",
        }
    }
}

/// Strongly-typed configuration mapping directly to `agy` CLI session flags.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SessionConfig {
    /// Optional working directory in which to spawn `agy`.
    pub cwd: Option<String>,
    /// `--model <model>`
    pub model: Option<String>,
    /// `--agent <agent>`
    pub agent: Option<String>,
    /// `--mode <accept-edits|auto|plan>`
    pub mode: Option<ExecutionMode>,
    /// `--effort <low|medium|high|xhigh|max>`
    pub effort: Option<ReasoningEffort>,
    /// `--add-dir <path>` (repeatable)
    pub add_dirs: Vec<String>,
    /// `--project <id_or_name>`
    pub project: Option<String>,
    /// `--new-project`
    pub new_project: bool,
    /// `--remote-agent`
    pub remote_agent: bool,
    /// `--continue`
    pub continue_session: bool,
    /// `--conversation <id>`
    pub conversation: Option<String>,
    /// `--sandbox`
    pub sandbox: bool,
    /// `--dangerously-skip-permissions`
    pub dangerously_skip_permissions: bool,
    /// `--disable-slash-commands`
    pub disable_slash_commands: bool,
}

impl SessionConfig {
    /// Builds the complete CLI argument list for bidirectional `stream-json` mode.
    ///
    /// Note: `agy` defines `--print` as a string flag in Go's `flag` package, so
    /// `--print=` attaches an empty prompt value rather than consuming `--input-format`
    /// while activating headless print mode alongside `--input-format stream-json`
    /// and `--output-format stream-json`.
    pub fn to_cli_args(&self) -> Vec<String> {
        let mut args = vec![
            "--print=".to_string(),
            "--input-format".to_string(),
            "stream-json".to_string(),
            "--output-format".to_string(),
            "stream-json".to_string(),
        ];

        if let Some(model) = self
            .model
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            args.push("--model".to_string());
            args.push(model.to_string());
        }

        if let Some(agent) = self
            .agent
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            args.push("--agent".to_string());
            args.push(agent.to_string());
        }

        if let Some(mode) = self.mode {
            args.push("--mode".to_string());
            args.push(mode.as_cli_str().to_string());
        }

        if let Some(effort) = self.effort {
            args.push("--effort".to_string());
            args.push(effort.as_cli_str().to_string());
        }

        for dir in &self.add_dirs {
            let trimmed = dir.trim();
            if !trimmed.is_empty() {
                args.push("--add-dir".to_string());
                args.push(trimmed.to_string());
            }
        }

        if let Some(project) = self
            .project
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            args.push("--project".to_string());
            args.push(project.to_string());
        }

        if self.new_project {
            args.push("--new-project".to_string());
        }

        // Note: `agy` currently rejects `--remote-agent` when `--print` / `stream-json`
        // headless mode is active (`--remote-agent does not support --print yet`),
        // so we omit `--remote-agent` in headless stream-json sessions to prevent CLI startup failure.

        if let Some(conv_id) = self
            .conversation
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            args.push("--conversation".to_string());
            args.push(conv_id.to_string());
        } else if self.continue_session {
            args.push("--continue".to_string());
        }

        if self.sandbox {
            args.push("--sandbox".to_string());
        }

        if self.dangerously_skip_permissions {
            args.push("--dangerously-skip-permissions".to_string());
        }

        if self.disable_slash_commands {
            args.push("--disable-slash-commands".to_string());
        }

        args
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_expected_cli_flags() {
        let cfg = SessionConfig {
            cwd: Some("/tmp".to_string()),
            model: Some("gemini-4-carbon-medium".to_string()),
            agent: Some("research".to_string()),
            mode: Some(ExecutionMode::Auto),
            effort: Some(ReasoningEffort::High),
            add_dirs: vec![
                "/home/user/repo-a".to_string(),
                "/home/user/repo-b".to_string(),
            ],
            project: Some("my-proj".to_string()),
            new_project: true,
            remote_agent: true,
            continue_session: true,
            conversation: Some("abc-123".to_string()),
            sandbox: true,
            dangerously_skip_permissions: false,
            disable_slash_commands: true,
        };

        let args = cfg.to_cli_args();
        assert_eq!(
            args,
            vec![
                "--print=",
                "--input-format",
                "stream-json",
                "--output-format",
                "stream-json",
                "--model",
                "gemini-4-carbon-medium",
                "--agent",
                "research",
                "--mode",
                "auto",
                "--effort",
                "high",
                "--add-dir",
                "/home/user/repo-a",
                "--add-dir",
                "/home/user/repo-b",
                "--project",
                "my-proj",
                "--new-project",
                "--conversation",
                "abc-123",
                "--sandbox",
                "--disable-slash-commands",
            ]
        );
    }
}
