use crate::agy::AgyError;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::env;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tokio::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceFolderSummary {
    pub path: String,
    pub name: String,
    pub session_count: usize,
    pub last_modified: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderSessionItem {
    pub id: String,
    pub title: String,
    pub preview: String,
    pub workspace_paths: Vec<String>,
    pub last_modified: String,
    pub status: String,
    pub step_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceDiscoveryPayload {
    pub folders: Vec<WorkspaceFolderSummary>,
    pub sessions: Vec<FolderSessionItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptToolStep {
    pub name: String,
    pub target: String,
    pub preview: Option<String>,
    pub args: Value,
    pub output: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TranscriptEntry {
    User {
        step_index: u64,
        timestamp: String,
        content: String,
    },
    Thinking {
        step_index: u64,
        timestamp: String,
    },
    Tool {
        step_index: u64,
        timestamp: String,
        tool: TranscriptToolStep,
    },
    Agent {
        step_index: u64,
        timestamp: String,
        content: String,
        input_tokens: u64,
        output_tokens: u64,
    },
}

fn agy_app_data_dir() -> Option<PathBuf> {
    let home = env::var("HOME").ok()?;
    let trimmed = home.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(
        PathBuf::from(trimmed)
            .join(".gemini")
            .join("antigravity-cli"),
    )
}

pub fn normalize_folder_path(raw: &str) -> String {
    let mut s = raw.trim().to_string();
    if let Some(stripped) = s.strip_prefix("file://") {
        s = stripped.to_string();
    }
    while s.len() > 1 && s.ends_with('/') {
        s.pop();
    }
    s
}

fn folder_basename(path: &str) -> String {
    Path::new(path)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or(path)
        .to_string()
}

/// Discovers known workspace folders and all root sessions mapped to their workspace folders
/// from `~/.gemini/antigravity-cli/conversation_summaries.db`, `settings.json`, and `history.jsonl`.
pub async fn discover_workspaces_and_sessions() -> Result<WorkspaceDiscoveryPayload, AgyError> {
    let Some(data_dir) = agy_app_data_dir() else {
        return Ok(WorkspaceDiscoveryPayload {
            folders: Vec::new(),
            sessions: Vec::new(),
        });
    };

    let mut sessions = query_sqlite_summaries(&data_dir).await.unwrap_or_default();
    let history_map = read_history_workspace_map(&data_dir).await;

    // Enrich any sessions missing workspace_paths from history.jsonl
    for session in &mut sessions {
        if session.workspace_paths.is_empty() {
            if let Some(ws) = history_map.get(&session.id) {
                session.workspace_paths.push(ws.clone());
            }
        }
        if session.title.trim().is_empty() {
            let fallback = session.preview.lines().next().unwrap_or("").trim();
            session.title = if !fallback.is_empty() {
                fallback.chars().take(72).collect()
            } else {
                format!(
                    "Session {}",
                    &session.id.chars().take(8).collect::<String>()
                )
            };
        }
    }

    // Collect folders with session counts and latest modified timestamps
    let mut folder_stats: BTreeMap<String, (usize, String)> = BTreeMap::new();

    for session in &sessions {
        for ws in &session.workspace_paths {
            let norm = normalize_folder_path(ws);
            if norm.is_empty() || norm.contains("/.cache/anticlient/attachments") {
                continue;
            }
            let entry = folder_stats
                .entry(norm)
                .or_insert_with(|| (0, session.last_modified.clone()));
            entry.0 += 1;
            if session.last_modified > entry.1 {
                entry.1 = session.last_modified.clone();
            }
        }
    }

    // Also include trustedWorkspaces from settings.json if they exist on disk
    for trusted in read_trusted_workspaces(&data_dir).await {
        let norm = normalize_folder_path(&trusted);
        if !norm.is_empty()
            && !norm.contains("/.cache/anticlient/attachments")
            && Path::new(&norm).is_dir()
        {
            folder_stats
                .entry(norm)
                .or_insert_with(|| (0, String::new()));
        }
    }

    let mut folders: Vec<WorkspaceFolderSummary> = folder_stats
        .into_iter()
        .filter(|(path, _)| Path::new(path).is_dir())
        .map(
            |(path, (session_count, last_modified))| WorkspaceFolderSummary {
                name: folder_basename(&path),
                path,
                session_count,
                last_modified,
            },
        )
        .collect();

    folders.sort_by(|a, b| {
        b.last_modified
            .cmp(&a.last_modified)
            .then_with(|| b.session_count.cmp(&a.session_count))
            .then_with(|| a.name.cmp(&b.name))
    });

    Ok(WorkspaceDiscoveryPayload { folders, sessions })
}

async fn query_sqlite_summaries(data_dir: &Path) -> Option<Vec<FolderSessionItem>> {
    let db_path = data_dir.join("conversation_summaries.db");
    if !db_path.is_file() {
        return None;
    }

    let script = r#"
import json, sqlite3, sys
db = sys.argv[1]
con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
cur = con.execute("""
    SELECT conversation_id, title, preview, workspace_uris, last_modified_time, status, step_count
    FROM conversation_summaries
    WHERE nesting_depth = 0 AND parent_conversation_id = ''
    ORDER BY last_modified_time DESC
    LIMIT 250
""")
rows = []
for cid, title, preview, uris_raw, mtime, status, steps in cur:
    try:
        uris = json.loads(uris_raw) if uris_raw else []
    except Exception:
        uris = []
    rows.append({
        "id": cid or "",
        "title": title or "",
        "preview": preview or "",
        "workspacePaths": [u[7:] if isinstance(u, str) and u.startswith("file://") else str(u) for u in uris if u],
        "lastModified": str(mtime or ""),
        "status": str(status or ""),
        "stepCount": int(steps or 0),
    })
print(json.dumps(rows))
"#;

    let output = Command::new("python3")
        .arg("-c")
        .arg(script)
        .arg(db_path.to_string_lossy().as_ref())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .output()
        .await
        .ok()?;

    if !output.status.success() {
        return None;
    }

    serde_json::from_slice::<Vec<FolderSessionItem>>(&output.stdout).ok()
}

async fn read_history_workspace_map(data_dir: &Path) -> BTreeMap<String, String> {
    let mut map = BTreeMap::new();
    let hist_path = data_dir.join("history.jsonl");
    let Ok(raw) = tokio::fs::read_to_string(hist_path).await else {
        return map;
    };

    for line in raw.lines() {
        if let Ok(val) = serde_json::from_str::<Value>(line) {
            let cid = val.get("conversationId").and_then(Value::as_str);
            let ws = val.get("workspace").and_then(Value::as_str);
            if let (Some(c), Some(w)) = (cid, ws) {
                if !c.is_empty() && !w.is_empty() {
                    map.insert(c.to_string(), normalize_folder_path(w));
                }
            }
        }
    }
    map
}

async fn read_trusted_workspaces(data_dir: &Path) -> BTreeSet<String> {
    let mut set = BTreeSet::new();
    let settings_path = data_dir.join("settings.json");
    let Ok(raw) = tokio::fs::read_to_string(settings_path).await else {
        return set;
    };
    if let Ok(val) = serde_json::from_str::<Value>(&raw) {
        if let Some(arr) = val.get("trustedWorkspaces").and_then(Value::as_array) {
            for item in arr {
                if let Some(s) = item.as_str() {
                    set.insert(normalize_folder_path(s));
                }
            }
        }
    }
    set
}

/// Reads `~/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/transcript.jsonl`
/// so opening a saved session renders its full timeline history immediately.
pub async fn read_conversation_transcript(
    conversation_id: &str,
) -> Result<Vec<TranscriptEntry>, AgyError> {
    let clean_id: String = conversation_id
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .collect();

    if clean_id.is_empty() {
        return Ok(Vec::new());
    }

    let Some(data_dir) = agy_app_data_dir() else {
        return Ok(Vec::new());
    };

    let transcript_path = data_dir
        .join("brain")
        .join(&clean_id)
        .join(".system_generated")
        .join("logs")
        .join("transcript.jsonl");

    if !transcript_path.is_file() {
        return Ok(Vec::new());
    }

    let raw = tokio::fs::read_to_string(&transcript_path)
        .await
        .map_err(AgyError::AttachmentIo)?;

    let lines: Vec<Value> = raw
        .lines()
        .filter_map(|line| serde_json::from_str::<Value>(line).ok())
        .collect();

    let mut entries = Vec::new();
    let mut idx = 0;

    while idx < lines.len() {
        let obj = &lines[idx];
        let step_type = obj.get("type").and_then(Value::as_str).unwrap_or("");
        let step_index = obj
            .get("step_index")
            .and_then(Value::as_u64)
            .unwrap_or(idx as u64);
        let timestamp = obj
            .get("created_at")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();

        match step_type {
            "USER_INPUT" => {
                let raw_content = obj.get("content").and_then(Value::as_str).unwrap_or("");
                let extracted = extract_user_request_tag(raw_content);
                if !extracted.is_empty() {
                    entries.push(TranscriptEntry::User {
                        step_index,
                        timestamp,
                        content: extracted,
                    });
                }
            }
            "PLANNER_RESPONSE" => {
                let has_thinking = obj
                    .get("thinking")
                    .and_then(Value::as_str)
                    .map(|t| !t.trim().is_empty())
                    .unwrap_or(false);
                let tool_calls = obj.get("tool_calls").and_then(Value::as_array);
                let content = obj
                    .get("content")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim();

                if has_thinking && content.is_empty() {
                    entries.push(TranscriptEntry::Thinking {
                        step_index,
                        timestamp: timestamp.clone(),
                    });
                }

                if let Some(calls) = tool_calls {
                    // Look ahead for following GENERIC tool output steps
                    for (offset, call) in calls.iter().enumerate() {
                        let name = call
                            .get("name")
                            .and_then(Value::as_str)
                            .unwrap_or("tool")
                            .to_string();
                        let args = call.get("args").cloned().unwrap_or(Value::Null);
                        let (verb, target, preview) = summarize_tool_call(&name, &args);

                        let next_output = lines
                            .get(idx + 1 + offset)
                            .filter(|n| n.get("type").and_then(Value::as_str) == Some("GENERIC"))
                            .and_then(|n| n.get("content").and_then(Value::as_str))
                            .map(|s| s.to_string());

                        entries.push(TranscriptEntry::Tool {
                            step_index,
                            timestamp: timestamp.clone(),
                            tool: TranscriptToolStep {
                                name: verb,
                                target,
                                preview,
                                args,
                                output: next_output,
                            },
                        });
                    }
                }

                if !content.is_empty() {
                    let input_tokens = obj.get("input_tokens").and_then(Value::as_u64).unwrap_or(0);
                    let output_tokens = obj
                        .get("output_tokens")
                        .and_then(Value::as_u64)
                        .unwrap_or(0);
                    entries.push(TranscriptEntry::Agent {
                        step_index,
                        timestamp,
                        content: content.to_string(),
                        input_tokens,
                        output_tokens,
                    });
                }
            }
            _ => {}
        }

        idx += 1;
    }

    Ok(entries)
}

fn extract_user_request_tag(raw: &str) -> String {
    if let Some(start_idx) = raw.find("<USER_REQUEST>") {
        let after = &raw[start_idx + "<USER_REQUEST>".len()..];
        if let Some(end_idx) = after.find("</USER_REQUEST>") {
            return after[..end_idx].trim().to_string();
        }
    }
    // Skip system wakeup messages
    if raw.contains("<SYSTEM_MESSAGE>") && !raw.contains("<USER_REQUEST>") {
        return String::new();
    }
    raw.trim().to_string()
}

fn unquote_str_arg(val: Option<&Value>) -> String {
    let Some(v) = val else {
        return String::new();
    };
    if let Some(s) = v.as_str() {
        let trimmed = s.trim();
        if trimmed.starts_with('"') && trimmed.ends_with('"') && trimmed.len() >= 2 {
            return serde_json::from_str::<String>(trimmed)
                .unwrap_or_else(|_| trimmed[1..trimmed.len() - 1].to_string());
        }
        return trimmed.to_string();
    }
    v.to_string()
}

fn summarize_tool_call(raw_name: &str, args: &Value) -> (String, String, Option<String>) {
    match raw_name {
        "read_file" | "view_file" => {
            let path = unquote_str_arg(args.get("Path").or_else(|| args.get("AbsolutePath")));
            let short = folder_basename(&path);
            ("Read".to_string(), short, None)
        }
        "write_file" | "write_to_file" => {
            let path = unquote_str_arg(args.get("Path").or_else(|| args.get("TargetFile")));
            let content = unquote_str_arg(args.get("Content").or_else(|| args.get("CodeContent")));
            let first_line = content
                .lines()
                .find(|l| !l.trim().is_empty())
                .map(|l| l.chars().take(110).collect::<String>());
            ("Write".to_string(), folder_basename(&path), first_line)
        }
        "edit_file" | "replace_file_content" | "multi_replace_file_content" => {
            let path = unquote_str_arg(args.get("Path").or_else(|| args.get("TargetFile")));
            ("Edit".to_string(), folder_basename(&path), None)
        }
        "run_command" => {
            let cmd = unquote_str_arg(args.get("CommandLine"));
            let short = cmd
                .lines()
                .next()
                .unwrap_or(&cmd)
                .chars()
                .take(72)
                .collect();
            ("Bash".to_string(), short, None)
        }
        other => (other.to_string(), String::new(), None),
    }
}
