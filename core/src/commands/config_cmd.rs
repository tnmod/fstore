use std::path::Path;

use tauri::State;

use crate::commands::AppState;
use crate::engine::infer_product_group;
use crate::excel::{preview_master_workbook, read_master_sheet};
use crate::models::{ExclusionRule, MasterItem, SkuAlias};

#[tauri::command]
pub fn list_master_items(
    state: State<'_, AppState>,
    active_only: Option<bool>,
) -> Result<Vec<MasterItem>, String> {
    state
        .db
        .list_master_items(active_only.unwrap_or(false))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn upsert_master_item(
    state: State<'_, AppState>,
    item: MasterItem,
) -> Result<MasterItem, String> {
    state.db.upsert_master_item(&item).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_master_item(state: State<'_, AppState>, item_id: String) -> Result<(), String> {
    state
        .db
        .delete_master_item(&item_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn sync_master_from_workbook(
    state: State<'_, AppState>,
    path: String,
    sheet_name: Option<String>,
) -> Result<usize, String> {
    let preview = preview_master_workbook(Path::new(&path), sheet_name.as_deref())
        .map_err(|e| e.to_string())?;
    let col = preview.default_prev_block_col.unwrap_or(10);
    let rows = read_master_sheet(Path::new(&path), &preview.selected_sheet, col)
        .map_err(|e| e.to_string())?;
    let items: Vec<MasterItem> = rows
        .into_iter()
        .enumerate()
        .map(|(idx, r)| MasterItem {
            id: None,
            item_id: r.item_id,
            product_group: infer_product_group(&r.item_name, None),
            item_name: r.item_name,
            unit_id: r.unit_id,
            sort_order: idx as i32,
            is_active: true,
            updated_at: None,
        })
        .collect();
    state
        .db
        .bulk_upsert_master_items(&items)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_sku_aliases(state: State<'_, AppState>) -> Result<Vec<SkuAlias>, String> {
    state.db.list_sku_aliases().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn upsert_sku_alias(state: State<'_, AppState>, alias: SkuAlias) -> Result<SkuAlias, String> {
    state.db.upsert_sku_alias(&alias).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_sku_alias(state: State<'_, AppState>, source_code: String) -> Result<(), String> {
    state
        .db
        .delete_sku_alias(&source_code)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_exclusion_rules(
    state: State<'_, AppState>,
    active_only: Option<bool>,
) -> Result<Vec<ExclusionRule>, String> {
    state
        .db
        .list_exclusion_rules(active_only.unwrap_or(false))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn upsert_exclusion_rule(
    state: State<'_, AppState>,
    rule: ExclusionRule,
) -> Result<ExclusionRule, String> {
    state
        .db
        .upsert_exclusion_rule(&rule)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn bulk_upsert_exclusion_rules(
    state: State<'_, AppState>,
    rules: Vec<ExclusionRule>,
) -> Result<usize, String> {
    state
        .db
        .bulk_upsert_exclusion_rules(&rules)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_exclusion_rule(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    state
        .db
        .delete_exclusion_rule(id)
        .map_err(|e| e.to_string())
}
