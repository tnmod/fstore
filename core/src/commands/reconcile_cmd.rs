use std::path::{Path, PathBuf};

use chrono::{Datelike, NaiveDate};
use tauri::State;

use crate::commands::AppState;
use crate::db::Database;
use crate::engine::{
    normalize_code, run_reconcile_core, run_validations, MasterInputRow, ReconcileInputs,
};
use crate::excel::{
    export_mode_a_append, export_mode_b_clean, extract_system_tasks_from_logs,
    preview_master_workbook, preview_rollover_month_wb, read_kiemke_file, read_kitchen_loss_file,
    read_master_sheet, read_nhap_file, read_sales_file, read_xuat_file, rollover_month_wb,
    ModeAExportRequest, ModeBExportRequest, XuatFileData,
};
use crate::models::{
    DraftPayload, ExportMode, ExportResult, FinalizeExportRequest, ReconciliationRequest,
    ReconciliationResult, ReconciliationSummary, RolloverMonthPreview, RolloverMonthRequest,
    RolloverMonthResult, SourceMode,
};

pub fn run_reconciliation_service(
    db: &Database,
    req: ReconciliationRequest,
) -> Result<ReconciliationResult, String> {
    let aliases = db.list_sku_aliases().map_err(|e| e.to_string())?;
    let exclusions = db.list_exclusion_rules(true).map_err(|e| e.to_string())?;
    let db_master = db.list_master_items(false).map_err(|e| e.to_string())?;
    let db_group_map: std::collections::HashMap<String, String> = db_master
        .iter()
        .map(|m| (normalize_code(&m.item_id), m.product_group.clone()))
        .collect();

    let mut prev_source_date: Option<String> = None;
    let mut date_gap_warning: Option<String> = None;

    let mut master_rows: Vec<MasterInputRow> = match req.source_mode {
        SourceMode::Excel => {
            let wb_path = req
                .master_workbook_path
                .as_deref()
                .ok_or_else(|| "Vui lòng chọn file Excel tổng tháng.".to_string())?;
            let preview =
                preview_master_workbook(Path::new(wb_path), req.master_sheet_name.as_deref())
                    .map_err(|e| e.to_string())?;
            let sheet = req
                .master_sheet_name
                .as_deref()
                .unwrap_or(&preview.selected_sheet);
            let prev_col = req
                .prev_block_start_col
                .or(preview.default_prev_block_col)
                .ok_or_else(|| {
                    "Không tìm thấy block ngày nguồn nào trong sheet tháng đã chọn.".to_string()
                })?;

            if let Some(blk) = preview.day_blocks.iter().find(|b| b.start_col == prev_col) {
                prev_source_date = blk.date.clone();
                if let (Some(ref pdate), Ok(rec_d)) = (
                    &blk.date,
                    NaiveDate::parse_from_str(&req.reconcile_date, "%Y-%m-%d"),
                ) {
                    if let Ok(prev_d) = NaiveDate::parse_from_str(pdate, "%Y-%m-%d") {
                        let gap = (rec_d - prev_d).num_days();
                        if gap <= 0 {
                            date_gap_warning = Some(format!(
                                "Cột tồn đầu trong file tổng tháng là ngày {} (cùng ngày hoặc sau ngày đối chiếu {}). Vui lòng kiểm tra lại bộ file ngày hoặc cột tồn đầu.",
                                prev_d.format("%d/%m/%Y"),
                                rec_d.format("%d/%m/%Y")
                            ));
                        } else if gap > 1 {
                            date_gap_warning = Some(format!(
                                "Cột tồn đầu trong file tổng tháng là ngày {} (cách {} ngày so với {}). Vui lòng kiểm tra kỹ trước khi chốt.",
                                prev_d.format("%d/%m/%Y"),
                                gap,
                                rec_d.format("%d/%m/%Y")
                            ));
                        }
                    }
                }
            }

            let sheet_rows = read_master_sheet(Path::new(wb_path), sheet, prev_col)
                .map_err(|e| e.to_string())?;
            sheet_rows
                .into_iter()
                .map(|r| {
                    let grp = db_group_map.get(&r.item_id).cloned();
                    MasterInputRow {
                        item_id: r.item_id,
                        item_name: r.item_name,
                        unit_id: r.unit_id,
                        product_group: grp,
                        prev_stock: r.prev_stock,
                        excel_row_index: Some(r.excel_row_index),
                        is_new_master_item: false,
                    }
                })
                .collect()
        }
        SourceMode::Sqlite => {
            let active_master = db.list_master_items(true).map_err(|e| e.to_string())?;
            if active_master.is_empty() {
                return Err(
                    "Danh mục Master trong SQLite đang trống. Hãy chọn Chế độ Excel (hoặc import đồng bộ Master trước)."
                        .to_string(),
                );
            }
            let prev_session = db
                .get_latest_finalized_before(&req.reconcile_date)
                .map_err(|e| e.to_string())?;
            let mut prev_stock_map = std::collections::HashMap::new();
            if let Some(prev) = prev_session {
                let pdate = prev.summary.reconcile_date.clone();
                prev_source_date = Some(pdate.clone());
                if let (Ok(rec_d), Ok(prev_d)) = (
                    NaiveDate::parse_from_str(&req.reconcile_date, "%Y-%m-%d"),
                    NaiveDate::parse_from_str(&pdate, "%Y-%m-%d"),
                ) {
                    let gap = (rec_d - prev_d).num_days();
                    if gap > 1 {
                        date_gap_warning = Some(format!(
                            "Phiên chốt gần nhất là ngày {} (cách {} ngày so với {}). Tồn trước đang lấy từ phiên đó — vui lòng kiểm tra kỹ.",
                            prev_d.format("%d/%m/%Y"),
                            gap,
                            rec_d.format("%d/%m/%Y")
                        ));
                    }
                }
                for l in prev.lines {
                    prev_stock_map.insert(normalize_code(&l.item_id), l.closing_final);
                }
            }
            active_master
                .into_iter()
                .map(|m| {
                    let code = normalize_code(&m.item_id);
                    let prev_stock = *prev_stock_map.get(&code).unwrap_or(&0.0);
                    MasterInputRow {
                        item_id: code,
                        item_name: m.item_name,
                        unit_id: m.unit_id,
                        product_group: Some(m.product_group),
                        prev_stock,
                        excel_row_index: None,
                        is_new_master_item: false,
                    }
                })
                .collect()
        }
    };

    // Append any new Master items added during Step 2 (V3 resolution)
    let existing_codes: std::collections::HashSet<String> =
        master_rows.iter().map(|m| m.item_id.clone()).collect();
    for item in &req.added_master_items {
        let code = normalize_code(&item.item_id);
        if !code.is_empty() && !existing_codes.contains(&code) {
            master_rows.push(MasterInputRow {
                item_id: code,
                item_name: item.item_name.trim().to_string(),
                unit_id: if item.unit_id.trim().is_empty() {
                    "CAI".to_string()
                } else {
                    item.unit_id.trim().to_uppercase()
                },
                product_group: item.product_group.clone(),
                prev_stock: 0.0,
                excel_row_index: None,
                is_new_master_item: true,
            });
        }
    }

    // Read all 4 daily input sources (supporting multiple Nhập / Xuất files)
    let mut nhap = Vec::new();
    for p in &req.nhap_paths {
        let rows = read_nhap_file(Path::new(p), None).map_err(|e| e.to_string())?;
        nhap.extend(rows);
    }

    let sales = match req.sales_path.as_deref() {
        Some(p) if !p.trim().is_empty() => {
            read_sales_file(Path::new(p), req.sales_sheet_name.as_deref())
                .map_err(|e| e.to_string())?
        }
        _ => Vec::new(),
    };

    let mut xuat = XuatFileData::default();
    for p in &req.xuat_paths {
        let data = read_xuat_file(Path::new(p), None).map_err(|e| e.to_string())?;
        xuat.goods_rows.extend(data.goods_rows);
        xuat.bom_product_rows.extend(data.bom_product_rows);
    }

    let mut kitchen_loss_vouchers = Vec::new();
    for p in &req.kitchen_loss_paths {
        let voucher = read_kitchen_loss_file(Path::new(p), None).map_err(|e| e.to_string())?;
        kitchen_loss_vouchers.push(voucher);
    }

    let kiemke = match req.kiemke_path.as_deref() {
        Some(p) if !p.trim().is_empty() => {
            read_kiemke_file(Path::new(p), None).map_err(|e| e.to_string())?
        }
        _ => Vec::new(),
    };

    let has_xuat_files = !req.xuat_paths.is_empty();
    let inputs = ReconcileInputs {
        master_rows,
        nhap,
        sales,
        xuat,
        kitchen_loss_vouchers,
        has_xuat_files,
        kiemke,
        aliases,
        exclusions,
        overrides: req.overrides,
    };

    let core = run_reconcile_core(&inputs);
    let val = run_validations(&inputs, &core);

    let total_items = core.rows.len();
    let matched_count = core.rows.iter().filter(|r| r.diff.abs() < 1e-6).count();
    let missing_count = core.rows.iter().filter(|r| r.diff > 1e-6).count();
    let surplus_count = core.rows.iter().filter(|r| r.diff < -1e-6).count();
    let discrepancy_count = missing_count + surplus_count;
    let overridden_count = core
        .rows
        .iter()
        .filter(|r| !r.overridden_fields.is_empty())
        .count();

    let summary = ReconciliationSummary {
        total_items,
        matched_count,
        discrepancy_count,
        missing_count,
        surplus_count,
        overridden_count,
        warning_count: val.warnings.len(),
        excluded_count: core.excluded_items.len(),
        prev_source_date,
        date_gap_warning,
    };

    Ok(ReconciliationResult {
        reconcile_date: req.reconcile_date,
        source_mode: req.source_mode,
        rows: core.rows,
        summary,
        warnings: val.warnings,
        pair_suggestions: val.pair_suggestions,
        excluded_items: core.excluded_items,
    })
}

fn extract_sheet_month(sheet_name: &str) -> Option<u32> {
    let up = sheet_name.trim().to_uppercase();
    if up.starts_with("THÁNG") || up.starts_with("THANG") {
        let digits: String = up.chars().filter(|c| c.is_ascii_digit()).collect();
        return digits.parse::<u32>().ok().filter(|m| (1..=12).contains(m));
    }
    None
}

pub fn finalize_and_export_service(
    db: &Database,
    req: FinalizeExportRequest,
) -> Result<ExportResult, String> {
    let opts = &req.export_options;
    let mut export_res = match opts.mode {
        ExportMode::ModeAAppend => {
            let src = opts
                .source_workbook_path
                .as_deref()
                .or(req.source_workbook_path.as_deref())
                .ok_or_else(|| "Thiếu đường dẫn file Excel gốc để xuất Chế độ A.".to_string())?;
            let rec_month = NaiveDate::parse_from_str(&req.reconcile_date, "%Y-%m-%d")
                .map(|d| d.month())
                .ok();
            let candidate = opts
                .source_sheet_name
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .or_else(|| req.source_sheet_name.as_deref().filter(|s| !s.trim().is_empty()))
                .map(|s| s.to_string());

            // Guard against cross-month carryover (e.g., Jan 1 reading prev stock from THÁNG 12):
            // never append a new month's day block into the previous month's sheet.
            let resolve_month_sheet = |month: u32| -> String {
                let target_vn = format!("THÁNG {month}");
                let target_ascii = format!("THANG {month}");
                if let Ok(preview) = preview_master_workbook(Path::new(src), None) {
                    if let Some(found) = preview.sheets.iter().find(|s| {
                        let up = s.trim().to_uppercase();
                        up == target_vn || up == target_ascii
                    }) {
                        return found.clone();
                    }
                }
                target_vn
            };

            let sheet = match (candidate, rec_month) {
                (Some(s), Some(m)) => match extract_sheet_month(&s) {
                    Some(sm) if sm != m => resolve_month_sheet(m),
                    _ => s,
                },
                (Some(s), None) => s,
                (None, Some(m)) => resolve_month_sheet(m),
                (None, None) => resolve_month_sheet(1),
            };

            let aliases = db.list_sku_aliases().map_err(|e| e.to_string())?;
            let note_sheet_key = rec_month
                .map(|m| format!("NOTE LỆCH THÁNG {m}"))
                .unwrap_or_else(|| "NOTE LỆCH".to_string());
            let prev_system_tasks = db
                .list_system_task_exports_for_date(&req.reconcile_date, &note_sheet_key)
                .map_err(|e| e.to_string())?;
            let current_system_tasks =
                extract_system_tasks_from_logs(&req.rows, &req.discrepancy_logs);

            let res = export_mode_a_append(&ModeAExportRequest {
                source_path: PathBuf::from(src),
                output_path: PathBuf::from(&opts.output_path),
                sheet_name: sheet,
                reconcile_date: req.reconcile_date.clone(),
                prev_date_label: opts.prev_date_label.clone(),
                existing_date_policy: opts.existing_date_policy,
                write_note_lech: opts.write_note_lech,
                allow_overwrite_source: opts.allow_overwrite_source,
                rows: req.rows.clone(),
                discrepancy_logs: req.discrepancy_logs.clone(),
                aliases,
                prev_system_tasks,
                current_system_tasks: current_system_tasks.clone(),
                include_kitchen_loss_in_monthly_export: opts
                    .include_kitchen_loss_in_monthly_export,
            })
            .map_err(|e| e.to_string())?;

            if opts.write_note_lech {
                db.replace_system_task_exports_for_date(
                    &req.reconcile_date,
                    &note_sheet_key,
                    &current_system_tasks,
                )
                .map_err(|e| e.to_string())?;
            }
            res
        }
        ExportMode::ModeBClean => export_mode_b_clean(&ModeBExportRequest {
            output_path: PathBuf::from(&opts.output_path),
            store_name: req.store_name.clone(),
            reconcile_date: req.reconcile_date.clone(),
            prev_date_label: opts.prev_date_label.clone(),
            write_note_lech: opts.write_note_lech,
            rows: req.rows.clone(),
            discrepancy_logs: req.discrepancy_logs.clone(),
        })
        .map_err(|e| e.to_string())?,
    };

    // Sync Master List from Mode A into SQLite automatically when finalizing
    let sync_master = req.source_mode == SourceMode::Excel;
    let session_id = db
        .finalize_session_atomic(
            &req.reconcile_date,
            &req.store_name,
            req.source_mode,
            req.source_workbook_path.as_deref(),
            req.source_sheet_name.as_deref(),
            opts.prev_date_label.as_deref(),
            Some(&export_res.output_path),
            &req.rows,
            &req.discrepancy_logs,
            sync_master,
        )
        .map_err(|e| e.to_string())?;

    export_res.session_id = Some(session_id);
    Ok(export_res)
}

#[tauri::command]
pub fn run_reconciliation(
    state: State<'_, AppState>,
    req: ReconciliationRequest,
) -> Result<ReconciliationResult, String> {
    run_reconciliation_service(&state.db, req)
}

#[tauri::command]
pub fn save_draft(state: State<'_, AppState>, draft: DraftPayload) -> Result<(), String> {
    state
        .db
        .save_draft_session(&draft)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn load_latest_draft(state: State<'_, AppState>) -> Result<Option<DraftPayload>, String> {
    state.db.load_latest_draft().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn finalize_and_export(
    state: State<'_, AppState>,
    req: FinalizeExportRequest,
) -> Result<ExportResult, String> {
    finalize_and_export_service(&state.db, req)
}

pub fn preview_rollover_month_service(
    path: String,
    source_sheet_name: Option<String>,
    target_month: Option<u32>,
    target_year: Option<i32>,
) -> Result<RolloverMonthPreview, String> {
    preview_rollover_month_wb(
        Path::new(&path),
        source_sheet_name.as_deref(),
        target_month,
        target_year,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn preview_rollover_month(
    path: String,
    source_sheet_name: Option<String>,
    target_month: Option<u32>,
    target_year: Option<i32>,
) -> Result<RolloverMonthPreview, String> {
    preview_rollover_month_service(path, source_sheet_name, target_month, target_year)
}

pub fn rollover_month_workbook_service(
    db: &Database,
    req: RolloverMonthRequest,
) -> Result<RolloverMonthResult, String> {
    let sqlite_data = if req.use_sqlite_closing {
        let target_first = format!("{:04}-{:02}-01", req.target_year, req.target_month);
        let prev = db
            .get_latest_finalized_before(&target_first)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| {
                "Chưa có phiên chốt nào trong dữ liệu đã lưu để chuyển tồn cuối kỳ.".to_string()
            })?;
        let map: std::collections::HashMap<String, f64> = prev
            .lines
            .into_iter()
            .map(|l| (normalize_code(&l.item_id), l.closing_final))
            .collect();
        Some((map, prev.summary.reconcile_date))
    } else {
        None
    };
    let sqlite_ref = sqlite_data
        .as_ref()
        .map(|(m, d)| (m, Some(d.as_str())));

    rollover_month_wb(
        Path::new(&req.source_workbook_path),
        Path::new(&req.output_path),
        req.source_sheet_name.as_deref(),
        req.target_month,
        req.target_year,
        req.allow_overwrite_source,
        sqlite_ref,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn rollover_month_workbook(
    state: State<'_, AppState>,
    req: RolloverMonthRequest,
) -> Result<RolloverMonthResult, String> {
    rollover_month_workbook_service(&state.db, req)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{DiscrepancyLogInput, ExistingDatePolicy, ExportOptions, ReconciliationRow};

    fn dummy_row(code: &str, name: &str, diff: f64) -> ReconciliationRow {
        ReconciliationRow {
            item_id: code.to_string(),
            item_name: name.to_string(),
            unit_id: "CAI".to_string(),
            product_group: "BREAD".to_string(),
            excel_row_index: None,
            is_new_master_item: true,
            prev_stock_raw: 0.0,
            prev_stock_final: 0.0,
            nhap_raw: 5.0,
            nhap_final: 5.0,
            ban_raw: 3.0,
            ban_final: 3.0,
            xuat_huy_raw: 0.0,
            xuat_huy_final: 0.0,
            xuat_huy_total_raw: 0.0,
            xuat_huy_kitchen_raw: 0.0,
            kitchen_loss_breakdown: Vec::new(),
            closing_raw: 2.0 - diff,
            closing_final: 2.0 - diff,
            diff,
            has_zero_price_rows: false,
            sales_line_count: 1,
            unit_price: Some(30000.0),
            alias_breakdown: Vec::new(),
            overridden_fields: Vec::new(),
            override_reason: None,
        }
    }

    #[test]
    fn test_finalize_mode_a_auto_upserts_master_to_sqlite() {
        let db = Database::open_in_memory().unwrap();
        let out = std::env::temp_dir().join("fstore_test_cmd_finalize.xlsx");
        let res = finalize_and_export_service(
            &db,
            FinalizeExportRequest {
                reconcile_date: "2026-12-28".to_string(),
                store_name: "fstore".to_string(),
                source_mode: SourceMode::Excel,
                source_workbook_path: None,
                source_sheet_name: None,
                rows: vec![dummy_row("VN102476", "MINI CHOCO BANANA ROLL CAKE", 0.0)],
                discrepancy_logs: Vec::new(),
                export_options: ExportOptions {
                    mode: ExportMode::ModeBClean,
                    output_path: out.to_string_lossy().to_string(),
                    source_workbook_path: None,
                    source_sheet_name: None,
                    existing_date_policy: ExistingDatePolicy::Overwrite,
                    write_note_lech: false,
                    allow_overwrite_source: false,
                    prev_date_label: None,
                    include_kitchen_loss_in_monthly_export: false,
                },
            },
        )
        .unwrap();
        assert!(res.session_id.is_some());
        let masters = db.list_master_items(true).unwrap();
        assert!(masters.iter().any(|m| m.item_id == "VN102476"));
        std::fs::remove_file(out).ok();
    }

    #[test]
    fn test_reopen_and_refinalize_replaces_logs_atomically() {
        let db = Database::open_in_memory().unwrap();
        let out = std::env::temp_dir().join("fstore_test_cmd_reopen.xlsx");
        let req = FinalizeExportRequest {
            reconcile_date: "2026-12-28".to_string(),
            store_name: "fstore".to_string(),
            source_mode: SourceMode::Sqlite,
            source_workbook_path: None,
            source_sheet_name: None,
            rows: vec![dummy_row("VN101346", "FRESH CREAM CASTELLA CAKE", 1.0)],
            discrepancy_logs: vec![DiscrepancyLogInput {
                item_id: "VN101346".to_string(),
                item_name: "FRESH CREAM CASTELLA CAKE".to_string(),
                diff_qty: 1.0,
                reason_type: "Hủy sót".to_string(),
                paired_item_id: None,
                note: "Lần 1".to_string(),
                resolution_status: Some("chưa xử lý".to_string()),
                push_to_system_tasks: true,
            }],
            export_options: ExportOptions {
                mode: ExportMode::ModeBClean,
                output_path: out.to_string_lossy().to_string(),
                source_workbook_path: None,
                source_sheet_name: None,
                existing_date_policy: ExistingDatePolicy::Overwrite,
                write_note_lech: true,
                allow_overwrite_source: false,
                prev_date_label: None,
                include_kitchen_loss_in_monthly_export: false,
            },
        };
        finalize_and_export_service(&db, req.clone()).unwrap();
        let _draft = db.reopen_finalized_as_draft("2026-12-28").unwrap();
        finalize_and_export_service(&db, req).unwrap();

        assert_eq!(db.count_sessions_for_date("2026-12-28", "FINALIZED").unwrap(), 1);
        assert_eq!(db.count_sessions_for_date("2026-12-28", "DRAFT").unwrap(), 0);
        assert_eq!(db.count_discrepancy_logs_for_date("2026-12-28").unwrap(), 1);
        std::fs::remove_file(out).ok();
    }

    #[test]
    fn test_prev_source_date_and_overridden_count_persist_across_reopen_and_reexport() {
        let db = Database::open_in_memory().unwrap();
        let out1 = std::env::temp_dir().join("fstore_test_prev_date_1.xlsx");
        let mut r = dummy_row("VN102416", "RED BEAN MOCHI MATCHA", 0.0);
        r.nhap_raw = 0.0;
        r.nhap_final = 4.0;
        r.closing_raw = 0.0;
        r.closing_final = 3.0;
        r.overridden_fields = vec!["nhap".to_string(), "closingStock".to_string()];
        r.override_reason = Some("Lỗi BOM xuất kho 48,000".to_string());

        let res = finalize_and_export_service(
            &db,
            FinalizeExportRequest {
                reconcile_date: "2026-12-25".to_string(),
                store_name: "fstore".to_string(),
                source_mode: SourceMode::Sqlite,
                source_workbook_path: None,
                source_sheet_name: None,
                rows: vec![r],
                discrepancy_logs: Vec::new(),
                export_options: ExportOptions {
                    mode: ExportMode::ModeBClean,
                    output_path: out1.to_string_lossy().to_string(),
                    source_workbook_path: None,
                    source_sheet_name: None,
                    existing_date_policy: ExistingDatePolicy::Overwrite,
                    write_note_lech: false,
                    allow_overwrite_source: false,
                    prev_date_label: Some("2026-12-23".to_string()),
                    include_kitchen_loss_in_monthly_export: false,
                },
            },
        )
        .unwrap();

        let list = db.list_finalized_sessions().unwrap();
        assert_eq!(list[0].prev_source_date.as_deref(), Some("2026-12-23"));
        assert_eq!(list[0].overridden_count, 1);

        let detail = db.get_session_detail(res.session_id.unwrap()).unwrap();
        assert_eq!(detail.summary.prev_source_date.as_deref(), Some("2026-12-23"));
        assert_eq!(detail.summary.overridden_count, 1);

        let draft = db.reopen_finalized_as_draft("2026-12-25").unwrap();
        assert_eq!(
            draft.result.as_ref().and_then(|x| x.summary.prev_source_date.as_deref()),
            Some("2026-12-23")
        );
        std::fs::remove_file(out1).ok();
    }

    #[test]
    fn test_finalize_sqlite_mode_persists_new_v3_master_item() {
        let db = Database::open_in_memory().unwrap();
        let out = std::env::temp_dir().join("fstore_test_cmd_sqlite_new_v3.xlsx");
        let mut new_row = dummy_row("VN102477", "MINI MATCHA ROLL CAKE", 0.0);
        new_row.is_new_master_item = true;
        let mut old_row = dummy_row("VN100001", "OLD ITEM NOT MARKED NEW", 0.0);
        old_row.is_new_master_item = false;

        finalize_and_export_service(
            &db,
            FinalizeExportRequest {
                reconcile_date: "2026-12-29".to_string(),
                store_name: "fstore".to_string(),
                source_mode: SourceMode::Sqlite,
                source_workbook_path: None,
                source_sheet_name: None,
                rows: vec![old_row, new_row],
                discrepancy_logs: Vec::new(),
                export_options: ExportOptions {
                    mode: ExportMode::ModeBClean,
                    output_path: out.to_string_lossy().to_string(),
                    source_workbook_path: None,
                    source_sheet_name: None,
                    existing_date_policy: ExistingDatePolicy::Overwrite,
                    write_note_lech: false,
                    allow_overwrite_source: false,
                    prev_date_label: None,
                    include_kitchen_loss_in_monthly_export: false,
                },
            },
        )
        .unwrap();

        let masters = db.list_master_items(true).unwrap();
        assert!(masters.iter().any(|m| m.item_id == "VN102477"));
        assert!(!masters.iter().any(|m| m.item_id == "VN100001"));
        std::fs::remove_file(out).ok();
    }

    #[test]
    fn test_mode_a_cross_month_refuses_writing_jan1_into_dec_sheet() {
        let db = Database::open_in_memory().unwrap();
        let src = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../example/output/PHIẾU CHÊNH LỆCH SP BÁN_DONE.xlsx");
        if !src.exists() {
            eprintln!("[CI skip] missing local fixture: {}", src.display());
            return;
        }
        let out = std::env::temp_dir().join("fstore_test_cross_month.xlsx");

        let res = finalize_and_export_service(
            &db,
            FinalizeExportRequest {
                reconcile_date: "2027-01-01".to_string(),
                store_name: "fstore".to_string(),
                source_mode: SourceMode::Excel,
                source_workbook_path: Some(src.to_string_lossy().to_string()),
                source_sheet_name: Some("THÁNG 12".to_string()),
                rows: vec![dummy_row("VN100036", "MEAT FLOSS BREAD", 0.0)],
                discrepancy_logs: Vec::new(),
                export_options: ExportOptions {
                    mode: ExportMode::ModeAAppend,
                    output_path: out.to_string_lossy().to_string(),
                    source_workbook_path: Some(src.to_string_lossy().to_string()),
                    source_sheet_name: Some("THÁNG 12".to_string()),
                    existing_date_policy: ExistingDatePolicy::AppendNew,
                    write_note_lech: false,
                    allow_overwrite_source: false,
                    prev_date_label: Some("2026-12-31".to_string()),
                    include_kitchen_loss_in_monthly_export: false,
                },
            },
        );
        assert!(res.is_err());
        let msg = res.unwrap_err();
        assert!(
            msg.contains("THÁNG 1"),
            "Expected missing THÁNG 1 error instead of writing into THÁNG 12, got: {msg}"
        );
        std::fs::remove_file(out).ok();
    }

    #[test]
    fn test_excel_mode_sets_date_gap_warning_when_prev_on_or_after_reconcile_date() {
        let db = Database::open_in_memory().unwrap();
        let src = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../example/input/26-12/PHIẾU CHÊNH LỆCH SP BÁN_truoc_26-12.xlsx");
        if !src.exists() {
            eprintln!("[CI skip] missing local fixture: {}", src.display());
            return;
        }
        let preview = preview_master_workbook(&src, Some("THÁNG 12")).unwrap();
        let last_block = preview.day_blocks.last().unwrap();
        assert_eq!(last_block.date.as_deref(), Some("2026-12-25"));

        // prev=2026-12-25 >= reconcile=2026-12-23 -> must warn!
        let res_rev = run_reconciliation_service(
            &db,
            ReconciliationRequest {
                reconcile_date: "2026-12-23".to_string(),
                source_mode: SourceMode::Excel,
                master_workbook_path: Some(src.to_string_lossy().to_string()),
                master_sheet_name: Some("THÁNG 12".to_string()),
                prev_block_start_col: Some(last_block.start_col),
                nhap_paths: Vec::new(),
                sales_path: None,
                sales_sheet_name: None,
                xuat_paths: Vec::new(),
                kitchen_loss_paths: Vec::new(),
                kiemke_path: None,
                overrides: std::collections::HashMap::new(),
                added_master_items: Vec::new(),
            },
        )
        .unwrap();
        assert!(
            res_rev
                .summary
                .date_gap_warning
                .as_deref()
                .unwrap_or("")
                .contains("25/12/2026"),
            "expected date_gap_warning mentioning 25/12/2026, got {:?}",
            res_rev.summary.date_gap_warning
        );

        // prev=2026-12-25 vs reconcile=2026-12-28 (gap=3 > 1) -> must warn!
        let res_gap = run_reconciliation_service(
            &db,
            ReconciliationRequest {
                reconcile_date: "2026-12-28".to_string(),
                source_mode: SourceMode::Excel,
                master_workbook_path: Some(src.to_string_lossy().to_string()),
                master_sheet_name: Some("THÁNG 12".to_string()),
                prev_block_start_col: Some(last_block.start_col),
                nhap_paths: Vec::new(),
                sales_path: None,
                sales_sheet_name: None,
                xuat_paths: Vec::new(),
                kitchen_loss_paths: Vec::new(),
                kiemke_path: None,
                overrides: std::collections::HashMap::new(),
                added_master_items: Vec::new(),
            },
        )
        .unwrap();
        assert!(
            res_gap
                .summary
                .date_gap_warning
                .as_deref()
                .unwrap_or("")
                .contains("cách 3 ngày"),
            "expected gap warning mentioning 'cách 3 ngày', got {:?}",
            res_gap.summary.date_gap_warning
        );
    }
}
