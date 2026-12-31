use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::Read;
use std::path::{Path, PathBuf};

use calamine::{open_workbook, Data, Reader, Xlsx};
use fstore_lib::commands::reconcile_cmd::{finalize_and_export_service, run_reconciliation_service};
use fstore_lib::db::Database;
use fstore_lib::engine::{run_reconcile_core, run_validations, MasterInputRow, ReconcileInputs};
use fstore_lib::excel::{
    export_mode_a_append, export_mode_b_clean, inspect_input_file, preview_master_workbook,
    read_kiemke_file, read_nhap_file, read_sales_file, read_xuat_file, KitchenLossVoucherData,
    ModeAExportRequest, ModeBExportRequest, RawMovementRow, XuatFileData,
};
use fstore_lib::models::{
    DiscrepancyLogInput, ExistingDatePolicy, ExportMode, ExportOptions, FinalizeExportRequest,
    InputFileType, MasterItem, OverrideInput, ReconciliationRequest, SkuAlias, SourceMode,
    WarningKind,
};

fn ex_input() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../example/input")
}

fn qa_tmp() -> PathBuf {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/qa_e2e_tmp");
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn assert_external_links_intact(xlsx_path: &Path) {
    let f = File::open(xlsx_path).unwrap();
    let mut z = zip::ZipArchive::new(f).unwrap();
    assert!(
        z.by_name("xl/externalLinks/externalLink1.xml").is_ok(),
        "externalLink1.xml missing in {}",
        xlsx_path.display()
    );
    let mut wb_xml = String::new();
    z.by_name("xl/workbook.xml")
        .unwrap()
        .read_to_string(&mut wb_xml)
        .unwrap();
    assert!(
        wb_xml.contains("<externalReferences>"),
        "<externalReferences> missing in {}",
        xlsx_path.display()
    );
}

fn count_note_rows_for_date(xlsx_path: &Path, sheet_name: &str, date_str: &str) -> usize {
    let mut wb: Xlsx<_> = open_workbook(xlsx_path).unwrap();
    let rng = wb.worksheet_range(sheet_name).unwrap();
    (0..rng.height())
        .filter(|&ri| {
            rng.get_value((ri as u32, 0))
                .map(|v| v.to_string().trim() == date_str)
                .unwrap_or(false)
        })
        .count()
}

#[test]
fn qa_full_9_case_matrix() {
    let inp = ex_input();
    if !inp.join("23-12").exists()
        || !inp.join("25-12").exists()
        || !inp.join("26-12").exists()
        || !inp.join("28-12").exists()
        || !inp.join("29-12").exists()
    {
        eprintln!("[CI skip] missing local fixture folders under {}", inp.display());
        return;
    }
    let tmp = qa_tmp();

    // =========================================================================
    // CASE 1: example/input/23-12 (Kitchen Loss + KK + V3 Alias + V4 Miskey)
    // =========================================================================
    let d23 = inp.join("23-12");
    let m23 = d23.join("PHIẾU CHÊNH LỆCH SP BÁN_truoc_23-12.xlsx");
    let n23 = d23.join("BAO_CAO_TONG_HOP_NHAP_KHO_THEO_SAN_PHAM_(23_12_2026-23_12_2026).xlsx");
    let s23 = d23.join("accounting_general_item--23_12_26.xlsx");
    let x23 = d23.join("BAO_CAO_TONG_HOP_XUAT_KHO_THEO_SAN_PHAM_(23_12_2026-23_12_2026).xlsx");
    let xh23 = d23.join("XH00010287.xlsx");
    let kk23 = d23.join("kiem ke.xlsx");

    assert_eq!(inspect_input_file(&m23, None).unwrap().detected_file_type, InputFileType::MasterWorkbook);
    assert_eq!(inspect_input_file(&n23, None).unwrap().detected_file_type, InputFileType::NhapKho);
    assert_eq!(inspect_input_file(&s23, None).unwrap().detected_file_type, InputFileType::SalesPos);
    assert_eq!(inspect_input_file(&x23, None).unwrap().detected_file_type, InputFileType::XuatHuy);
    assert_eq!(inspect_input_file(&xh23, None).unwrap().detected_file_type, InputFileType::KitchenLoss);
    assert_eq!(inspect_input_file(&kk23, None).unwrap().detected_file_type, InputFileType::KiemKe);

    let db1 = Database::open_in_memory().unwrap();
    let prev22 = preview_master_workbook(&m23, Some("THÁNG 12")).unwrap().day_blocks.last().unwrap().start_col;
    let req23 = ReconciliationRequest {
        reconcile_date: "2026-12-23".to_string(),
        source_mode: SourceMode::Excel,
        master_workbook_path: Some(m23.to_string_lossy().to_string()),
        master_sheet_name: Some("THÁNG 12".to_string()),
        prev_block_start_col: Some(prev22),
        nhap_paths: vec![n23.to_string_lossy().to_string()],
        sales_path: Some(s23.to_string_lossy().to_string()),
        sales_sheet_name: None,
        xuat_paths: vec![x23.to_string_lossy().to_string()],
        kitchen_loss_paths: vec![xh23.to_string_lossy().to_string()],
        kiemke_path: Some(kk23.to_string_lossy().to_string()),
        overrides: HashMap::new(),
        added_master_items: Vec::new(),
    };
    let r23_before = run_reconciliation_service(&db1, req23.clone()).unwrap();

    // Check Kitchen Loss items
    for code in ["VN102173", "VN100026", "VN101694"] {
        let row = r23_before.rows.iter().find(|r| r.item_id == code).unwrap();
        assert_eq!(row.xuat_huy_total_raw, 1.0);
        assert_eq!(row.xuat_huy_kitchen_raw, 1.0);
        assert_eq!(row.xuat_huy_final, 0.0);
        assert_eq!(row.diff, 0.0);
        assert_eq!(row.kitchen_loss_breakdown[0].voucher_code, "XH00010287");
    }
    // VN102160 -> VN201075 & ST* excluded
    let row_75 = r23_before.rows.iter().find(|r| r.item_id == "VN201075").unwrap();
    assert_eq!(row_75.ban_final, 4.0);
    assert_eq!(row_75.diff, 0.0);
    assert!(!r23_before.warnings.iter().any(|w| w.item_id.starts_with("ST")));

    // Check V3 AliasSuggestion for VN102456 -> VN101991
    let v3_mochi = r23_before
        .warnings
        .iter()
        .find(|w| w.item_id == "VN102456")
        .expect("Expected V3 warning for VN102456");
    println!(
        "[QA Case 1] VN102456 warning: kind={:?} sim={:?} suggested={:?}",
        v3_mochi.kind, v3_mochi.similarity, v3_mochi.suggested_master_code
    );
    assert_eq!(v3_mochi.kind, WarningKind::AliasSuggestion);
    assert_eq!(v3_mochi.suggested_master_code.as_deref(), Some("VN101991"));

    // Attach alias VN102456 -> VN101991 and re-run
    db1.upsert_sku_alias(&SkuAlias {
        id: None,
        source_code: "VN102456".to_string(),
        target_item_id: "VN101991".to_string(),
        source_name_hint: Some("XMAS CREAMCHEESE MOCHI BALL (2PCS)".to_string()),
        applies_to: "ALL".to_string(),
        note: Some("Gắn từ QA 23/12".to_string()),
        created_at: None,
    })
    .unwrap();
    let r23 = run_reconciliation_service(&db1, req23).unwrap();
    let row_mochi = r23.rows.iter().find(|r| r.item_id == "VN101991").unwrap();
    assert_eq!(row_mochi.nhap_final, 20.0);
    assert_eq!(row_mochi.ban_final, 16.0);
    assert_eq!(row_mochi.xuat_huy_final, 4.0);
    assert_eq!(row_mochi.diff, 0.0);

    // Check V4 miskey pair suggestion PEANUT CRUMBLE BREAD (+1) <-> HOT DOG BREAD (-1)
    println!("[QA Case 1] V4 pair suggestions: {:?}", r23.pair_suggestions);
    assert!(r23
        .pair_suggestions
        .iter()
        .any(|p| p.pos_item_id == "VN101825" && p.neg_item_id == "VN100228" && p.is_exact_offset));

    let out_case1 = tmp.join("case1_23_12_mode_a.xlsx");
    let logs_case1: Vec<DiscrepancyLogInput> = r23
        .rows
        .iter()
        .filter(|r| r.diff.abs() > 1e-6)
        .map(|r| DiscrepancyLogInput {
            item_id: r.item_id.clone(),
            item_name: r.item_name.clone(),
            diff_qty: r.diff,
            reason_type: if r.item_id == "VN101825" || r.item_id == "VN100228" {
                "Bán nhầm mã".to_string()
            } else {
                "Chưa rõ lý do".to_string()
            },
            paired_item_id: match r.item_id.as_str() {
                "VN101825" => Some("VN100228".to_string()),
                "VN100228" => Some("VN101825".to_string()),
                _ => None,
            },
            note: if r.item_id == "VN300116" {
                "Kiểm tra tồn nước suối Alba (-2)".to_string()
            } else {
                String::new()
            },
            resolution_status: Some("chưa xử lý".to_string()),
            push_to_system_tasks: true,
        })
        .collect();
    let exp1 = export_mode_a_append(&ModeAExportRequest {
        source_path: m23.clone(),
        output_path: out_case1.clone(),
        sheet_name: "THÁNG 12".to_string(),
        reconcile_date: "2026-12-23".to_string(),
        prev_date_label: Some("2026-12-22".to_string()),
        existing_date_policy: ExistingDatePolicy::AppendNew,
        write_note_lech: true,
        allow_overwrite_source: false,
        rows: r23.rows.clone(),
        discrepancy_logs: logs_case1,
        aliases: Vec::new(),
        prev_system_tasks: Vec::new(),
        current_system_tasks: Vec::new(),
        include_kitchen_loss_in_monthly_export: false,
    })
    .unwrap();
    assert_eq!(exp1.written_col_range, "ER:EW");
    assert_external_links_intact(&out_case1);
    println!(
        "[QA Case 1] PASS — range={}, note_rows={}, total_diffs={}",
        exp1.written_col_range, exp1.note_rows_written, r23.summary.discrepancy_count
    );

    // =========================================================================
    // CASE 2: example/input/25-12 (WITHOUT Export Summary + WITH Export Summary)
    // =========================================================================
    let d25 = inp.join("25-12");
    let m25 = d25.join("PHIẾU CHÊNH LỆCH SP BÁN_truoc_25-12.xlsx");
    let n25 = d25.join("BAO_CAO_TONG_HOP_NHAP_KHO_THEO_SAN_PHAM_(25_12_2026-25_12_2026).xlsx");
    let s25 = d25.join("accounting_general_item--25_12_26.xlsx");
    let x25 = d25.join("BAO_CAO_TONG_HOP_XUAT_KHO_THEO_SAN_PHAM_(25_12_2026-25_12_2026).xlsx");
    let xh25 = d25.join("XH00010330.xlsx");
    let kk25 = d25.join("KK00004108.xlsx");
    let prev24 = preview_master_workbook(&m25, Some("THÁNG 12")).unwrap().day_blocks.last().unwrap().start_col;

    // 2A. Missing export summary report guardrail
    let db2 = Database::open_in_memory().unwrap();
    let r25_no_exp = run_reconciliation_service(
        &db2,
        ReconciliationRequest {
            reconcile_date: "2026-12-25".to_string(),
            source_mode: SourceMode::Excel,
            master_workbook_path: Some(m25.to_string_lossy().to_string()),
            master_sheet_name: Some("THÁNG 12".to_string()),
            prev_block_start_col: Some(prev24),
            nhap_paths: vec![n25.to_string_lossy().to_string()],
            sales_path: Some(s25.to_string_lossy().to_string()),
            sales_sheet_name: None,
            xuat_paths: Vec::new(),
            kitchen_loss_paths: vec![xh25.to_string_lossy().to_string()],
            kiemke_path: Some(kk25.to_string_lossy().to_string()),
            overrides: HashMap::new(),
            added_master_items: Vec::new(),
        },
    )
    .unwrap();
    assert!(r25_no_exp
        .warnings
        .iter()
        .any(|w| w.kind == WarningKind::MissingExportReportForKitchenLoss));
    assert!(
        r25_no_exp.rows.iter().all(|r| r.xuat_huy_final >= 0.0),
        "No row may have negative xuat_huy!"
    );

    // 2B. Full 6-file 25-12
    let r25_full = run_reconciliation_service(
        &db2,
        ReconciliationRequest {
            reconcile_date: "2026-12-25".to_string(),
            source_mode: SourceMode::Excel,
            master_workbook_path: Some(m25.to_string_lossy().to_string()),
            master_sheet_name: Some("THÁNG 12".to_string()),
            prev_block_start_col: Some(prev24),
            nhap_paths: vec![n25.to_string_lossy().to_string()],
            sales_path: Some(s25.to_string_lossy().to_string()),
            sales_sheet_name: None,
            xuat_paths: vec![x25.to_string_lossy().to_string()],
            kitchen_loss_paths: vec![xh25.to_string_lossy().to_string()],
            kiemke_path: Some(kk25.to_string_lossy().to_string()),
            overrides: HashMap::new(),
            added_master_items: Vec::new(),
        },
    )
    .unwrap();
    for code in ["VN100026", "VN101825", "VN102131"] {
        let r = r25_full.rows.iter().find(|r| r.item_id == code).unwrap();
        assert_eq!(r.xuat_huy_final, 0.0, "25-12 {code} xuat_huy_final should be 0");
    }
    println!(
        "[QA Case 2] PASS — missing-export guardrail fired, 0 negative rows; full 6-file diffs={}",
        r25_full.summary.discrepancy_count
    );

    // =========================================================================
    // CASE 3: example/input/26-12 (Date Mismatch Detection)
    // =========================================================================
    let d26 = inp.join("26-12");
    for f in [
        "accounting_general_item--23_12_26.xlsx",
        "BAO_CAO_TONG_HOP_NHAP_KHO_THEO_SAN_PHAM_(23_12_2026-23_12_2026).xlsx",
        "BAO_CAO_TONG_HOP_XUAT_KHO_THEO_SAN_PHAM_(23_12_2026-23_12_2026).xlsx",
        "kiem ke.xlsx",
    ] {
        let meta = inspect_input_file(&d26.join(f), None).unwrap();
        assert_eq!(
            meta.detected_date.as_deref(),
            Some("2026-12-23"),
            "Expected date mismatch 2026-12-23 on {f}"
        );
        assert_ne!(meta.detected_date.as_deref(), Some("2026-12-26"));
    }
    let m26 = d26.join("PHIẾU CHÊNH LỆCH SP BÁN_truoc_26-12.xlsx");
    let prev25 = preview_master_workbook(&m26, Some("THÁNG 12")).unwrap().day_blocks.last().unwrap().start_col;
    let r26 = run_reconciliation_service(
        &db2,
        ReconciliationRequest {
            reconcile_date: "2026-12-26".to_string(),
            source_mode: SourceMode::Excel,
            master_workbook_path: Some(m26.to_string_lossy().to_string()),
            master_sheet_name: Some("THÁNG 12".to_string()),
            prev_block_start_col: Some(prev25),
            nhap_paths: vec![d26.join("BAO_CAO_TONG_HOP_NHAP_KHO_THEO_SAN_PHAM_(23_12_2026-23_12_2026).xlsx").to_string_lossy().to_string()],
            sales_path: Some(d26.join("accounting_general_item--23_12_26.xlsx").to_string_lossy().to_string()),
            sales_sheet_name: None,
            xuat_paths: vec![d26.join("BAO_CAO_TONG_HOP_XUAT_KHO_THEO_SAN_PHAM_(23_12_2026-23_12_2026).xlsx").to_string_lossy().to_string()],
            kitchen_loss_paths: Vec::new(),
            kiemke_path: Some(d26.join("kiem ke.xlsx").to_string_lossy().to_string()),
            overrides: HashMap::new(),
            added_master_items: Vec::new(),
        },
    )
    .unwrap();
    assert_eq!(r26.summary.total_items, 142);
    println!("[QA Case 3] PASS — all 4 daily files flagged 2026-12-23 vs 2026-12-26, run succeeded");

    // =========================================================================
    // CASE 4: example/input/28-12 (BOM + 0₫ Dedup + 142/142 Parity + Mode A)
    // =========================================================================
    let d28 = inp.join("28-12");
    let m28 = d28.join("PHIẾU CHÊNH LỆCH SP BÁN_truoc_28-12.xlsx");
    let n28 = d28.join("BAO_CAO_TONG_HOP_NHAP_KHO_THEO_SAN_PHAM_(28_12_2026-28_12_2026).xlsx");
    let s28 = d28.join("accounting_general_item--28_12_26.xlsx");
    let x28 = d28.join("BAO_CAO_TONG_HOP_XUAT_KHO_THEO_SAN_PHAM_(28_12_2026-28_12_2026).xlsx");
    let kk28 = d28.join("FILE_NHAP_MAU_KIEM_KE_DAILY.xlsx");
    let prev27 = preview_master_workbook(&m28, Some("THÁNG 12")).unwrap().day_blocks.last().unwrap().start_col;

    let db_chain_path = tmp.join("qa_chain.db");
    let _ = fs::remove_file(&db_chain_path);
    let db_chain = Database::open(&db_chain_path).unwrap();

    let mut ov28 = HashMap::new();
    ov28.insert(
        "VN102416".to_string(),
        OverrideInput {
            prev_stock: None,
            nhap: Some(4.0),
            ban: None,
            xuat_huy: None,
            closing_stock: Some(3.0),
            reason: Some("Lỗi BOM xuất kho 48,000".to_string()),
        },
    );
    ov28.insert(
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

    let r28_raw = run_reconciliation_service(
        &db_chain,
        ReconciliationRequest {
            reconcile_date: "2026-12-28".to_string(),
            source_mode: SourceMode::Excel,
            master_workbook_path: Some(m28.to_string_lossy().to_string()),
            master_sheet_name: Some("THÁNG 12".to_string()),
            prev_block_start_col: Some(prev27),
            nhap_paths: vec![n28.to_string_lossy().to_string()],
            sales_path: Some(s28.to_string_lossy().to_string()),
            sales_sheet_name: None,
            xuat_paths: vec![x28.to_string_lossy().to_string()],
            kitchen_loss_paths: Vec::new(),
            kiemke_path: Some(kk28.to_string_lossy().to_string()),
            overrides: HashMap::new(),
            added_master_items: Vec::new(),
        },
    )
    .unwrap();
    let zero_price_count = r28_raw.rows.iter().filter(|r| r.has_zero_price_rows).count();
    assert!(r28_raw.warnings.iter().any(|w| w.kind == WarningKind::BomAnomaly && w.item_id == "VN102416"));
    assert_eq!(r28_raw.rows.iter().find(|r| r.item_id == "VN102378").unwrap().diff, 0.0);
    assert_eq!(r28_raw.rows.iter().find(|r| r.item_id == "VN100036").unwrap().ban_final, 9.0);
    assert_eq!(r28_raw.rows.iter().find(|r| r.item_id == "VN100228").unwrap().ban_final, 13.0);
    assert_eq!(r28_raw.rows.iter().find(|r| r.item_id == "VN101823").unwrap().ban_final, 15.0);
    assert_eq!(r28_raw.rows.iter().find(|r| r.item_id == "VN201074").unwrap().ban_final, 1.0);
    println!("[QA Case 4] zero_price_sku_count={zero_price_count}");

    let r28 = run_reconciliation_service(
        &db_chain,
        ReconciliationRequest {
            reconcile_date: "2026-12-28".to_string(),
            source_mode: SourceMode::Excel,
            master_workbook_path: Some(m28.to_string_lossy().to_string()),
            master_sheet_name: Some("THÁNG 12".to_string()),
            prev_block_start_col: Some(prev27),
            nhap_paths: vec![n28.to_string_lossy().to_string()],
            sales_path: Some(s28.to_string_lossy().to_string()),
            sales_sheet_name: None,
            xuat_paths: vec![x28.to_string_lossy().to_string()],
            kitchen_loss_paths: Vec::new(),
            kiemke_path: Some(kk28.to_string_lossy().to_string()),
            overrides: ov28,
            added_master_items: Vec::new(),
        },
    )
    .unwrap();
    assert_eq!(r28.summary.matched_count, 142);
    assert_eq!(r28.summary.discrepancy_count, 0);

    let out_case4 = tmp.join("case4_28_12_mode_a.xlsx");
    let exp4 = finalize_and_export_service(
        &db_chain,
        FinalizeExportRequest {
            reconcile_date: "2026-12-28".to_string(),
            store_name: "fstore".to_string(),
            source_mode: SourceMode::Excel,
            source_workbook_path: Some(m28.to_string_lossy().to_string()),
            source_sheet_name: Some("THÁNG 12".to_string()),
            rows: r28.rows.clone(),
            discrepancy_logs: Vec::new(),
            export_options: ExportOptions {
                mode: ExportMode::ModeAAppend,
                output_path: out_case4.to_string_lossy().to_string(),
                source_workbook_path: Some(m28.to_string_lossy().to_string()),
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
    assert_eq!(exp4.written_col_range, "FV:GA");
    assert_eq!(exp4.note_rows_written, 0);
    assert_external_links_intact(&out_case4);
    {
        let book = umya_spreadsheet::reader::xlsx::read(&out_case4).unwrap();
        let ws = book.sheet_by_name("THÁNG 12").unwrap();
        assert_eq!(ws.highest_column(), 183);
        assert_eq!(ws.merge_cells().len(), 60);
        // Verify orange #F4B084 fill on VN102416 nhap (col 179 = FW)
        let r_416 = r28.rows.iter().find(|r| r.item_id == "VN102416").unwrap().excel_row_index.unwrap();
        let argb_str = ws
            .cell((179, r_416))
            .unwrap()
            .style()
            .fill()
            .unwrap()
            .pattern_fill()
            .unwrap()
            .foreground_color()
            .unwrap()
            .argb_str();
        assert_eq!(argb_str.to_uppercase(), "FFF4B084", "Expected #F4B084 orange override fill");
    }
    println!("[QA Case 4] PASS — 142/142 matched, FV:GA, 60 merges, #F4B084 fill, externalLinks intact");

    // =========================================================================
    // CASE 5: example/input/29-12 (Unseen Data + Mode A Append + Mode B SQLite)
    // =========================================================================
    let d29 = inp.join("29-12");
    let n29 = d29.join("BAO_CAO_TONG_HOP_NHAP_KHO_THEO_SAN_PHAM_(29_12_2026-29_12_2026)(1).xlsx");
    let s29 = d29.join("accounting_general_item--29_12_26.xlsx");
    let x29 = d29.join("BAO_CAO_TONG_HOP_XUAT_KHO_THEO_HANG_HOA_(29_12_2026-29_12_2026).xlsx");
    let kk29 = d29.join("FILE_NHAP_MAU_KIEM_KE_DAILY (1).xlsx");

    let s29_meta = inspect_input_file(&s29, None).unwrap();
    assert_eq!(s29_meta.detected_file_type, InputFileType::SalesPos);
    assert_eq!(s29_meta.detected_date.as_deref(), Some("2026-12-29"));
    assert_eq!(s29_meta.row_count, 136); // 137th row is the "-" total row, cleanly skipped
    let x29_meta = inspect_input_file(&x29, None).unwrap();
    assert_eq!(x29_meta.detected_file_type, InputFileType::XuatHuy);
    let x29_data = read_xuat_file(&x29, None).unwrap();
    assert!(
        x29_data.bom_product_rows.is_empty(),
        "THEO_HANG_HOA must produce 0 BOM product rows"
    );
    let s29_rows = read_sales_file(&s29, None).unwrap();
    let s29_s2_rows = read_sales_file(&s29, Some("Tất cả cửa hàng")).unwrap();
    assert_eq!(s29_rows.len(), s29_s2_rows.len(), "Headerless Sheet 1 must match Sheet 2 row count");
    assert_eq!(s29_rows.len(), 136);

    // 5A. Mode A Chained Append right after Case 4 (28/12)
    let r29_a = run_reconciliation_service(
        &db_chain,
        ReconciliationRequest {
            reconcile_date: "2026-12-29".to_string(),
            source_mode: SourceMode::Excel,
            master_workbook_path: Some(out_case4.to_string_lossy().to_string()),
            master_sheet_name: Some("THÁNG 12".to_string()),
            prev_block_start_col: Some(178), // FV:GA = 28/12
            nhap_paths: vec![n29.to_string_lossy().to_string()],
            sales_path: Some(s29.to_string_lossy().to_string()),
            sales_sheet_name: None,
            xuat_paths: vec![x29.to_string_lossy().to_string()],
            kitchen_loss_paths: Vec::new(),
            kiemke_path: Some(kk29.to_string_lossy().to_string()),
            overrides: HashMap::new(),
            added_master_items: Vec::new(),
        },
    )
    .unwrap();
    let false_new_29: Vec<_> = r29_a
        .warnings
        .iter()
        .filter(|w| w.kind == WarningKind::NewProductSku)
        .collect();
    assert!(
        false_new_29.is_empty(),
        "Expected 0 false NewProductSku warnings on 29-12, got: {false_new_29:?}"
    );
    let diffs_29: Vec<_> = r29_a
        .rows
        .iter()
        .filter(|r| r.diff.abs() > 1e-6)
        .map(|r| (r.item_id.as_str(), r.item_name.as_str(), r.prev_stock_final, r.nhap_final, r.ban_final, r.xuat_huy_final, r.closing_final, r.diff))
        .collect();
    println!("[QA Case 5A] chained off overridden 28/12 diffs ({}): {:?}", diffs_29.len(), diffs_29);
    // Chained off Case 4 (where VN102416 was overridden to closing=3.0), VN102416 carries +3.0 alongside VN100026 +1.0
    assert_eq!(r29_a.summary.matched_count, 140);
    assert_eq!(r29_a.summary.discrepancy_count, 2);
    let choux = r29_a.rows.iter().find(|r| r.item_id == "VN100026").unwrap();
    assert_eq!(choux.diff, 1.0);

    // Also verify exact 141/142 parity against store's truoc_29-12.xlsx (where VN102416 prev=0)
    let m29_raw = d29.join("PHIẾU CHÊNH LỆCH SP BÁN_truoc_29-12.xlsx");
    let prev28_raw = preview_master_workbook(&m29_raw, Some("THÁNG 12")).unwrap().day_blocks.last().unwrap().start_col;
    let r29_parity = run_reconciliation_service(
        &db_chain,
        ReconciliationRequest {
            reconcile_date: "2026-12-29".to_string(),
            source_mode: SourceMode::Excel,
            master_workbook_path: Some(m29_raw.to_string_lossy().to_string()),
            master_sheet_name: Some("THÁNG 12".to_string()),
            prev_block_start_col: Some(prev28_raw),
            nhap_paths: vec![n29.to_string_lossy().to_string()],
            sales_path: Some(s29.to_string_lossy().to_string()),
            sales_sheet_name: None,
            xuat_paths: vec![x29.to_string_lossy().to_string()],
            kitchen_loss_paths: Vec::new(),
            kiemke_path: Some(kk29.to_string_lossy().to_string()),
            overrides: HashMap::new(),
            added_master_items: Vec::new(),
        },
    )
    .unwrap();
    assert_eq!(r29_parity.summary.matched_count, 141);
    assert_eq!(r29_parity.summary.discrepancy_count, 1);
    assert_eq!(r29_parity.rows.iter().find(|r| r.item_id == "VN100026").unwrap().diff, 1.0);

    let out_case5a = tmp.join("case5_29_12_mode_a.xlsx");
    let exp5a = export_mode_a_append(&ModeAExportRequest {
        source_path: out_case4.clone(),
        output_path: out_case5a.clone(),
        sheet_name: "THÁNG 12".to_string(),
        reconcile_date: "2026-12-29".to_string(),
        prev_date_label: Some("2026-12-28".to_string()),
        existing_date_policy: ExistingDatePolicy::AppendNew,
        write_note_lech: true,
        allow_overwrite_source: false,
        rows: r29_a.rows.clone(),
        discrepancy_logs: vec![DiscrepancyLogInput {
            item_id: "VN100026".to_string(),
            item_name: "CHOUX CREAM BREAD".to_string(),
            diff_qty: 1.0,
            reason_type: "Chưa rõ lý do".to_string(),
            paired_item_id: None,
            note: "ko rõ lí do".to_string(),
            resolution_status: Some("chưa xử lý".to_string()),
            push_to_system_tasks: true,
        }],
        aliases: Vec::new(),
        prev_system_tasks: Vec::new(),
        current_system_tasks: Vec::new(),
        include_kitchen_loss_in_monthly_export: false,
    })
    .unwrap();
    assert_eq!(exp5a.written_col_range, "GB:GG");
    assert_eq!(exp5a.note_rows_written, 2);
    assert_external_links_intact(&out_case5a);
    {
        let book = umya_spreadsheet::reader::xlsx::read(&out_case5a).unwrap();
        let ws = book.sheet_by_name("THÁNG 12").unwrap();
        assert_eq!(ws.highest_column(), 189);
        assert_eq!(ws.merge_cells().len(), 62);
    }

    // 5B. Mode B SQLite Continuation (reads prev_stock from finalized 28/12)
    let r29_b = run_reconciliation_service(
        &db_chain,
        ReconciliationRequest {
            reconcile_date: "2026-12-29".to_string(),
            source_mode: SourceMode::Sqlite,
            master_workbook_path: None,
            master_sheet_name: None,
            prev_block_start_col: None,
            nhap_paths: vec![n29.to_string_lossy().to_string()],
            sales_path: Some(s29.to_string_lossy().to_string()),
            sales_sheet_name: None,
            xuat_paths: vec![x29.to_string_lossy().to_string()],
            kitchen_loss_paths: Vec::new(),
            kiemke_path: Some(kk29.to_string_lossy().to_string()),
            overrides: HashMap::new(),
            added_master_items: Vec::new(),
        },
    )
    .unwrap();
    assert_eq!(r29_b.summary.prev_source_date.as_deref(), Some("2026-12-28"));
    for r_a in &r29_a.rows {
        let r_b = r29_b.rows.iter().find(|r| r.item_id == r_a.item_id).unwrap();
        assert_eq!(r_a.prev_stock_final, r_b.prev_stock_final, "SQLite prev mismatch {}", r_a.item_id);
        assert_eq!(r_a.diff, r_b.diff, "SQLite diff mismatch {}", r_a.item_id);
    }
    let out_case5b = tmp.join("case5_29_12_mode_b.xlsx");
    let exp5b = export_mode_b_clean(&ModeBExportRequest {
        output_path: out_case5b.clone(),
        store_name: "fstore".to_string(),
        reconcile_date: "2026-12-29".to_string(),
        prev_date_label: Some("2026-12-28".to_string()),
        write_note_lech: true,
        rows: r29_b.rows.clone(),
        discrepancy_logs: Vec::new(),
    })
    .unwrap();
    assert_eq!(exp5b.written_col_range, "D:I");
    println!("[QA Case 5] PASS — 29-12 headerless sales + THEO_HANG_HOA + 0 false V3 + 141/142 + Mode A (GB:GG, 62 merges) + Mode B SQLite");

    // =========================================================================
    // CASE 6: Overwrite Idempotency (export 28/12 twice with 1 diff row)
    // =========================================================================
    let mut rows_c6 = r28.rows.clone();
    rows_c6[0].closing_final -= 1.0;
    rows_c6[0].diff = 1.0;
    let out_c6_1 = tmp.join("case6_overwrite_once.xlsx");
    let out_c6_2 = tmp.join("case6_overwrite_twice.xlsx");
    export_mode_a_append(&ModeAExportRequest {
        source_path: out_case4.clone(),
        output_path: out_c6_1.clone(),
        sheet_name: "THÁNG 12".to_string(),
        reconcile_date: "2026-12-28".to_string(),
        prev_date_label: Some("2026-12-27".to_string()),
        existing_date_policy: ExistingDatePolicy::Overwrite,
        write_note_lech: true,
        allow_overwrite_source: false,
        rows: rows_c6.clone(),
        discrepancy_logs: Vec::new(),
        aliases: Vec::new(),
        prev_system_tasks: Vec::new(),
        current_system_tasks: Vec::new(),
        include_kitchen_loss_in_monthly_export: false,
    })
    .unwrap();
    export_mode_a_append(&ModeAExportRequest {
        source_path: out_c6_1.clone(),
        output_path: out_c6_2.clone(),
        sheet_name: "THÁNG 12".to_string(),
        reconcile_date: "2026-12-28".to_string(),
        prev_date_label: Some("2026-12-27".to_string()),
        existing_date_policy: ExistingDatePolicy::Overwrite,
        write_note_lech: true,
        allow_overwrite_source: false,
        rows: rows_c6,
        discrepancy_logs: Vec::new(),
        aliases: Vec::new(),
        prev_system_tasks: Vec::new(),
        current_system_tasks: Vec::new(),
        include_kitchen_loss_in_monthly_export: false,
    })
    .unwrap();
    {
        let book = umya_spreadsheet::reader::xlsx::read(&out_c6_2).unwrap();
        let ws = book.sheet_by_name("THÁNG 12").unwrap();
        assert_eq!(ws.highest_column(), 183);
        assert_eq!(ws.merge_cells().len(), 60);
    }
    assert_eq!(count_note_rows_for_date(&out_c6_2, "NOTE LỆCH THÁNG 12", "28/12/2026"), 1);
    println!("[QA Case 6] PASS — overwrite twice stays 183 cols, 60 merges, 1 NOTE LỆCH row");

    // =========================================================================
    // CASE 7: Lifecycle FINALIZED -> DRAFT -> Auto-Draft -> Re-finalize
    // =========================================================================
    let mut draft = db_chain.reopen_finalized_as_draft("2026-12-28").unwrap();
    draft.overrides.insert(
        "VN100036".to_string(),
        OverrideInput {
            prev_stock: None,
            nhap: Some(99.0),
            ban: None,
            xuat_huy: None,
            closing_stock: None,
            reason: Some("QA draft edit".to_string()),
        },
    );
    db_chain.save_draft_session(&draft).unwrap();
    assert_eq!(db_chain.count_sessions_for_date("2026-12-28", "FINALIZED").unwrap(), 1);
    assert_eq!(db_chain.count_sessions_for_date("2026-12-28", "DRAFT").unwrap(), 1);
    let restored = db_chain.load_latest_draft().unwrap().unwrap();
    assert_eq!(restored.overrides.get("VN100036").and_then(|o| o.nhap), Some(99.0));
    finalize_and_export_service(
        &db_chain,
        FinalizeExportRequest {
            reconcile_date: "2026-12-28".to_string(),
            store_name: "fstore".to_string(),
            source_mode: SourceMode::Sqlite,
            source_workbook_path: None,
            source_sheet_name: None,
            rows: r28.rows.clone(),
            discrepancy_logs: vec![DiscrepancyLogInput {
                item_id: "VN100036".to_string(),
                item_name: "MEAT FLOSS BREAD".to_string(),
                diff_qty: 1.0,
                reason_type: "Khác".to_string(),
                paired_item_id: None,
                note: "QA log".to_string(),
                resolution_status: Some("chưa xử lý".to_string()),
                push_to_system_tasks: true,
            }],
            export_options: ExportOptions {
                mode: ExportMode::ModeBClean,
                output_path: tmp.join("case7_refinalize.xlsx").to_string_lossy().to_string(),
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
    assert_eq!(db_chain.count_sessions_for_date("2026-12-28", "FINALIZED").unwrap(), 1);
    assert_eq!(db_chain.count_sessions_for_date("2026-12-28", "DRAFT").unwrap(), 0);
    assert_eq!(db_chain.count_discrepancy_logs_for_date("2026-12-28").unwrap(), 1);
    println!("[QA Case 7] PASS — reopen, draft restore, and atomic re-finalize verified");

    // =========================================================================
    // CASE 8: Windows File-Lock (OS Error 32)
    // =========================================================================
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::fs::OpenOptionsExt;
        let locked_path = tmp.join("case8_locked.xlsx");
        fs::copy(&out_case4, &locked_path).unwrap();
        let _guard = OpenOptions::new()
            .read(true)
            .write(true)
            .share_mode(0)
            .open(&locked_path)
            .unwrap();

        let err_a = export_mode_a_append(&ModeAExportRequest {
            source_path: out_case4.clone(),
            output_path: locked_path.clone(),
            sheet_name: "THÁNG 12".to_string(),
            reconcile_date: "2026-12-28".to_string(),
            prev_date_label: None,
            existing_date_policy: ExistingDatePolicy::Overwrite,
            write_note_lech: false,
            allow_overwrite_source: false,
            rows: r28.rows.clone(),
            discrepancy_logs: Vec::new(),
            aliases: Vec::new(),
            prev_system_tasks: Vec::new(),
            current_system_tasks: Vec::new(),
            include_kitchen_loss_in_monthly_export: false,
        })
        .unwrap_err()
        .to_string();
        assert!(err_a.contains("đang được mở bởi Excel"), "unexpected lock msg A: {err_a}");

        let err_b = export_mode_b_clean(&ModeBExportRequest {
            output_path: locked_path.clone(),
            store_name: "fstore".to_string(),
            reconcile_date: "2026-12-28".to_string(),
            prev_date_label: None,
            write_note_lech: false,
            rows: r28.rows.clone(),
            discrepancy_logs: Vec::new(),
        })
        .unwrap_err()
        .to_string();
        assert!(err_b.contains("đang được mở bởi Excel"), "unexpected lock msg B: {err_b}");
        assert!(!locked_path.with_extension("fstore_stage.xlsx").exists());
        assert!(!locked_path.with_extension("fstore_tmp.xlsx").exists());
        println!("[QA Case 8] PASS — Windows file lock returned clean Vietnamese error, no leftover temp files");
    }

    // =========================================================================
    // CASE 9: Synthetic Edge Cases
    // =========================================================================
    // 9a. Wrong file in wrong slot
    let mismatch = inspect_input_file(&s28, Some(InputFileType::NhapKho)).unwrap();
    assert!(mismatch.type_mismatch);
    assert!(mismatch.warning.is_some());

    // 9b. Corrupted non-Excel file
    let bad_file = tmp.join("case9_corrupted.xlsx");
    fs::write(&bad_file, b"not an excel archive").unwrap();
    assert!(inspect_input_file(&bad_file, None).is_err());

    // 9c. Non-kitchen XH voucher + kitchen > export
    let syn_inputs = ReconcileInputs {
        master_rows: vec![MasterInputRow {
            item_id: "VN100026".to_string(),
            item_name: "CHOUX CREAM BREAD".to_string(),
            unit_id: "CAI".to_string(),
            product_group: None,
            prev_stock: 0.0,
            excel_row_index: None,
            is_new_master_item: false,
        }],
        xuat: XuatFileData {
            goods_rows: vec![RawMovementRow {
                item_id: "VN100026".to_string(),
                item_name: "CHOUX CREAM BREAD".to_string(),
                group_code: None,
                group_name: None,
                unit_id: Some("CAI".to_string()),
                quantity: 1.0,
            }],
            bom_product_rows: Vec::new(),
        },
        has_xuat_files: true,
        kitchen_loss_vouchers: vec![
            KitchenLossVoucherData {
                file_name: "XH_STORE.xlsx".to_string(),
                voucher_code: "XH_STORE".to_string(),
                voucher_date: Some("2026-12-29".to_string()),
                reason: "Hết hạn quầy".to_string(),
                status: Some("Hoàn thành".to_string()),
                is_kitchen_loss_reason: false,
                rows: vec![RawMovementRow {
                    item_id: "VN100026".to_string(),
                    item_name: "CHOUX CREAM BREAD".to_string(),
                    group_code: None,
                    group_name: None,
                    unit_id: Some("CAI".to_string()),
                    quantity: 1.0,
                }],
            },
            KitchenLossVoucherData {
                file_name: "XH_BIG.xlsx".to_string(),
                voucher_code: "XH_BIG".to_string(),
                voucher_date: Some("2026-12-29".to_string()),
                reason: "Loss Kitchen".to_string(),
                status: Some("Hoàn thành".to_string()),
                is_kitchen_loss_reason: true,
                rows: vec![RawMovementRow {
                    item_id: "VN100026".to_string(),
                    item_name: "CHOUX CREAM BREAD".to_string(),
                    group_code: None,
                    group_name: None,
                    unit_id: Some("CAI".to_string()),
                    quantity: 5.0,
                }],
            },
        ],
        ..Default::default()
    };
    let syn_core = run_reconcile_core(&syn_inputs);
    let syn_val = run_validations(&syn_inputs, &syn_core);
    assert!(syn_val.warnings.iter().any(|w| w.kind == WarningKind::NonKitchenWasteVoucher));
    assert!(syn_val.warnings.iter().any(|w| w.kind == WarningKind::KitchenLossExceedsExport));
    assert_eq!(syn_core.rows[0].xuat_huy_final, 0.0);

    // 9d. Deactivated Master item preserved across bulk_upsert_master_items
    let db9 = Database::open_in_memory().unwrap();
    db9.upsert_master_item(&MasterItem {
        id: None,
        item_id: "VN100095".to_string(),
        item_name: "BLACK FOREST CAKE".to_string(),
        unit_id: "CAI".to_string(),
        product_group: "WHOLE_CAKE".to_string(),
        sort_order: 1,
        is_active: false,
        updated_at: None,
    })
    .unwrap();
    db9.bulk_upsert_master_items(&[MasterItem {
        id: None,
        item_id: "VN100095".to_string(),
        item_name: "BLACK FOREST CAKE".to_string(),
        unit_id: "CAI".to_string(),
        product_group: "WHOLE_CAKE".to_string(),
        sort_order: 1,
        is_active: true,
        updated_at: None,
    }])
    .unwrap();
    assert!(!db9.list_master_items(false).unwrap().iter().find(|m| m.item_id == "VN100095").unwrap().is_active);

    // 9e. Multi-file Nhập kho (same file loaded twice -> doubles sum accurately)
    let r_multi = run_reconciliation_service(
        &db9,
        ReconciliationRequest {
            reconcile_date: "2026-12-28".to_string(),
            source_mode: SourceMode::Excel,
            master_workbook_path: Some(m28.to_string_lossy().to_string()),
            master_sheet_name: Some("THÁNG 12".to_string()),
            prev_block_start_col: Some(prev27),
            nhap_paths: vec![n28.to_string_lossy().to_string(), n28.to_string_lossy().to_string()],
            sales_path: Some(s28.to_string_lossy().to_string()),
            sales_sheet_name: None,
            xuat_paths: vec![x28.to_string_lossy().to_string()],
            kitchen_loss_paths: Vec::new(),
            kiemke_path: Some(kk28.to_string_lossy().to_string()),
            overrides: HashMap::new(),
            added_master_items: Vec::new(),
        },
    )
    .unwrap();
    let single_choux_nhap = r28_raw.rows.iter().find(|r| r.item_id == "VN100026").unwrap().nhap_raw;
    let double_choux_nhap = r_multi.rows.iter().find(|r| r.item_id == "VN100026").unwrap().nhap_raw;
    assert_eq!(double_choux_nhap, single_choux_nhap * 2.0);
    // Keep unused imports clean for sanity checks
    let _ = (read_nhap_file, read_kiemke_file, Data::Empty);
    println!("[QA Case 9] PASS — mismatch, corrupt file, non-kitchen/exceed, deactivate sync, multi-file nhap");
}

/// Pure synthetic edge-case tests that always execute on CI without `example/`.
#[test]
fn qa_synthetic_edge_cases() {
    let tmp = qa_tmp();

    // 1. Corrupted non-Excel file returns clean error
    let bad_file = tmp.join("ci_corrupted.xlsx");
    fs::write(&bad_file, b"not an excel archive").unwrap();
    assert!(inspect_input_file(&bad_file, None).is_err());
    let _ = fs::remove_file(&bad_file);

    // 2. Non-kitchen XH voucher + kitchen > export guardrails
    let syn_inputs = ReconcileInputs {
        master_rows: vec![MasterInputRow {
            item_id: "VN100026".to_string(),
            item_name: "CHOUX CREAM BREAD".to_string(),
            unit_id: "CAI".to_string(),
            product_group: None,
            prev_stock: 0.0,
            excel_row_index: None,
            is_new_master_item: false,
        }],
        xuat: XuatFileData {
            goods_rows: vec![RawMovementRow {
                item_id: "VN100026".to_string(),
                item_name: "CHOUX CREAM BREAD".to_string(),
                group_code: None,
                group_name: None,
                unit_id: Some("CAI".to_string()),
                quantity: 1.0,
            }],
            bom_product_rows: Vec::new(),
        },
        has_xuat_files: true,
        kitchen_loss_vouchers: vec![
            KitchenLossVoucherData {
                file_name: "XH_STORE.xlsx".to_string(),
                voucher_code: "XH_STORE".to_string(),
                voucher_date: Some("2026-12-29".to_string()),
                reason: "Hết hạn quầy".to_string(),
                status: Some("Hoàn thành".to_string()),
                is_kitchen_loss_reason: false,
                rows: vec![RawMovementRow {
                    item_id: "VN100026".to_string(),
                    item_name: "CHOUX CREAM BREAD".to_string(),
                    group_code: None,
                    group_name: None,
                    unit_id: Some("CAI".to_string()),
                    quantity: 1.0,
                }],
            },
            KitchenLossVoucherData {
                file_name: "XH_BIG.xlsx".to_string(),
                voucher_code: "XH_BIG".to_string(),
                voucher_date: Some("2026-12-29".to_string()),
                reason: "Loss Kitchen".to_string(),
                status: Some("Hoàn thành".to_string()),
                is_kitchen_loss_reason: true,
                rows: vec![RawMovementRow {
                    item_id: "VN100026".to_string(),
                    item_name: "CHOUX CREAM BREAD".to_string(),
                    group_code: None,
                    group_name: None,
                    unit_id: Some("CAI".to_string()),
                    quantity: 5.0,
                }],
            },
        ],
        ..Default::default()
    };
    let syn_core = run_reconcile_core(&syn_inputs);
    let syn_val = run_validations(&syn_inputs, &syn_core);
    assert!(syn_val.warnings.iter().any(|w| w.kind == WarningKind::NonKitchenWasteVoucher));
    assert!(syn_val.warnings.iter().any(|w| w.kind == WarningKind::KitchenLossExceedsExport));
    assert_eq!(syn_core.rows[0].xuat_huy_final, 0.0);

    // 3. Deactivated Master item stays deactivated on bulk sync
    let db = Database::open_in_memory().unwrap();
    db.upsert_master_item(&MasterItem {
        id: None,
        item_id: "VN100095".to_string(),
        item_name: "BLACK FOREST CAKE".to_string(),
        unit_id: "CAI".to_string(),
        product_group: "WHOLE_CAKE".to_string(),
        sort_order: 1,
        is_active: false,
        updated_at: None,
    })
    .unwrap();
    db.bulk_upsert_master_items(&[MasterItem {
        id: None,
        item_id: "VN100095".to_string(),
        item_name: "BLACK FOREST CAKE".to_string(),
        unit_id: "CAI".to_string(),
        product_group: "WHOLE_CAKE".to_string(),
        sort_order: 1,
        is_active: true,
        updated_at: None,
    }])
    .unwrap();
    assert!(!db.list_master_items(false).unwrap().iter().find(|m| m.item_id == "VN100095").unwrap().is_active);
}

#[test]
fn qa_dec31_end_of_month_stocktake_and_missing_inventory() {
    let d31 = ex_input().join("31-12");
    if !d31.exists() {
        eprintln!("[CI skip] missing local fixture: {}", d31.display());
        return;
    }
    let m30 = d31.join("PHIEU_CHENH_LECH_SP_BAN_20261230.xlsx");
    let n31 = d31.join("BAO_CAO_TONG_HOP_NHAP_KHO_THEO_SAN_PHAM_(31_12_2026-31_12_2026).xlsx");
    let s31 = d31.join("accounting_general_item--31_12_26.xlsx");
    let x31 = d31.join("BAO_CAO_TONG_HOP_XUAT_KHO_THEO_SAN_PHAM_(31_12_2026-31_12_2026).xlsx");
    let xh31 = d31.join("XH00010480.xlsx");
    let kk31 = d31.join("KK00004169.xlsx");

    let db = Database::open_in_memory().unwrap();
    let prev30 = preview_master_workbook(&m30, Some("THÁNG 12"))
        .unwrap()
        .day_blocks
        .last()
        .unwrap()
        .start_col;

    let base_req = ReconciliationRequest {
        reconcile_date: "2026-12-31".to_string(),
        source_mode: SourceMode::Excel,
        master_workbook_path: Some(m30.to_string_lossy().to_string()),
        master_sheet_name: Some("THÁNG 12".to_string()),
        prev_block_start_col: Some(prev30),
        nhap_paths: vec![n31.to_string_lossy().to_string()],
        sales_path: Some(s31.to_string_lossy().to_string()),
        sales_sheet_name: None,
        xuat_paths: vec![x31.to_string_lossy().to_string()],
        kitchen_loss_paths: vec![xh31.to_string_lossy().to_string()],
        kiemke_path: Some(kk31.to_string_lossy().to_string()),
        overrides: HashMap::new(),
        added_master_items: Vec::new(),
    };

    let res = run_reconciliation_service(&db, base_req.clone()).unwrap();
    assert_eq!(res.summary.total_items, 142);

    // Seed v2 filters all 15 end-of-month packaging/raw/candle rows from KK00004169
    let new_sku_warns: Vec<_> = res
        .warnings
        .iter()
        .filter(|w| w.kind == WarningKind::NewProductSku)
        .collect();
    assert!(
        new_sku_warns.is_empty(),
        "Expected 0 NewProductSku warnings on 31-12, got: {new_sku_warns:?}"
    );

    // Master-first join keeps VN300116 ALBA MINERAL WATER untouched despite VN3 prefix rule
    let alba = res.rows.iter().find(|r| r.item_id == "VN300116").unwrap();
    assert_eq!(alba.prev_stock_final, 44.0);
    assert_eq!(alba.closing_final, 40.0);
    assert_eq!(alba.diff, 4.0);

    // Exact 1 MissingFromInventory hit: VN201074 (expected 8)
    let miss_inv: Vec<_> = res
        .warnings
        .iter()
        .filter(|w| w.kind == WarningKind::MissingFromInventory)
        .collect();
    assert_eq!(miss_inv.len(), 1, "Expected 1 MissingFromInventory, got {miss_inv:?}");
    assert_eq!(miss_inv[0].item_id, "VN201074");
    assert_eq!(miss_inv[0].quantity, Some(8.0));

    // Overriding VN201074 closingStock to 8 clears the warning
    let mut ov = HashMap::new();
    ov.insert(
        "VN201074".to_string(),
        OverrideInput {
            prev_stock: None,
            nhap: None,
            ban: None,
            xuat_huy: None,
            closing_stock: Some(8.0),
            reason: Some("Bổ sung kiểm kê sót cuối tháng".to_string()),
        },
    );
    let mut ov_req = base_req;
    ov_req.overrides = ov;
    let res_fixed = run_reconciliation_service(&db, ov_req).unwrap();
    assert!(res_fixed.warnings.is_empty());
    assert_eq!(res_fixed.summary.matched_count, 138);
    assert_eq!(res_fixed.summary.discrepancy_count, 4);
}
