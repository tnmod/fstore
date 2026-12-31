use std::path::PathBuf;

use tauri::State;

use crate::commands::AppState;
use crate::excel::{export_mode_b_clean, ModeBExportRequest};
use crate::models::{
    DiscrepancyLogInput, DraftPayload, ExportResult, SessionDetail, SessionSummary,
};

#[tauri::command]
pub fn list_sessions(state: State<'_, AppState>) -> Result<Vec<SessionSummary>, String> {
    state
        .db
        .list_finalized_sessions()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_session_detail(
    state: State<'_, AppState>,
    session_id: i64,
) -> Result<SessionDetail, String> {
    state
        .db
        .get_session_detail(session_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn reopen_session_as_draft(
    state: State<'_, AppState>,
    reconcile_date: String,
) -> Result<DraftPayload, String> {
    state
        .db
        .reopen_finalized_as_draft(&reconcile_date)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn reexport_session(
    state: State<'_, AppState>,
    session_id: i64,
    output_path: String,
) -> Result<ExportResult, String> {
    let detail = state
        .db
        .get_session_detail(session_id)
        .map_err(|e| e.to_string())?;
    let logs: Vec<DiscrepancyLogInput> = detail
        .discrepancy_logs
        .into_iter()
        .map(|l| DiscrepancyLogInput {
            item_id: l.item_id,
            item_name: l.item_name,
            diff_qty: l.diff_qty,
            reason_type: l.reason_type,
            paired_item_id: l.paired_item_id,
            note: l.note,
            resolution_status: Some(l.resolution_status),
            push_to_system_tasks: l.push_to_system_tasks,
        })
        .collect();
    let mut res = export_mode_b_clean(&ModeBExportRequest {
        output_path: PathBuf::from(output_path),
        store_name: detail.summary.store_name,
        reconcile_date: detail.summary.reconcile_date,
        prev_date_label: detail.summary.prev_source_date.clone(),
        write_note_lech: true,
        rows: detail.lines,
        discrepancy_logs: logs,
    })
    .map_err(|e| e.to_string())?;
    res.session_id = Some(session_id);
    Ok(res)
}

#[tauri::command]
pub fn reveal_in_explorer(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let win_path = path.replace('/', "\\");
        std::process::Command::new("explorer")
            .arg(format!("/select,{win_path}"))
            .spawn()
            .map_err(|e| format!("Không thể mở thư mục: {e}"))?;
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = path;
        Ok(())
    }
}
