use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use super::reconciliation::{
    NewMasterItemInput, OverrideInput, ReconciliationResult, ReconciliationRow, SourceMode,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscrepancyLogInput {
    pub item_id: String,
    pub item_name: String,
    pub diff_qty: f64,
    pub reason_type: String,
    pub paired_item_id: Option<String>,
    pub note: String,
    pub resolution_status: Option<String>, // default "chưa xử lý" / "OPEN"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscrepancyLogRecord {
    pub id: i64,
    pub session_id: i64,
    pub reconcile_date: String,
    pub item_id: String,
    pub item_name: String,
    pub diff_qty: f64,
    pub reason_type: String,
    pub paired_item_id: Option<String>,
    pub note: String,
    pub resolution_status: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftPayload {
    pub reconcile_date: String,
    pub store_name: String,
    pub source_mode: SourceMode,
    pub master_workbook_path: Option<String>,
    pub master_sheet_name: Option<String>,
    pub prev_block_start_col: Option<u32>,
    pub nhap_paths: Vec<String>,
    pub sales_path: Option<String>,
    pub sales_sheet_name: Option<String>,
    pub xuat_paths: Vec<String>,
    #[serde(default)]
    pub kitchen_loss_paths: Vec<String>,
    pub kiemke_path: Option<String>,
    pub overrides: HashMap<String, OverrideInput>,
    pub discrepancy_notes: HashMap<String, DiscrepancyLogInput>,
    #[serde(default)]
    pub added_master_items: Vec<NewMasterItemInput>,
    pub result: Option<ReconciliationResult>,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ExportMode {
    ModeAAppend,
    ModeBClean,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ExistingDatePolicy {
    Overwrite,
    AppendNew,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportOptions {
    pub mode: ExportMode,
    pub output_path: String,
    pub source_workbook_path: Option<String>,
    pub source_sheet_name: Option<String>,
    pub existing_date_policy: ExistingDatePolicy,
    pub write_note_lech: bool,
    pub allow_overwrite_source: bool,
    pub prev_date_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FinalizeExportRequest {
    pub reconcile_date: String,
    pub store_name: String,
    pub source_mode: SourceMode,
    pub source_workbook_path: Option<String>,
    pub source_sheet_name: Option<String>,
    pub rows: Vec<ReconciliationRow>,
    pub discrepancy_logs: Vec<DiscrepancyLogInput>,
    pub export_options: ExportOptions,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub session_id: Option<i64>,
    pub output_path: String,
    pub sheet_name: String,
    pub written_col_range: String,
    pub note_rows_written: usize,
    pub new_master_rows_added: usize,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummary {
    pub id: i64,
    pub reconcile_date: String,
    pub store_name: String,
    pub source_mode: SourceMode,
    pub source_workbook_path: Option<String>,
    pub source_sheet_name: Option<String>,
    pub output_excel_path: Option<String>,
    pub total_items: usize,
    pub matched_count: usize,
    pub discrepancy_count: usize,
    #[serde(default)]
    pub prev_source_date: Option<String>,
    #[serde(default)]
    pub overridden_count: usize,
    pub status: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionDetail {
    pub summary: SessionSummary,
    pub lines: Vec<ReconciliationRow>,
    pub discrepancy_logs: Vec<DiscrepancyLogRecord>,
    pub is_latest_finalized: bool,
}
