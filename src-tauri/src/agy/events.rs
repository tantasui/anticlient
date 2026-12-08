use serde::de::Deserializer;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

/// Token usage accounting reported on `step_update` and `result` events.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TokenUsage {
    #[serde(default)]
    pub input_tokens: u64,
    #[serde(default)]
    pub output_tokens: u64,
    #[serde(default)]
    pub thinking_tokens: u64,
    #[serde(default)]
    pub cache_read_tokens: u64,
    #[serde(default)]
    pub total_tokens: u64,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Initialization details emitted once at stream start (`event == "init"`).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct InitDetails {
    #[serde(default)]
    pub cwd: String,
    #[serde(default)]
    pub tools: Vec<String>,
    #[serde(default)]
    pub permission_mode: String,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub agent: Option<String>,
    #[serde(default)]
    pub json_schema: Option<Value>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Top-level `init` event envelope.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InitEvent {
    #[serde(default)]
    pub conversation_id: String,
    pub init: InitDetails,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Structured error returned inside `tool_info.error`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolErrorInfo {
    #[serde(rename = "type", default)]
    pub error_type: Option<String>,
    #[serde(default)]
    pub message: Option<String>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Tool call invocation and result payload inside `step_update.tool_info`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolInfo {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub parameters: Option<Value>,
    #[serde(default)]
    pub output: Option<Value>,
    #[serde(default)]
    pub error: Option<ToolErrorInfo>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Individual subagent record inside `step_update.subagent_info.subagents`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubagentRecord {
    #[serde(default)]
    pub type_name: Option<String>,
    #[serde(default)]
    pub role: Option<String>,
    #[serde(default)]
    pub conversation_id: Option<String>,
    #[serde(default)]
    pub log_uri: Option<String>,
    #[serde(default)]
    pub workspace_uris: Option<Vec<String>>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Subagent invocation details inside `step_update.subagent_info`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubagentInfo {
    #[serde(default)]
    pub subagents: Vec<SubagentRecord>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Step transition or incremental streaming delta (`event == "step_update"`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StepUpdateDetails {
    #[serde(default)]
    pub conversation_id: String,
    #[serde(default)]
    pub step_index: u64,
    #[serde(default)]
    pub state: String,
    #[serde(default)]
    pub step_type: String,
    #[serde(default)]
    pub tool_name: Option<String>,
    #[serde(default)]
    pub text_delta: Option<String>,
    #[serde(default)]
    pub duration_seconds: Option<f64>,
    #[serde(default)]
    pub usage: Option<TokenUsage>,
    #[serde(default)]
    pub tool_info: Option<ToolInfo>,
    #[serde(default)]
    pub subagent_info: Option<SubagentInfo>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Top-level `step_update` event envelope.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StepUpdateEvent {
    pub step_update: StepUpdateDetails,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Terminal turn result details (`event == "result"`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResultDetails {
    #[serde(default)]
    pub conversation_id: String,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub response: String,
    #[serde(default)]
    pub error: Option<String>,
    #[serde(default)]
    pub finished_reason: Option<String>,
    #[serde(default)]
    pub duration_seconds: Option<f64>,
    #[serde(default)]
    pub num_turns: Option<u64>,
    #[serde(default)]
    pub structured_output: Option<Value>,
    #[serde(default)]
    pub json_schema: Option<Value>,
    #[serde(default)]
    pub usage: Option<TokenUsage>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Top-level `result` event envelope.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResultEvent {
    pub result: ResultDetails,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Permission or interactive tool-approval prompt payload if emitted by `agy`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PermissionPromptEvent {
    #[serde(default)]
    pub request_id: Option<String>,
    #[serde(default)]
    pub tool_name: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub parameters: Option<Value>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Unified event stream sent from Rust to the frontend via `tauri::ipc::Channel<AgyEvent>`.
///
/// Custom `Deserialize` parses `agy`'s NDJSON wire format (`{"event":"init"|"step_update"|"result"|...}`)
/// into strongly-typed variants and safely falls back to `AgyEvent::Raw(Value)` for any
/// unknown or future schema without ever failing or crashing on valid JSON.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", content = "payload", rename_all = "snake_case")]
pub enum AgyEvent {
    Init(InitEvent),
    StepUpdate(StepUpdateEvent),
    Result(ResultEvent),
    PermissionRequest(PermissionPromptEvent),
    Log(String),
    Stderr(String),
    Exited { code: Option<i32> },
    Raw(Value),
}

impl<'de> Deserialize<'de> for AgyEvent {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let value = Value::deserialize(deserializer)?;
        Ok(Self::from_json_value(value))
    }
}

impl AgyEvent {
    /// Converts an arbitrary parsed JSON value into a strongly-typed `AgyEvent`,
    /// falling back to `AgyEvent::Raw` if the event name or schema is unrecognized.
    pub fn from_json_value(value: Value) -> Self {
        let event_name = value
            .get("event")
            .or_else(|| value.get("type"))
            .and_then(Value::as_str);

        match event_name {
            Some("init") => match serde_json::from_value::<InitEvent>(value.clone()) {
                Ok(mut parsed) => {
                    parsed.extra.remove("event");
                    Self::Init(parsed)
                }
                Err(_) => Self::Raw(value),
            },
            Some("step_update") => match serde_json::from_value::<StepUpdateEvent>(value.clone()) {
                Ok(mut parsed) => {
                    parsed.extra.remove("event");
                    Self::StepUpdate(parsed)
                }
                Err(_) => Self::Raw(value),
            },
            Some("result") => match serde_json::from_value::<ResultEvent>(value.clone()) {
                Ok(mut parsed) => {
                    parsed.extra.remove("event");
                    Self::Result(parsed)
                }
                Err(_) => Self::Raw(value),
            },
            Some(
                "permission_request"
                | "ask_permission"
                | "ask_custom_permission"
                | "approval_request",
            ) => {
                let inner = value
                    .get("permission_request")
                    .or_else(|| value.get("request"))
                    .cloned()
                    .unwrap_or_else(|| value.clone());
                match serde_json::from_value::<PermissionPromptEvent>(inner) {
                    Ok(mut parsed) => {
                        parsed.extra.remove("event");
                        Self::PermissionRequest(parsed)
                    }
                    Err(_) => Self::Raw(value),
                }
            }
            _ => Self::Raw(value),
        }
    }

    /// Parses a single stdout line from `agy`: valid JSON becomes a typed `AgyEvent`
    /// (or `AgyEvent::Raw` for unknown schemas); non-JSON lines become `AgyEvent::Log`.
    pub fn parse_stdout_line(line: &str) -> Self {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            return Self::Log(String::new());
        }

        match serde_json::from_str::<AgyEvent>(trimmed) {
            Ok(event) => event,
            Err(_) => Self::Log(line.to_string()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_known_events_and_falls_back_to_raw_or_log() {
        let init_line = r#"{"event":"init","conversation_id":"c-1","init":{"cwd":"/tmp","tools":["run_command"],"permission_mode":"request-review"}}"#;
        match AgyEvent::parse_stdout_line(init_line) {
            AgyEvent::Init(ev) => {
                assert_eq!(ev.conversation_id, "c-1");
                assert_eq!(ev.init.cwd, "/tmp");
            }
            other => panic!("expected Init, got {other:?}"),
        }

        let step_line = r#"{"event":"step_update","step_update":{"conversation_id":"c-1","step_index":2,"state":"ACTIVE","step_type":"agent_response","text_delta":"Hello"}}"#;
        match AgyEvent::parse_stdout_line(step_line) {
            AgyEvent::StepUpdate(ev) => {
                assert_eq!(ev.step_update.text_delta.as_deref(), Some("Hello"));
            }
            other => panic!("expected StepUpdate, got {other:?}"),
        }

        let unknown_json = r#"{"event":"future_v99_telemetry","metric":42}"#;
        match AgyEvent::parse_stdout_line(unknown_json) {
            AgyEvent::Raw(val) => {
                assert_eq!(val.get("metric").and_then(Value::as_i64), Some(42));
            }
            other => panic!("expected Raw fallback, got {other:?}"),
        }

        let plain_line = "plain diagnostic output";
        match AgyEvent::parse_stdout_line(plain_line) {
            AgyEvent::Log(text) => assert_eq!(text, plain_line),
            other => panic!("expected Log fallback, got {other:?}"),
        }
    }
}
