use std::collections::HashMap;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum InputFileType {
    MasterWorkbook,
    NhapKho,
    SalesPos,
    XuatHuy,
    KitchenLoss,
    KiemKe,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInspectResult {
    pub path: String,
    pub file_name: String,
    pub detected_file_type: InputFileType,
    pub expected_file_type: Option<InputFileType>,
    pub type_mismatch: bool,
    pub sheets: Vec<String>,
    pub selected_sheet: Option<String>,
    pub detected_date: Option<String>, // YYYY-MM-DD
    pub row_count: usize,
    pub warning: Option<String>,
    #[serde(default)]
    pub voucher_code: Option<String>,
    #[serde(default)]
    pub voucher_reason: Option<String>,
    #[serde(default)]
    pub voucher_status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DayBlockInfo {
    /// 1-indexed Excel column of the block's first column (e.g. 10 for J, 178 for FV).
    pub start_col: u32,
    /// Human-readable range like "FV:GA".
    pub col_range: String,
    /// Parsed YYYY-MM-DD date from Row 2 col+1 (preferred) or Row 1 fallback.
    pub date: Option<String>,
    /// Parsed previous-day label from Row 2 col+0.
    pub prev_date: Option<String>,
    /// Display label combining date and column range.
    pub label: String,
    /// True when more than one block resolves to the same date.
    pub is_duplicate_date: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MasterWorkbookPreview {
    pub path: String,
    pub sheets: Vec<String>,
    pub month_sheets: Vec<String>,
    pub selected_sheet: String,
    pub day_blocks: Vec<DayBlockInfo>,
    pub default_prev_block_col: Option<u32>,
    pub master_item_count: usize,
    pub trailing_note_columns: Vec<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SourceMode {
    Excel,
    Sqlite,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverrideInput {
    pub prev_stock: Option<f64>,
    pub nhap: Option<f64>,
    pub ban: Option<f64>,
    pub xuat_huy: Option<f64>,
    pub closing_stock: Option<f64>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AliasContribution {
    pub source_code: String,
    pub source_name: String,
    pub source: String, // "NHAP" | "SALES" | "XUAT" | "KITCHEN_LOSS" | "KIEMKE"
    pub quantity: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KitchenLossContribution {
    pub voucher_code: String,
    pub reason: String,
    pub quantity: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewMasterItemInput {
    pub item_id: String,
    pub item_name: String,
    pub unit_id: String,
    pub product_group: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReconciliationRequest {
    pub reconcile_date: String, // YYYY-MM-DD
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
    #[serde(default)]
    pub added_master_items: Vec<NewMasterItemInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReconciliationRow {
    pub item_id: String,
    pub item_name: String,
    pub unit_id: String,
    pub product_group: String,
    pub excel_row_index: Option<u32>,
    pub is_new_master_item: bool,

    pub prev_stock_raw: f64,
    pub prev_stock_final: f64,
    pub nhap_raw: f64,
    pub nhap_final: f64,
    pub ban_raw: f64,
    pub ban_final: f64,
    pub xuat_huy_raw: f64,
    pub xuat_huy_final: f64,
    #[serde(default)]
    pub xuat_huy_total_raw: f64,
    #[serde(default)]
    pub xuat_huy_kitchen_raw: f64,
    #[serde(default)]
    pub kitchen_loss_breakdown: Vec<KitchenLossContribution>,
    pub closing_raw: f64,
    pub closing_final: f64,
    pub diff: f64,

    pub has_zero_price_rows: bool,
    pub sales_line_count: usize,
    pub unit_price: Option<f64>,
    pub alias_breakdown: Vec<AliasContribution>,
    pub overridden_fields: Vec<String>,
    pub override_reason: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum WarningKind {
    DecimalQuantity,
    BomAnomaly,
    DuplicateInventoryRow,
    MissingFromInventory,
    NameCodeMismatch,
    AliasSuggestion,
    NewProductSku,
    MissingExportReportForKitchenLoss,
    KitchenLossExceedsExport,
    NonKitchenWasteVoucher,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ValidationWarning {
    pub id: String,
    pub kind: WarningKind,
    pub severity: String, // "ERROR" | "WARN" | "INFO"
    pub item_id: String,
    pub item_name: String,
    pub source: String, // "NHAP" | "SALES" | "XUAT" | "KIEMKE"
    pub message: String,
    pub quantity: Option<f64>,
    pub unit_id: Option<String>,
    pub master_name: Option<String>,
    pub file_name_value: Option<String>,
    pub suggested_master_code: Option<String>,
    pub suggested_master_name: Option<String>,
    pub similarity: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MiskeyPairSuggestion {
    pub pos_item_id: String,
    pub pos_item_name: String,
    pub pos_diff: f64,
    pub neg_item_id: String,
    pub neg_item_name: String,
    pub neg_diff: f64,
    pub product_group: String,
    pub score: f64,
    pub reason_hint: String,
    pub is_exact_offset: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExcludedItem {
    pub item_id: String,
    pub item_name: String,
    pub source: String,
    pub quantity: f64,
    pub matched_rule: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReconciliationSummary {
    pub total_items: usize,
    pub matched_count: usize,
    pub discrepancy_count: usize,
    pub missing_count: usize, // diff > 0
    pub surplus_count: usize, // diff < 0
    pub overridden_count: usize,
    pub warning_count: usize,
    pub excluded_count: usize,
    pub prev_source_date: Option<String>,
    pub date_gap_warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReconciliationResult {
    pub reconcile_date: String,
    pub source_mode: SourceMode,
    pub rows: Vec<ReconciliationRow>,
    pub summary: ReconciliationSummary,
    pub warnings: Vec<ValidationWarning>,
    pub pair_suggestions: Vec<MiskeyPairSuggestion>,
    pub excluded_items: Vec<ExcludedItem>,
}
