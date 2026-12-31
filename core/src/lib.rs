pub mod commands;
pub mod db;
pub mod engine;
pub mod excel;
pub mod models;

use tauri::Manager;

use crate::commands::{config_cmd, history_cmd, import_cmd, reconcile_cmd, updater_cmd, AppState};
use crate::db::Database;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init());
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }
    builder
        .setup(|app| {
            let app_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data directory");
            let db_path = app_dir.join("fstore.db");
            let db = Database::open(&db_path).expect("failed to initialize SQLite database");
            app.manage(AppState { db });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            import_cmd::inspect_input_files,
            import_cmd::preview_master_workbook_cmd,
            reconcile_cmd::run_reconciliation,
            reconcile_cmd::save_draft,
            reconcile_cmd::load_latest_draft,
            reconcile_cmd::finalize_and_export,
            reconcile_cmd::preview_rollover_month,
            reconcile_cmd::rollover_month_workbook,
            config_cmd::list_master_items,
            config_cmd::upsert_master_item,
            config_cmd::delete_master_item,
            config_cmd::sync_master_from_workbook,
            config_cmd::list_sku_aliases,
            config_cmd::upsert_sku_alias,
            config_cmd::delete_sku_alias,
            config_cmd::list_exclusion_rules,
            config_cmd::upsert_exclusion_rule,
            config_cmd::bulk_upsert_exclusion_rules,
            config_cmd::delete_exclusion_rule,
            history_cmd::list_sessions,
            history_cmd::get_session_detail,
            history_cmd::reopen_session_as_draft,
            history_cmd::reexport_session,
            history_cmd::reveal_in_explorer,
            updater_cmd::list_app_releases,
            updater_cmd::install_app_release,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
