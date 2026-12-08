use crate::agy::attachments::{
    file_uri_to_path, is_supported_image_path, save_base64_image, save_raw_image_bytes,
    stage_disk_image, ImageAttachment,
};
use crate::agy::auth::{open_sign_in_url, start_sign_in, AuthEvent, AuthState};
use crate::agy::config::SessionConfig;
use crate::agy::events::AgyEvent;
use crate::agy::process::{spawn_session, AppState};
use crate::agy::skills::{list_skills, SkillEntry};
use crate::agy::subcommands::execute_subcommand;
use crate::agy::workspaces::{
    discover_workspaces_and_sessions, read_conversation_transcript, TranscriptEntry,
    WorkspaceDiscoveryPayload,
};
use serde_json::Value;
use tauri::ipc::Channel;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn start_agy_session(
    config: SessionConfig,
    initial_prompt: Option<String>,
    on_event: Channel<AgyEvent>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    spawn_session(config, initial_prompt, on_event, state.inner())
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn send_agy_message(payload: Value, state: State<'_, AppState>) -> Result<(), String> {
    state
        .inner()
        .send_ndjson(&payload)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn stop_agy_session(state: State<'_, AppState>) -> Result<(), String> {
    state
        .inner()
        .stop_active_session()
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn run_agy_subcommand(args: Vec<String>) -> Result<String, String> {
    execute_subcommand(args)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn prepare_image_attachment(path: String) -> Result<ImageAttachment, String> {
    stage_disk_image(&path).await.map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn save_pasted_image(
    file_name: String,
    mime_type: String,
    data_base64: String,
) -> Result<ImageAttachment, String> {
    save_base64_image(&file_name, &mime_type, &data_base64)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn list_workspace_sessions() -> Result<WorkspaceDiscoveryPayload, String> {
    discover_workspaces_and_sessions()
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn load_session_transcript(
    conversation_id: String,
) -> Result<Vec<TranscriptEntry>, String> {
    read_conversation_transcript(&conversation_id)
        .await
        .map_err(|err| err.to_string())
}

/// Lists skills `agy` can expand as `/skill-name` for the given workspace.
#[tauri::command]
pub async fn list_slash_skills(workspace: Option<String>) -> Vec<SkillEntry> {
    list_skills(workspace).await
}

/// Starts `agy`'s sign-in flow; progress arrives on `on_event`.
#[tauri::command]
pub async fn agy_sign_in_start(
    state: State<'_, AuthState>,
    on_event: Channel<AuthEvent>,
) -> Result<(), String> {
    start_sign_in(state.inner().clone(), on_event)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn agy_sign_in_submit_code(
    state: State<'_, AuthState>,
    code: String,
) -> Result<(), String> {
    state.submit_code(&code).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn agy_sign_in_cancel(state: State<'_, AuthState>) -> Result<(), String> {
    state.cancel().await;
    Ok(())
}

#[tauri::command]
pub fn open_sign_in_page(url: String) -> Result<(), String> {
    open_sign_in_url(&url).map_err(|e| e.to_string())
}

enum ClipboardPayload {
    PngBytes(Vec<u8>),
    ImagePaths(Vec<String>),
    None,
}

/// Reads an image bitmap or copied image file URI directly from the Ubuntu GTK
/// Wayland/X11 system clipboard on the main GTK thread (bypassing WebKitGTK's
/// DOM paste limitation where `<textarea>` ignores non-text clipboard targets).
#[tauri::command]
pub async fn paste_clipboard_image(app: AppHandle) -> Result<Vec<ImageAttachment>, String> {
    #[cfg(target_os = "linux")]
    {
        let (tx, rx) = tokio::sync::oneshot::channel::<ClipboardPayload>();

        app.run_on_main_thread(move || {
            let clipboard = gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD);

            if clipboard.wait_is_image_available() {
                if let Some(pixbuf) = clipboard.wait_for_image() {
                    if let Ok(buf) = pixbuf.save_to_bufferv("png", &[]) {
                        let _ = tx.send(ClipboardPayload::PngBytes(buf));
                        return;
                    }
                }
            }

            if clipboard.wait_is_uris_available() {
                let uris = clipboard.wait_for_uris();
                let mut img_paths = Vec::new();
                for uri in uris {
                    if let Some(p) = file_uri_to_path(uri.as_str()) {
                        if is_supported_image_path(&p) {
                            img_paths.push(p);
                        }
                    }
                }
                if !img_paths.is_empty() {
                    let _ = tx.send(ClipboardPayload::ImagePaths(img_paths));
                    return;
                }
            }

            // Also check if plain text clipboard is a `file://` or absolute path to an image
            if let Some(text) = clipboard.wait_for_text() {
                let mut img_paths = Vec::new();
                for line in text.lines() {
                    let trimmed = line.trim();
                    if let Some(p) = file_uri_to_path(trimmed) {
                        if is_supported_image_path(&p) && std::path::Path::new(&p).is_file() {
                            img_paths.push(p);
                        }
                    } else if trimmed.starts_with('/')
                        && is_supported_image_path(trimmed)
                        && std::path::Path::new(trimmed).is_file()
                    {
                        img_paths.push(trimmed.to_string());
                    }
                }
                if !img_paths.is_empty() {
                    let _ = tx.send(ClipboardPayload::ImagePaths(img_paths));
                    return;
                }
            }

            let _ = tx.send(ClipboardPayload::None);
        })
        .map_err(|err| format!("Failed to access GTK main thread clipboard: {err}"))?;

        let payload = rx
            .await
            .map_err(|_| "Clipboard read channel closed unexpectedly".to_string())?;

        match payload {
            ClipboardPayload::PngBytes(bytes) => {
                let item = save_raw_image_bytes("pasted-screenshot.png", "image/png", &bytes)
                    .await
                    .map_err(|e| e.to_string())?;
                Ok(vec![item])
            }
            ClipboardPayload::ImagePaths(paths) => {
                let mut staged = Vec::with_capacity(paths.len());
                for p in paths {
                    let item = stage_disk_image(&p).await.map_err(|e| e.to_string())?;
                    staged.push(item);
                }
                Ok(staged)
            }
            ClipboardPayload::None => Ok(Vec::new()),
        }
    }

    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
        Ok(Vec::new())
    }
}

/// Writes plain text directly to the native GTK Wayland/X11 system clipboard so
/// Copy buttons always work reliably even when WebKitGTK restricts `navigator.clipboard`.
#[tauri::command]
pub async fn write_clipboard_text(text: String, app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        let (tx, rx) = tokio::sync::oneshot::channel::<()>();
        app.run_on_main_thread(move || {
            let clipboard = gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD);
            clipboard.set_text(&text);
            clipboard.store();
            let _ = tx.send(());
        })
        .map_err(|err| format!("Failed to access GTK clipboard: {err}"))?;

        let _ = rx.await;
        Ok(())
    }

    #[cfg(not(target_os = "linux"))]
    {
        let _ = (text, app);
        Ok(())
    }
}
