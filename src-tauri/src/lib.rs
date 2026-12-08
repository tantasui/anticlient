pub mod agy;
pub mod commands;

use agy::process::AppState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app_state = AppState::new();

    let build_result = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(app_state)
        .manage(agy::auth::AuthState::default())
        .invoke_handler(tauri::generate_handler![
            commands::start_agy_session,
            commands::send_agy_message,
            commands::stop_agy_session,
            commands::run_agy_subcommand,
            commands::prepare_image_attachment,
            commands::save_pasted_image,
            commands::list_workspace_sessions,
            commands::load_session_transcript,
            commands::paste_clipboard_image,
            commands::write_clipboard_text,
            commands::list_slash_skills,
            commands::agy_sign_in_start,
            commands::agy_sign_in_submit_code,
            commands::agy_sign_in_cancel,
            commands::open_sign_in_page,
        ])
        .build(tauri::generate_context!());

    let app = match build_result {
        Ok(app) => app,
        Err(error) => {
            eprintln!("Failed to initialize Tauri application: {error}");
            return;
        }
    };

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            let state = app_handle.state::<AppState>().inner().clone();
            let _ =
                tauri::async_runtime::block_on(async move { state.stop_active_session().await });
        }
    });
}
