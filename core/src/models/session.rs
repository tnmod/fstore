use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use super::reconciliation::{
    NewMasterItemInput, OverrideInput, ReconciliationResult, ReconciliationRow, SourceMode,
};

fn default_true() -> bool {
    true
}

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
    #[serde(default = "default_true")]
    pub push_to_system_tasks: bool,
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
    #[serde(default = "default_true")]
    pub push_to_system_tasks: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SystemTaskEntry {
    pub sell_sku: String,
    pub sell_name: String,
    pub press_sku: String,
    pub press_name: String,
    pub qty: f64,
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
    #[serde(default)]
    pub include_kitchen_loss_in_monthly_export: bool,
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
    #[serde(default)]
    pub kitchen_loss_sheet_name: Option<String>,
    #[serde(default)]
    pub kitchen_loss_rows_written: usize,
    #[serde(default)]
    pub kitchen_loss_new_rows_added: usize,
    #[serde(default)]
    pub system_tasks_written: usize,
    #[serde(default)]
    pub monthly_summary_rows_updated: usize,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RolloverMonthPreview {
    pub source_sheet_name: String,
    pub source_month: u32,
    pub source_year: i32,
    pub target_month: u32,
    pub target_year: i32,
    pub target_sheet_name: String,
    pub target_note_sheet_name: String,
    pub target_kitchen_sheet_name: String,
    pub closing_source_date: Option<String>,
    pub sku_count: usize,
    pub already_exists: bool,
    pub existing_sheets: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RolloverMonthRequest {
    pub source_workbook_path: String,
    pub output_path: String,
    pub source_sheet_name: Option<String>,
    pub target_month: u32,
    pub target_year: i32,
    pub allow_overwrite_source: bool,
    #[serde(default)]
    pub use_sqlite_closing: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RolloverMonthResult {
    pub output_path: String,
    pub target_sheet_name: String,
    pub target_note_sheet_name: String,
    pub target_kitchen_sheet_name: String,
    pub sku_count: usize,
    pub closing_source_date: Option<String>,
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
