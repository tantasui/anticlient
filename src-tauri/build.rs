fn main() {
    let app_manifest = tauri_build::AppManifest::new().commands(&[
        "start_agy_session",
        "send_agy_message",
        "stop_agy_session",
        "run_agy_subcommand",
        "prepare_image_attachment",
        "save_pasted_image",
        "list_workspace_sessions",
        "load_session_transcript",
        "paste_clipboard_image",
        "write_clipboard_text",
        "list_slash_skills",
        "agy_sign_in_start",
        "agy_sign_in_submit_code",
        "agy_sign_in_cancel",
        "open_sign_in_page",
    ]);

    if let Err(error) =
        tauri_build::try_build(tauri_build::Attributes::new().app_manifest(app_manifest))
    {
        eprintln!("tauri-build failed: {error}");
        std::process::exit(1);
    }
}
