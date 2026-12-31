use std::collections::HashMap;
use std::path::PathBuf;

use calamine::{open_workbook, Reader, Xlsx};
use fstore_lib::db::Database;
use fstore_lib::engine::{
    run_reconcile_core, run_validations, MasterInputRow, ReconcileInputs,
};
use fstore_lib::excel::{
    export_mode_a_append, export_mode_b_clean, preserve_external_links, preview_master_workbook,
    read_kiemke_file, read_master_sheet, read_nhap_file, read_sales_file, read_xuat_file,
    ModeAExportRequest, ModeBExportRequest,
};
use fstore_lib::models::{DiscrepancyLogInput, ExistingDatePolicy, OverrideInput, WarningKind};

fn example_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../example")
}

/// Builds a Dec-27 fixture workbook by stripping the 28/12 block (FV:GA, cols 178..=183)
/// from the real `_DONE` workbook, while preserving externalLinks cleanly.
fn build_dec27_fixture(src_done: &PathBuf, dst_dec27: &PathBuf) {
    let mut book = umya_spreadsheet::reader::xlsx::read(src_done).unwrap();
    {
        let ws = book.sheet_by_name_mut("THÁNG 12").unwrap();
        // Remove 28/12 merges (FV1:GA1, FW2:GA2) before removing columns
        let keep_merges: Vec<String> = ws
            .merge_cells()
            .iter()
            .map(|m| m.range())
            .filter(|r| !r.starts_with("FV") && !r.starts_with("FW"))
            .collect();
        ws.merge_cells_mut().clear();
        for rng in keep_merges {
            ws.add_merge_cells(rng);
        }
        ws.remove_column("FV", 6);
    }
    if let Some(parent) = dst_dec27.parent() {
        std::fs::create_dir_all(parent).unwrap();
    }
    umya_spreadsheet::writer::xlsx::write(&book, dst_dec27).unwrap();
    preserve_external_links(src_done, dst_dec27).unwrap();
}

#[test]
fn test_dec28_full_reconciliation_parity_142_items() {
    let ex = example_dir();
    let done_path = ex.join("output/PHIẾU CHÊNH LỆCH SP BÁN_DONE.xlsx");
    if !done_path.exists() {
        eprintln!("[CI skip] missing local fixture: {}", done_path.display());
        return;
    }
    let dec27_fixture = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/fixture_dec27.xlsx");
    build_dec27_fixture(&done_path, &dec27_fixture);

    // 1. Preview Dec 27 fixture and verify rightmost block is 27/12 (FP:FU)
    let preview = preview_master_workbook(&dec27_fixture, Some("THÁNG 12")).unwrap();
    let last_block = preview.day_blocks.last().unwrap();
    assert_eq!(last_block.col_range, "FP:FU");
    assert_eq!(last_block.date.as_deref(), Some("2026-12-27"));

    // 2. Read Master + 4 input files
    let master_sheet_rows =
        read_master_sheet(&dec27_fixture, "THÁNG 12", last_block.start_col).unwrap();
    assert_eq!(master_sheet_rows.len(), 142);

    let nhap = read_nhap_file(
        &ex.join("input/28-12/BAO_CAO_TONG_HOP_NHAP_KHO_THEO_SAN_PHAM_(28_12_2026-28_12_2026).xlsx"),
        None,
    )
    .unwrap();
    let sales = read_sales_file(&ex.join("input/28-12/accounting_general_item--28_12_26.xlsx"), None)
        .unwrap();
    let xuat = read_xuat_file(
        &ex.join("input/28-12/BAO_CAO_TONG_HOP_XUAT_KHO_THEO_SAN_PHAM_(28_12_2026-28_12_2026).xlsx"),
        None,
    )
    .unwrap();
    let kiemke = read_kiemke_file(&ex.join("input/28-12/FILE_NHAP_MAU_KIEM_KE_DAILY.xlsx"), None).unwrap();

    let db = Database::open_in_memory().unwrap();
    let default_aliases = db.list_sku_aliases().unwrap();
    let default_exclusions = db.list_exclusion_rules(true).unwrap();

    let master_rows: Vec<MasterInputRow> = master_sheet_rows
        .into_iter()
        .map(|m| MasterInputRow {
            item_id: m.item_id,
            item_name: m.item_name,
            unit_id: m.unit_id,
            product_group: None,
            prev_stock: m.prev_stock,
            excel_row_index: Some(m.excel_row_index),
            is_new_master_item: false,
        })
        .collect();

    // 3. First check WITHOUT VN102159 alias -> V3 must suggest VN102159 -> VN201074
    let inputs_no_alias = ReconcileInputs {
        master_rows: master_rows.clone(),
        nhap: nhap.clone(),
        sales: sales.clone(),
        xuat: xuat.clone(),
        kitchen_loss_vouchers: Vec::new(),
        has_xuat_files: true,
        kiemke: kiemke.clone(),
        aliases: Vec::new(),
        exclusions: default_exclusions.clone(),
        overrides: HashMap::new(),
    };
    let core_no_alias = run_reconcile_core(&inputs_no_alias);
    let val_no_alias = run_validations(&inputs_no_alias, &core_no_alias);
    let alias_sug = val_no_alias
        .warnings
        .iter()
        .find(|w| w.kind == WarningKind::AliasSuggestion && w.item_id == "VN102159")
        .expect("Expected AliasSuggestion for VN102159 when alias is disabled");
    assert_eq!(alias_sug.suggested_master_code.as_deref(), Some("VN201074"));

    // Assert 0 false NewProductSku warnings (all 25 Nhập NVL/CK incl. MY5*, VN201*, 17 Xuất NVL, 32 Drinks/B2B/Merch excluded)
    let false_new: Vec<_> = val_no_alias
        .warnings
        .iter()
        .filter(|w| w.kind == WarningKind::NewProductSku)
        .collect();
    assert!(
        false_new.is_empty(),
        "Expected 0 false NewProductSku warnings, got: {false_new:?}"
    );

    // 4. Now WITH default aliases and NO overrides -> catches BOM anomaly VN102416 (48,000)
    let inputs_raw = ReconcileInputs {
        master_rows: master_rows.clone(),
        nhap: nhap.clone(),
        sales: sales.clone(),
        xuat: xuat.clone(),
        kitchen_loss_vouchers: Vec::new(),
        has_xuat_files: true,
        kiemke: kiemke.clone(),
        aliases: default_aliases.clone(),
        exclusions: default_exclusions.clone(),
        overrides: HashMap::new(),
    };
    let core_raw = run_reconcile_core(&inputs_raw);
    let val_raw = run_validations(&inputs_raw, &core_raw);
    assert!(
        val_raw
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::BomAnomaly && w.item_id == "VN102416"),
        "Expected BomAnomaly for VN102416"
    );

    // Verify zero-price sales aggregation (VN100036=9, VN100228=13, VN101823=15)
    let find_row = |code: &str| core_raw.rows.iter().find(|r| r.item_id == code).unwrap();
    assert_eq!(find_row("VN100036").ban_final, 9.0);
    assert_eq!(find_row("VN100228").ban_final, 13.0);
    assert_eq!(find_row("VN101823").ban_final, 15.0);
    assert_eq!(find_row("VN201074").ban_final, 1.0);
    assert_eq!(find_row("VN201074").diff, 0.0);
    assert_eq!(find_row("VN102378").diff, 0.0);

    // 5. Apply documented manual overrides for VN102416 (nhap=4, closing=3) & VN101346 (xuat_huy=1)
    let mut overrides = HashMap::new();
    overrides.insert(
        "VN102416".to_string(),
        OverrideInput {
            prev_stock: None,
            nhap: Some(4.0),
            ban: None,
            xuat_huy: None,
            closing_stock: Some(3.0),
            reason: Some("Lỗi BOM xuất kho 48,000 — nhập lại theo phiếu thực tế".to_string()),
        },
    );
    overrides.insert(
        "VN101346".to_string(),
        OverrideInput {
            prev_stock: None,
            nhap: None,
            ban: None,
            xuat_huy: Some(1.0),
            closing_stock: None,
            reason: Some("Xuất hủy bổ sung theo phiếu giấy".to_string()),
        },
    );
    let inputs_final = ReconcileInputs {
        overrides,
        ..inputs_raw
    };
    let core_final = run_reconcile_core(&inputs_final);

    // Verify 142/142 items achieve diff == 0!
    let non_zero: Vec<_> = core_final
        .rows
        .iter()
        .filter(|r| r.diff.abs() > 1e-6)
        .collect();
    assert!(
        non_zero.is_empty(),
        "Expected 142/142 zero diff, got {} mismatches: {:?}",
        non_zero.len(),
        non_zero
    );

    // 6. Export Mode A back to FV:GA before trailing column GB (which is preserved!)
    let out_a = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/dec28_integration_out.xlsx");
    let exp_res = export_mode_a_append(&ModeAExportRequest {
        source_path: dec27_fixture.clone(),
        output_path: out_a.clone(),
        sheet_name: "THÁNG 12".to_string(),
        reconcile_date: "2026-12-28".to_string(),
        prev_date_label: Some("2026-12-27".to_string()),
        existing_date_policy: ExistingDatePolicy::Overwrite,
        write_note_lech: true,
        allow_overwrite_source: false,
        rows: core_final.rows.clone(),
        discrepancy_logs: Vec::new(),
        aliases: Vec::new(),
        prev_system_tasks: Vec::new(),
        current_system_tasks: Vec::new(),
        include_kitchen_loss_in_monthly_export: false,
    })
    .unwrap();
    assert_eq!(exp_res.written_col_range, "FV:GA");

    // Verify with calamine
    let mut wb: Xlsx<_> = open_workbook(&out_a).unwrap();
    let formulas = wb.worksheet_formula("THÁNG 12").unwrap();
    assert_eq!(
        formulas.get_value((4, 182)).map(|s| s.as_str()),
        Some("FV5+FW5-FX5-FY5-FZ5")
    );

    // 7. Test NOTE LỆCH flat row idempotency (re-exporting same date replaces old rows instead of duplicating)
    let mut rows_with_disc = core_final.rows.clone();
    rows_with_disc[0].closing_final -= 1.0;
    rows_with_disc[0].diff = 1.0;
    rows_with_disc[1].closing_final += 1.0;
    rows_with_disc[1].diff = -1.0;
    let logs = vec![
        DiscrepancyLogInput {
            item_id: rows_with_disc[0].item_id.clone(),
            item_name: rows_with_disc[0].item_name.clone(),
            diff_qty: 1.0,
            reason_type: "Bấm nhầm".to_string(),
            paired_item_id: Some(rows_with_disc[1].item_id.clone()),
            note: "Bấm nhầm với món kế tiếp".to_string(),
            resolution_status: Some("chưa xử lý".to_string()),
            push_to_system_tasks: true,
        },
        DiscrepancyLogInput {
            item_id: rows_with_disc[1].item_id.clone(),
            item_name: rows_with_disc[1].item_name.clone(),
            diff_qty: -1.0,
            reason_type: "Bấm nhầm".to_string(),
            paired_item_id: Some(rows_with_disc[0].item_id.clone()),
            note: "Bấm nhầm với món trên".to_string(),
            resolution_status: Some("chưa xử lý".to_string()),
            push_to_system_tasks: true,
        },
    ];
    let out_note_1 =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/dec28_note_test_1.xlsx");
    let out_note_2 =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/dec28_note_test_2.xlsx");
    let r1 = export_mode_a_append(&ModeAExportRequest {
        source_path: dec27_fixture.clone(),
        output_path: out_note_1.clone(),
        sheet_name: "THÁNG 12".to_string(),
        reconcile_date: "2026-12-28".to_string(),
        prev_date_label: Some("2026-12-27".to_string()),
        existing_date_policy: ExistingDatePolicy::Overwrite,
        write_note_lech: true,
        allow_overwrite_source: false,
        rows: rows_with_disc.clone(),
        discrepancy_logs: logs.clone(),
        aliases: Vec::new(),
        prev_system_tasks: Vec::new(),
        current_system_tasks: Vec::new(),
        include_kitchen_loss_in_monthly_export: false,
    })
    .unwrap();
    assert_eq!(r1.note_rows_written, 2);

    let r2 = export_mode_a_append(&ModeAExportRequest {
        source_path: out_note_1.clone(),
        output_path: out_note_2.clone(),
        sheet_name: "THÁNG 12".to_string(),
        reconcile_date: "2026-12-28".to_string(),
        prev_date_label: Some("2026-12-27".to_string()),
        existing_date_policy: ExistingDatePolicy::Overwrite,
        write_note_lech: true,
        allow_overwrite_source: false,
        rows: rows_with_disc,
        discrepancy_logs: logs,
        aliases: Vec::new(),
        prev_system_tasks: Vec::new(),
        current_system_tasks: Vec::new(),
        include_kitchen_loss_in_monthly_export: false,
    })
    .unwrap();
    assert_eq!(r2.note_rows_written, 2);

    let mut wb_n: Xlsx<_> = open_workbook(&out_note_2).unwrap();
    let note_rng = wb_n.worksheet_range("NOTE LỆCH THÁNG 12").unwrap();
    let dec28_rows = (0..note_rng.height())
        .filter(|&ri| {
            note_rng
                .get_value((ri as u32, 0))
                .map(|d| d.to_string().trim() == "28/12/2026")
                .unwrap_or(false)
        })
        .count();
    assert_eq!(
        dec28_rows, 2,
        "Expected idempotent replacement of 28/12 flat NOTE LỆCH rows (not 4!)"
    );
    // H1 side-table untouched
    assert_eq!(
        note_rng
            .get_value((0, 7))
            .map(|d| d.to_string())
            .unwrap_or_default()
            .trim(),
        "NHIỆM VỤ HỆ THỐNG"
    );

    // 7b. Re-exporting when all discrepancies are fixed MUST clear stale NOTE LỆCH rows for that date
    let out_note_3 =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/dec28_note_test_3.xlsx");
    let r3 = export_mode_a_append(&ModeAExportRequest {
        source_path: out_note_2.clone(),
        output_path: out_note_3.clone(),
        sheet_name: "THÁNG 12".to_string(),
        reconcile_date: "2026-12-28".to_string(),
        prev_date_label: Some("2026-12-27".to_string()),
        existing_date_policy: ExistingDatePolicy::Overwrite,
        write_note_lech: true,
        allow_overwrite_source: false,
        rows: core_final.rows.clone(),
        discrepancy_logs: Vec::new(),
        aliases: Vec::new(),
        prev_system_tasks: Vec::new(),
        current_system_tasks: Vec::new(),
        include_kitchen_loss_in_monthly_export: false,
    })
    .unwrap();
    assert_eq!(r3.note_rows_written, 0);
    let mut wb_n3: Xlsx<_> = open_workbook(&out_note_3).unwrap();
    let note_rng3 = wb_n3.worksheet_range("NOTE LỆCH THÁNG 12").unwrap();
    let stale_dec28 = (0..note_rng3.height())
        .filter(|&ri| {
            note_rng3
                .get_value((ri as u32, 0))
                .map(|d| d.to_string().trim() == "28/12/2026")
                .unwrap_or(false)
        })
        .count();
    assert_eq!(
        stale_dec28, 0,
        "Expected stale 28/12 NOTE LỆCH rows to be cleared when all diffs become 0"
    );

    // 8. Mode B clean export
    let out_b = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/dec28_mode_b_out.xlsx");
    let res_b = export_mode_b_clean(&ModeBExportRequest {
        output_path: out_b.clone(),
        store_name: "fstore".to_string(),
        reconcile_date: "2026-12-28".to_string(),
        prev_date_label: Some("2026-12-27".to_string()),
        write_note_lech: true,
        rows: core_final.rows.clone(),
        discrepancy_logs: Vec::new(),
    })
    .unwrap();
    assert_eq!(res_b.written_col_range, "D:I");
    assert!(out_b.exists());
}

#[test]
fn test_mode_a_allow_overwrite_source_preserves_external_links() {
    use std::io::Read;

    let done_path = example_dir().join("output/PHIẾU CHÊNH LỆCH SP BÁN_DONE.xlsx");
    if !done_path.exists() {
        eprintln!("[CI skip] missing local fixture: {}", done_path.display());
        return;
    }
    let temp_wb =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/dec28_overwrite_source_test.xlsx");
    std::fs::copy(&done_path, &temp_wb).unwrap();

    let preview = preview_master_workbook(&temp_wb, Some("THÁNG 12")).unwrap();
    let last_block = preview.day_blocks.last().unwrap();
    let rows_raw = read_master_sheet(&temp_wb, "THÁNG 12", last_block.start_col).unwrap();
    let core = run_reconcile_core(&ReconcileInputs {
        master_rows: rows_raw
            .into_iter()
            .map(|m| MasterInputRow {
                item_id: m.item_id,
                item_name: m.item_name,
                unit_id: m.unit_id,
                product_group: None,
                prev_stock: m.prev_stock,
                excel_row_index: Some(m.excel_row_index),
                is_new_master_item: false,
            })
            .collect(),
        ..Default::default()
    });

    export_mode_a_append(&ModeAExportRequest {
        source_path: temp_wb.clone(),
        output_path: temp_wb.clone(),
        sheet_name: "THÁNG 12".to_string(),
        reconcile_date: "2026-12-28".to_string(),
        prev_date_label: Some("2026-12-27".to_string()),
        existing_date_policy: ExistingDatePolicy::Overwrite,
        write_note_lech: false,
        allow_overwrite_source: true,
        rows: core.rows,
        discrepancy_logs: Vec::new(),
        aliases: Vec::new(),
        prev_system_tasks: Vec::new(),
        current_system_tasks: Vec::new(),
        include_kitchen_loss_in_monthly_export: false,
    })
    .unwrap();

    let f = std::fs::File::open(&temp_wb).unwrap();
    let mut z = zip::ZipArchive::new(f).unwrap();
    assert!(
        z.by_name("xl/externalLinks/externalLink1.xml").is_ok(),
        "xl/externalLinks/externalLink1.xml must remain intact after allow_overwrite_source=true"
    );
    let mut wb_xml = String::new();
    z.by_name("xl/workbook.xml")
        .unwrap()
        .read_to_string(&mut wb_xml)
        .unwrap();
    assert!(
        wb_xml.contains("<externalReferences>"),
        "<externalReferences> must remain intact in xl/workbook.xml after allow_overwrite_source=true"
    );
    let _ = std::fs::remove_file(&temp_wb);
}

#[test]
fn test_overwrite_and_append_merges_cached_formula_and_row4_font() {
    use calamine::Data;
    use fstore_lib::commands::reconcile_cmd::{
        finalize_and_export_service, run_reconciliation_service,
    };
    use fstore_lib::models::{
        ExportMode, ExportOptions, FinalizeExportRequest, ReconciliationRequest, SourceMode,
    };

    let inp = example_dir().join("input/28-12");
    let src_output = example_dir().join("input/29-12/PHIẾU CHÊNH LỆCH SP BÁN_truoc_29-12.xlsx");
    if !inp.exists() || !src_output.exists() {
        eprintln!("[CI skip] missing local fixture: {}", src_output.display());
        return;
    }
    let nhap_path = inp.join("BAO_CAO_TONG_HOP_NHAP_KHO_THEO_SAN_PHAM_(28_12_2026-28_12_2026).xlsx");
    let sales_path = inp.join("accounting_general_item--28_12_26.xlsx");
    let xuat_path = inp.join("BAO_CAO_TONG_HOP_XUAT_KHO_THEO_SAN_PHAM_(28_12_2026-28_12_2026).xlsx");
    let kiemke_path = inp.join("FILE_NHAP_MAU_KIEM_KE_DAILY.xlsx");
    for p in [&src_output, &nhap_path, &sales_path, &xuat_path, &kiemke_path] {
        assert!(p.exists(), "missing real input file: {}", p.display());
    }

    let preview = preview_master_workbook(&src_output, Some("THÁNG 12")).unwrap();
    let dec27_block = preview
        .day_blocks
        .iter()
        .find(|b| b.date.as_deref() == Some("2026-12-27"))
        .unwrap();

    let db = Database::open_in_memory().unwrap();
    let target_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target");

    // -------------------------------------------------------------------------
    // Scenario 1: Real 5-file RAW 28/12 (no overrides) -> overwrite FV:GA
    // -------------------------------------------------------------------------
    let raw_result = run_reconciliation_service(
        &db,
        ReconciliationRequest {
            reconcile_date: "2026-12-28".to_string(),
            source_mode: SourceMode::Excel,
            master_workbook_path: Some(src_output.to_string_lossy().to_string()),
            master_sheet_name: Some("THÁNG 12".to_string()),
            prev_block_start_col: Some(dec27_block.start_col),
            nhap_paths: vec![nhap_path.to_string_lossy().to_string()],
            sales_path: Some(sales_path.to_string_lossy().to_string()),
            sales_sheet_name: None,
            xuat_paths: vec![xuat_path.to_string_lossy().to_string()],
            kitchen_loss_paths: Vec::new(),
            kiemke_path: Some(kiemke_path.to_string_lossy().to_string()),
            overrides: HashMap::new(),
            added_master_items: Vec::new(),
        },
    )
    .unwrap();

    assert_eq!(raw_result.summary.total_items, 142);
    assert_eq!(raw_result.summary.matched_count, 140);
    assert_eq!(raw_result.summary.discrepancy_count, 2);
    let raw_disc: Vec<(&str, f64)> = raw_result
        .rows
        .iter()
        .filter(|r| r.diff.abs() > 1e-6)
        .map(|r| (r.item_id.as_str(), r.diff))
        .collect();
    assert!(raw_disc.contains(&("VN102416", -1.0)), "got {raw_disc:?}");
    assert!(raw_disc.contains(&("VN101346", 1.0)), "got {raw_disc:?}");
    assert!(
        raw_result
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::BomAnomaly && w.item_id == "VN102416"),
        "Expected BOM anomaly warning on VN102416"
    );
    assert!(
        !raw_result
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::NewProductSku),
        "Expected 0 false NewProductSku warnings"
    );
    let find_raw = |code: &str| raw_result.rows.iter().find(|r| r.item_id == code).unwrap();
    assert_eq!(find_raw("VN201074").ban_final, 1.0);
    assert_eq!(find_raw("VN201074").diff, 0.0);
    assert_eq!(find_raw("VN100036").ban_final, 9.0);
    assert_eq!(find_raw("VN100228").ban_final, 13.0);
    assert_eq!(find_raw("VN101823").ban_final, 15.0);

    let out_raw = target_dir.join("real_e2e_raw_20261228.xlsx");
    let raw_logs: Vec<DiscrepancyLogInput> = raw_result
        .rows
        .iter()
        .filter(|r| r.diff.abs() > 1e-6)
        .map(|r| DiscrepancyLogInput {
            item_id: r.item_id.clone(),
            item_name: r.item_name.clone(),
            diff_qty: r.diff,
            reason_type: "Chưa rõ lý do".to_string(),
            paired_item_id: None,
            note: if r.item_id == "VN102416" {
                "Lỗi BOM xuất kho 48,000".to_string()
            } else {
                "Kiểm tra xuất hủy bổ sung".to_string()
            },
            resolution_status: Some("chưa xử lý".to_string()),
            push_to_system_tasks: true,
        })
        .collect();
    let res_raw = finalize_and_export_service(
        &db,
        FinalizeExportRequest {
            reconcile_date: "2026-12-28".to_string(),
            store_name: "fstore".to_string(),
            source_mode: SourceMode::Excel,
            source_workbook_path: Some(src_output.to_string_lossy().to_string()),
            source_sheet_name: Some("THÁNG 12".to_string()),
            rows: raw_result.rows.clone(),
            discrepancy_logs: raw_logs,
            export_options: ExportOptions {
                mode: ExportMode::ModeAAppend,
                output_path: out_raw.to_string_lossy().to_string(),
                source_workbook_path: Some(src_output.to_string_lossy().to_string()),
                source_sheet_name: Some("THÁNG 12".to_string()),
                existing_date_policy: ExistingDatePolicy::Overwrite,
                write_note_lech: true,
                allow_overwrite_source: false,
                prev_date_label: Some("2026-12-27".to_string()),
                include_kitchen_loss_in_monthly_export: false,
            },
        },
    )
    .unwrap();
    assert_eq!(res_raw.written_col_range, "FV:GA");
    assert_eq!(res_raw.note_rows_written, 2);

    // Check max_col=183 (GA), 60 merges, Row 4 Calibri 11 Bold
    {
        let book = umya_spreadsheet::reader::xlsx::read(&out_raw).unwrap();
        let ws = book.sheet_by_name("THÁNG 12").unwrap();
        assert_eq!(ws.highest_column(), 183, "Overwrite must stay at GA (183)");
        let merges: Vec<String> = ws.merge_cells().iter().map(|m| m.range()).collect();
        assert_eq!(merges.len(), 60, "Overwrite must keep exactly 60 merges, got: {merges:?}");
        assert!(
            !merges.iter().any(|m| m.starts_with("GB") || m.starts_with("GC")),
            "No stray GB/GC merges allowed on overwrite: {merges:?}"
        );
        for col in 178u32..=183u32 {
            let f = ws.cell((col, 4)).unwrap().style().font().unwrap();
            assert_eq!(f.name(), "Calibri", "col {col} row 4 font name");
            assert_eq!(f.size(), 11.0, "col {col} row 4 font size");
            assert!(f.bold(), "col {col} row 4 must be bold");
        }
    }
    // Check ALL 142 rows (GA5:GA146) formula + cached numeric value match row.diff
    {
        let mut wb: Xlsx<_> = open_workbook(&out_raw).unwrap();
        let formulas = wb.worksheet_formula("THÁNG 12").unwrap();
        let vals = wb.worksheet_range("THÁNG 12").unwrap();
        for (i, row) in raw_result.rows.iter().enumerate() {
            let excel_r = (5 + i) as u32;
            let expected_f = format!("FV{excel_r}+FW{excel_r}-FX{excel_r}-FY{excel_r}-FZ{excel_r}");
            assert_eq!(
                formulas.get_value((4 + i as u32, 182)).map(|s| s.as_str()),
                Some(expected_f.as_str()),
                "row {excel_r} formula mismatch"
            );
            match vals.get_value((4 + i as u32, 182)) {
                Some(Data::Float(v)) => assert!((v - row.diff).abs() < 1e-6, "row {excel_r} cached"),
                Some(Data::Int(v)) => assert!(((*v as f64) - row.diff).abs() < 1e-6, "row {excel_r} cached"),
                other => panic!("Expected cached numeric result in GA{excel_r}, got: {other:?}"),
            }
        }
    }

    // -------------------------------------------------------------------------
    // Scenario 2: Real 5-file FIXED 28/12 (with overrides) overwriting Scenario 1 output
    // -------------------------------------------------------------------------
    let mut overrides = HashMap::new();
    overrides.insert(
        "VN102416".to_string(),
        OverrideInput {
            prev_stock: None,
            nhap: Some(4.0),
            ban: None,
            xuat_huy: None,
            closing_stock: Some(3.0),
            reason: Some("Lỗi BOM xuất kho 48,000 — nhập lại theo phiếu thực tế".to_string()),
        },
    );
    overrides.insert(
        "VN101346".to_string(),
        OverrideInput {
            prev_stock: None,
            nhap: None,
            ban: None,
            xuat_huy: Some(1.0),
            closing_stock: None,
            reason: Some("Xuất hủy bổ sung theo phiếu giấy".to_string()),
        },
    );
    let fixed_result = run_reconciliation_service(
        &db,
        ReconciliationRequest {
            reconcile_date: "2026-12-28".to_string(),
            source_mode: SourceMode::Excel,
            master_workbook_path: Some(out_raw.to_string_lossy().to_string()),
            master_sheet_name: Some("THÁNG 12".to_string()),
            prev_block_start_col: Some(dec27_block.start_col),
            nhap_paths: vec![nhap_path.to_string_lossy().to_string()],
            sales_path: Some(sales_path.to_string_lossy().to_string()),
            sales_sheet_name: None,
            xuat_paths: vec![xuat_path.to_string_lossy().to_string()],
            kitchen_loss_paths: Vec::new(),
            kiemke_path: Some(kiemke_path.to_string_lossy().to_string()),
            overrides,
            added_master_items: Vec::new(),
        },
    )
    .unwrap();
    assert_eq!(fixed_result.summary.matched_count, 142);
    assert_eq!(fixed_result.summary.discrepancy_count, 0);
    assert_eq!(fixed_result.summary.overridden_count, 2);

    let out_fixed = target_dir.join("real_e2e_fixed_20261228.xlsx");
    let res_fixed = finalize_and_export_service(
        &db,
        FinalizeExportRequest {
            reconcile_date: "2026-12-28".to_string(),
            store_name: "fstore".to_string(),
            source_mode: SourceMode::Excel,
            source_workbook_path: Some(out_raw.to_string_lossy().to_string()),
            source_sheet_name: Some("THÁNG 12".to_string()),
            rows: fixed_result.rows.clone(),
            discrepancy_logs: Vec::new(),
            export_options: ExportOptions {
                mode: ExportMode::ModeAAppend,
                output_path: out_fixed.to_string_lossy().to_string(),
                source_workbook_path: Some(out_raw.to_string_lossy().to_string()),
                source_sheet_name: Some("THÁNG 12".to_string()),
                existing_date_policy: ExistingDatePolicy::Overwrite,
                write_note_lech: true,
                allow_overwrite_source: false,
                prev_date_label: Some("2026-12-27".to_string()),
                include_kitchen_loss_in_monthly_export: false,
            },
        },
    )
    .unwrap();
    assert_eq!(res_fixed.written_col_range, "FV:GA");
    assert_eq!(res_fixed.note_rows_written, 0);

    {
        let book = umya_spreadsheet::reader::xlsx::read(&out_fixed).unwrap();
        let ws = book.sheet_by_name("THÁNG 12").unwrap();
        assert_eq!(ws.highest_column(), 183, "Fixed overwrite must stay at GA (183)");
        assert_eq!(ws.merge_cells().len(), 60, "Fixed overwrite must keep 60 merges");
    }
    {
        let mut wb: Xlsx<_> = open_workbook(&out_fixed).unwrap();
        let vals = wb.worksheet_range("THÁNG 12").unwrap();
        for i in 0..142u32 {
            match vals.get_value((4 + i, 182)) {
                Some(Data::Float(v)) => assert!(v.abs() < 1e-6, "GA{} expected 0.0, got {v}", 5 + i),
                Some(Data::Int(v)) => assert_eq!(*v, 0, "GA{} expected 0", 5 + i),
                other => panic!("Expected cached 0 in GA{}, got {other:?}", 5 + i),
            }
        }
        let note_rng = wb.worksheet_range("NOTE LỆCH THÁNG 12").unwrap();
        let stale_dec28 = (0..note_rng.height())
            .filter(|&ri| {
                note_rng
                    .get_value((ri as u32, 0))
                    .map(|d| d.to_string().trim() == "28/12/2026")
                    .unwrap_or(false)
            })
            .count();
        assert_eq!(stale_dec28, 0, "Expected 0 stale 28/12 rows in NOTE LỆCH after fixing all diffs");
    }

    // -------------------------------------------------------------------------
    // Scenario 3: Pre-cleared template (simulate user Delete on FV:GA keeping empty merges)
    // -------------------------------------------------------------------------
    let cleared_tpl = target_dir.join("real_e2e_cleared_tpl_20261228.xlsx");
    {
        let mut book = umya_spreadsheet::reader::xlsx::read(&src_output).unwrap();
        {
            let ws = book.sheet_by_name_mut("THÁNG 12").unwrap();
            let max_r = ws.highest_row();
            for col in 178u32..=183u32 {
                for r in 1..=max_r {
                    ws.cell_mut((col, r)).set_value("");
                }
            }
        }
        umya_spreadsheet::writer::xlsx::write(&book, &cleared_tpl).unwrap();
    }
    let out_from_cleared = target_dir.join("real_e2e_from_cleared_20261228.xlsx");
    let res_clr = export_mode_a_append(&ModeAExportRequest {
        source_path: cleared_tpl.clone(),
        output_path: out_from_cleared.clone(),
        sheet_name: "THÁNG 12".to_string(),
        reconcile_date: "2026-12-28".to_string(),
        prev_date_label: Some("2026-12-27".to_string()),
        existing_date_policy: ExistingDatePolicy::Overwrite,
        write_note_lech: false,
        allow_overwrite_source: false,
        rows: fixed_result.rows.clone(),
        discrepancy_logs: Vec::new(),
        aliases: Vec::new(),
        prev_system_tasks: Vec::new(),
        current_system_tasks: Vec::new(),
        include_kitchen_loss_in_monthly_export: false,
    })
    .unwrap();
    assert_eq!(res_clr.written_col_range, "FV:GA");
    {
        let book = umya_spreadsheet::reader::xlsx::read(&out_from_cleared).unwrap();
        let ws = book.sheet_by_name("THÁNG 12").unwrap();
        assert_eq!(ws.highest_column(), 183, "Cleared template must stay at GA (183)");
        assert_eq!(
            ws.merge_cells().len(),
            60,
            "Cleared template must have exactly 60 merges (no stray GB1:GG1!)"
        );
    }

    // -------------------------------------------------------------------------
    // Scenario 4: Append next day 2026-12-29 onto real_e2e_fixed_20261228.xlsx -> GB:GG
    // -------------------------------------------------------------------------
    let out_append_29 = target_dir.join("real_e2e_append_20261229.xlsx");
    let res_29 = export_mode_a_append(&ModeAExportRequest {
        source_path: out_fixed.clone(),
        output_path: out_append_29.clone(),
        sheet_name: "THÁNG 12".to_string(),
        reconcile_date: "2026-12-29".to_string(),
        prev_date_label: Some("2026-12-28".to_string()),
        existing_date_policy: ExistingDatePolicy::Overwrite,
        write_note_lech: false,
        allow_overwrite_source: false,
        rows: fixed_result.rows.clone(),
        discrepancy_logs: Vec::new(),
        aliases: Vec::new(),
        prev_system_tasks: Vec::new(),
        current_system_tasks: Vec::new(),
        include_kitchen_loss_in_monthly_export: false,
    })
    .unwrap();
    assert_eq!(res_29.written_col_range, "GB:GG");
    {
        let book = umya_spreadsheet::reader::xlsx::read(&out_append_29).unwrap();
        let ws = book.sheet_by_name("THÁNG 12").unwrap();
        assert_eq!(ws.highest_column(), 189, "Append 29/12 must reach GG (189)");
        let merges: Vec<String> = ws.merge_cells().iter().map(|m| m.range()).collect();
        assert_eq!(merges.len(), 62, "Append 29/12 must have exactly 62 merges");
        assert!(merges.contains(&"GB1:GG1".to_string()));
        assert!(merges.contains(&"GC2:GG2".to_string()));
        for col in 184u32..=189u32 {
            let f = ws.cell((col, 4)).unwrap().style().font().unwrap();
            assert_eq!(f.name(), "Calibri");
            assert_eq!(f.size(), 11.0);
            assert!(f.bold());
        }
    }
    {
        let mut wb: Xlsx<_> = open_workbook(&out_append_29).unwrap();
        let formulas = wb.worksheet_formula("THÁNG 12").unwrap();
        let vals = wb.worksheet_range("THÁNG 12").unwrap();
        for (i, row) in fixed_result.rows.iter().enumerate() {
            let excel_r = (5 + i) as u32;
            let expected_f = format!("GB{excel_r}+GC{excel_r}-GD{excel_r}-GE{excel_r}-GF{excel_r}");
            assert_eq!(
                formulas.get_value((4 + i as u32, 188)).map(|s| s.as_str()),
                Some(expected_f.as_str())
            );
            match vals.get_value((4 + i as u32, 188)) {
                Some(Data::Float(v)) => assert!((v - row.diff).abs() < 1e-6),
                Some(Data::Int(v)) => assert!(((*v as f64) - row.diff).abs() < 1e-6),
                other => panic!("Expected cached numeric result in GG{excel_r}, got: {other:?}"),
            }
        }
    }

    // Mode B clean export cached numeric check for ALL 142 rows (I5:I146)
    let out_b = target_dir.join("real_e2e_mode_b_20261228.xlsx");
    export_mode_b_clean(&ModeBExportRequest {
        output_path: out_b.clone(),
        store_name: "fstore".to_string(),
        reconcile_date: "2026-12-28".to_string(),
        prev_date_label: Some("2026-12-27".to_string()),
        write_note_lech: false,
        rows: fixed_result.rows.clone(),
        discrepancy_logs: Vec::new(),
    })
    .unwrap();
    {
        let mut wb: Xlsx<_> = open_workbook(&out_b).unwrap();
        let sheet = wb.sheet_names()[0].clone();
        let formulas = wb.worksheet_formula(&sheet).unwrap();
        let vals = wb.worksheet_range(&sheet).unwrap();
        for (i, row) in fixed_result.rows.iter().enumerate() {
            let excel_r = (5 + i) as u32;
            let expected_f = format!("D{excel_r}+E{excel_r}-F{excel_r}-G{excel_r}-H{excel_r}");
            assert_eq!(
                formulas.get_value((4 + i as u32, 8)).map(|s| s.as_str()),
                Some(expected_f.as_str())
            );
            match vals.get_value((4 + i as u32, 8)) {
                Some(Data::Float(v)) => assert!((v - row.diff).abs() < 1e-6),
                Some(Data::Int(v)) => assert!(((*v as f64) - row.diff).abs() < 1e-6),
                other => panic!("Expected cached numeric result in Mode B I{excel_r}, got: {other:?}"),
            }
        }
    }

    let _ = std::fs::remove_file(&cleared_tpl);
    let _ = std::fs::remove_file(&out_from_cleared);
}
