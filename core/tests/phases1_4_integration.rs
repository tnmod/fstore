use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

use chrono::NaiveDate;
use fstore_lib::commands::reconcile_cmd::{
    finalize_and_export_service, preview_rollover_month_service, rollover_month_workbook_service,
    run_reconciliation_service,
};
use fstore_lib::db::Database;
use fstore_lib::excel::{
    export_mode_a_append, extract_system_tasks_from_logs, preview_master_workbook,
    read_master_sheet, refresh_monthly_summary_di, rollover_month_wb, sync_kitchen_loss_matrix,
    sync_system_tasks_hp, ModeAExportRequest,
};
use fstore_lib::models::{
    DiscrepancyLogInput, ExistingDatePolicy, ExportMode, ExportOptions, FinalizeExportRequest,
    ReconciliationRequest, ReconciliationRow, RolloverMonthRequest, SkuAlias, SourceMode,
};

fn example_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join("example")
        .join("input")
}

fn make_row(code: &str, name: &str, prev: f64, nhap: f64, ban: f64, xuat_net: f64, kitchen: f64, closing: f64) -> ReconciliationRow {
    let diff = prev + nhap - ban - xuat_net - closing;
    ReconciliationRow {
        item_id: code.to_string(),
        item_name: name.to_string(),
        unit_id: "CAI".to_string(),
        product_group: "BREAD".to_string(),
        excel_row_index: Some(5),
        is_new_master_item: false,
        prev_stock_raw: prev,
        prev_stock_final: prev,
        nhap_raw: nhap,
        nhap_final: nhap,
        ban_raw: ban,
        ban_final: ban,
        xuat_huy_raw: xuat_net,
        xuat_huy_final: xuat_net,
        xuat_huy_total_raw: xuat_net + kitchen,
        xuat_huy_kitchen_raw: kitchen,
        kitchen_loss_breakdown: Vec::new(),
        closing_raw: closing,
        closing_final: closing,
        diff,
        has_zero_price_rows: false,
        sales_line_count: 1,
        unit_price: None,
        alias_breakdown: Vec::new(),
        overridden_fields: Vec::new(),
        override_reason: None,
    }
}

#[test]
fn unit_phase1_kitchen_loss_matrix_alias_overwrite_ah_repair_and_append() {
    let mut book = umya_spreadsheet::new_file();
    let ws = book.new_sheet("HỦY BÁNH BẾP T12").unwrap();
    ws.cell_mut((1, 1)).set_value("SỐ LƯỢNG HỦY BẾP THÁNG 12");
    for d in 1..=31u32 {
        ws.cell_mut((2 + d, 1)).set_value_number(d as f64);
    }
    ws.cell_mut((34, 1)).set_value("TỔNG CỘNG");
    ws.cell_mut((1, 2)).set_value("VN101991");
    ws.cell_mut((2, 2)).set_value("CREAM CHEESE MOCHI BALL (2 PCS)");
    ws.cell_mut((3, 2)).set_value_number(1.0); // Day 1
    // Simulate broken store bug =SUM(C2:N2)
    ws.cell_mut((34, 2)).set_formula("SUM(C2:N2)").set_formula_result_number(1.0);
    // Row 3 with stale day 25 value & missing AH formula
    ws.cell_mut((1, 3)).set_value("VN100026");
    ws.cell_mut((2, 3)).set_value("CHOUX CREAM BREAD");
    ws.cell_mut((27, 3)).set_value_number(99.0); // stale AA3

    let aliases = vec![SkuAlias {
        id: None,
        source_code: "VN102456".to_string(),
        target_item_id: "VN101991".to_string(),
        source_name_hint: None,
        applies_to: "ALL".to_string(),
        note: None,
        created_at: None,
    }];
    let rows = vec![
        make_row("VN102456", "XMAS MOCHI", 0.0, 0.0, 0.0, 0.0, 5.0, 0.0),
        make_row("VN109999", "NEW KITCHEN CAKE", 0.0, 0.0, 0.0, 0.0, 2.0, 0.0),
    ];
    let d25 = NaiveDate::from_ymd_opt(2026, 12, 25).unwrap();
    let (sh, written, added, totals) = sync_kitchen_loss_matrix(&mut book, d25, &rows, &aliases);
    assert_eq!(sh.as_deref(), Some("HỦY BÁNH BẾP T12"));
    assert_eq!(written, 2);
    assert_eq!(added, 1);

    let ws_after = book.sheet_by_name("HỦY BÁNH BẾP T12").unwrap();
    assert_eq!(ws_after.value((27, 2)).trim(), "5", "alias VN102456 -> VN101991 in AA2");
    assert_eq!(ws_after.cell((34, 2)).unwrap().formula(), "SUM(C2:AG2)");
    assert_eq!(ws_after.value((34, 2)).trim(), "6", "Day1(1)+Day25(5)=6");
    assert_eq!(ws_after.value((27, 3)).trim(), "", "stale AA3 must be cleared on overwrite");
    assert_eq!(ws_after.cell((34, 3)).unwrap().formula(), "SUM(C3:AG3)");
    assert_eq!(ws_after.value((1, 4)).trim(), "VN109999", "unseen SKU appended at row 4");
    assert_eq!(ws_after.value((27, 4)).trim(), "2");
    assert_eq!(ws_after.cell((34, 4)).unwrap().formula(), "SUM(C4:AG4)");
    assert_eq!(*totals.get("VN101991").unwrap(), 6.0);

    // Overwrite day 25 with empty kitchen loss -> clears AA2 and AA4 cleanly
    sync_kitchen_loss_matrix(&mut book, d25, &[], &aliases);
    let ws_cleared = book.sheet_by_name("HỦY BÁNH BẾP T12").unwrap();
    assert_eq!(ws_cleared.value((27, 2)).trim(), "");
    assert_eq!(ws_cleared.value((27, 4)).trim(), "");
    assert_eq!(ws_cleared.value((34, 2)).trim(), "1");
}

#[test]
fn unit_phase2_system_tasks_direction_optout_idempotency_and_merges() {
    let mut book = umya_spreadsheet::new_file();
    let ws = book.new_sheet("NOTE LỆCH THÁNG 12").unwrap();
    ws.cell_mut((8, 1)).set_value("NHIỆM VỤ HỆ THỐNG");
    ws.cell_mut((16, 1)).set_value("SỐ LƯỢNG");
    ws.cell_mut((8, 3)).set_value("BÁN");
    ws.cell_mut((12, 3)).set_value("BẤM");
    ws.add_merge_cells("H1:O2");
    ws.add_merge_cells("P1:P3");
    ws.add_merge_cells("H3:K3");
    ws.add_merge_cells("L3:O3");
    // Existing day 22 task in row 4
    ws.cell_mut((8, 4)).set_value("COOKIE CHOCOCHIP");
    ws.cell_mut((12, 4)).set_value("COOKIE DOUBLE CHOCO FUGDE");
    ws.cell_mut((16, 4)).set_value_number(1.0);
    ws.add_merge_cells("H4:K4");
    ws.add_merge_cells("L4:O4");

    let rows = vec![
        make_row("VN101825", "PEANUT CRUMBLE BREAD", 0.0, 5.0, 0.0, 0.0, 0.0, 4.0), // +1 missing -> BẤM
        make_row("VN100228", "HOT DOG BREAD", 0.0, 5.0, 0.0, 0.0, 0.0, 6.0),        // -1 surplus -> BÁN
    ];
    let logs_checked = vec![
        DiscrepancyLogInput {
            item_id: "VN101825".to_string(),
            item_name: "PEANUT CRUMBLE BREAD".to_string(),
            diff_qty: 1.0,
            reason_type: "Bán nhầm mã".to_string(),
            paired_item_id: Some("VN100228".to_string()),
            note: "test".to_string(),
            resolution_status: Some("chưa xử lý".to_string()),
            push_to_system_tasks: true,
        },
        DiscrepancyLogInput {
            item_id: "VN100228".to_string(),
            item_name: "HOT DOG BREAD".to_string(),
            diff_qty: -1.0,
            reason_type: "Bán nhầm mã".to_string(),
            paired_item_id: Some("VN101825".to_string()),
            note: "test".to_string(),
            resolution_status: Some("chưa xử lý".to_string()),
            push_to_system_tasks: true,
        },
    ];
    let tasks = extract_system_tasks_from_logs(&rows, &logs_checked);
    assert_eq!(tasks.len(), 1);
    assert_eq!(tasks[0].sell_name, "HOT DOG BREAD", "-1 -> BÁN");
    assert_eq!(tasks[0].press_name, "PEANUT CRUMBLE BREAD", "+1 -> BẤM");
    assert_eq!(tasks[0].qty, 1.0);

    // Export day 23 once
    assert_eq!(sync_system_tasks_hp(&mut book, "NOTE LỆCH THÁNG 12", &[], &tasks), 1);
    // Re-export day 23 (overwrite idempotency) -> still only 2 total rows (day 22 + day 23)
    assert_eq!(sync_system_tasks_hp(&mut book, "NOTE LỆCH THÁNG 12", &tasks, &tasks), 1);
    let ws2 = book.sheet_by_name("NOTE LỆCH THÁNG 12").unwrap();
    assert_eq!(ws2.value((8, 4)), "COOKIE CHOCOCHIP");
    assert_eq!(ws2.value((8, 5)), "HOT DOG BREAD");
    assert_eq!(ws2.value((12, 5)), "PEANUT CRUMBLE BREAD");
    assert_eq!(ws2.value((16, 5)), "1");
    assert_eq!(ws2.value((8, 6)).trim(), "");
    assert!(ws2.merge_cells().iter().any(|m| m.range() == "H5:K5"));
    assert!(ws2.merge_cells().iter().any(|m| m.range() == "L5:O5"));

    // Uncheck push_to_system_tasks -> removes ONLY day 23, keeps day 22
    let mut logs_unchecked = logs_checked.clone();
    for l in &mut logs_unchecked {
        l.push_to_system_tasks = false;
    }
    let no_tasks = extract_system_tasks_from_logs(&rows, &logs_unchecked);
    assert!(no_tasks.is_empty());
    assert_eq!(sync_system_tasks_hp(&mut book, "NOTE LỆCH THÁNG 12", &tasks, &no_tasks), 0);
    let ws3 = book.sheet_by_name("NOTE LỆCH THÁNG 12").unwrap();
    assert_eq!(ws3.value((8, 4)), "COOKIE CHOCOCHIP", "day 22 preserved");
    assert_eq!(ws3.value((8, 5)).trim(), "", "day 23 removed cleanly");
}

#[test]
fn unit_phase3_monthly_summary_di_net_vs_legacy_and_headers() {
    let mut book = umya_spreadsheet::new_file();
    let ws = book.sheet_by_name_mut("Sheet1").unwrap();
    ws.set_name("THÁNG 1");
    ws.cell_mut((1, 5)).set_value("VN101694");
    ws.cell_mut((2, 5)).set_value("BRIOCHE BREAD");
    ws.cell_mut((3, 5)).set_value("CAI");
    // Out-of-order day blocks: put Jan 2 first (J:O), Jan 1 second (P:U)
    for (sc, d) in [(10u32, 2u32), (16u32, 1u32)] {
        ws.cell_mut((sc, 3)).set_value("SỐ LƯỢNG TỒN NGÀY HÔM TRƯỚC");
        ws.cell_mut((sc + 5, 3)).set_value("CHÊNH LỆCH");
        let rec = NaiveDate::from_ymd_opt(2027, 1, d).unwrap();
        let prev = rec - chrono::Duration::days(1);
        let base = NaiveDate::from_ymd_opt(1899, 12, 30).unwrap();
        ws.cell_mut((sc, 2)).set_value_number((prev - base).num_days() as f64);
        ws.cell_mut((sc + 1, 2)).set_value_number((rec - base).num_days() as f64);
    }
    // Day 2 (J:O): prev=10, nhap=5, ban=8, xuat_net=2, close=5
    ws.cell_mut((10, 5)).set_value_number(10.0);
    ws.cell_mut((11, 5)).set_value_number(5.0);
    ws.cell_mut((12, 5)).set_value_number(8.0);
    ws.cell_mut((13, 5)).set_value_number(2.0);
    ws.cell_mut((14, 5)).set_value_number(5.0);
    // Day 1 (P:U): prev=12, nhap=4, ban=6, xuat_net=0, close=10
    ws.cell_mut((16, 5)).set_value_number(12.0);
    ws.cell_mut((17, 5)).set_value_number(4.0);
    ws.cell_mut((18, 5)).set_value_number(6.0);
    ws.cell_mut((19, 5)).set_value_number(0.0);
    ws.cell_mut((20, 5)).set_value_number(10.0);

    let mut kitchen_totals = HashMap::new();
    kitchen_totals.insert("VN101694".to_string(), 7.0);

    // Net mode (default)
    let jan1 = NaiveDate::from_ymd_opt(2027, 1, 1).unwrap();
    let updated = refresh_monthly_summary_di(&mut book, "THÁNG 1", jan1, false, &kitchen_totals);
    assert_eq!(updated, 1);
    let w = book.sheet_by_name("THÁNG 1").unwrap();
    assert_eq!(w.value((4, 1)), "THÁNG 1/2027");
    assert_eq!(w.value((4, 3)), "TỒN 31/12");
    assert_eq!(w.value((4, 5)), "12", "D must come from earliest day (Jan 1)");
    assert_eq!(w.value((5, 5)), "9");
    assert_eq!(w.value((6, 5)), "14");
    assert_eq!(w.value((7, 5)), "2", "Net mode excludes kitchen loss");
    assert_eq!(w.value((8, 5)), "5", "H must come from latest day (Jan 2)");
    assert_eq!(w.cell((9, 5)).unwrap().formula(), "D5+E5-F5-G5-H5");
    assert_eq!(w.value((9, 5)), "0");

    // Legacy mode (Gross + Kitchen Loss)
    refresh_monthly_summary_di(&mut book, "THÁNG 1", jan1, true, &kitchen_totals);
    let w2 = book.sheet_by_name("THÁNG 1").unwrap();
    assert_eq!(w2.value((7, 5)), "9", "Legacy G = 2 + 7 = 9");
    assert_eq!(w2.value((9, 5)), "-7", "Legacy I = -7");

    // Leap year Feb header check (2024-03-01 -> TỒN 29/02)
    refresh_monthly_summary_di(
        &mut book,
        "THÁNG 1",
        NaiveDate::from_ymd_opt(2024, 3, 1).unwrap(),
        false,
        &kitchen_totals,
    );
    assert_eq!(book.sheet_by_name("THÁNG 1").unwrap().value((4, 3)), "TỒN 29/02");
    // Non-leap Feb header check (2027-03-01 -> TỒN 28/02)
    refresh_monthly_summary_di(
        &mut book,
        "THÁNG 1",
        NaiveDate::from_ymd_opt(2027, 3, 1).unwrap(),
        false,
        &kitchen_totals,
    );
    assert_eq!(book.sheet_by_name("THÁNG 1").unwrap().value((4, 3)), "TỒN 28/02");
}

#[test]
fn real_data_ab_matrix_phases_1_to_4() {
    let root = example_root();
    let m23 = root.join("23-12").join("PHIẾU CHÊNH LỆCH SP BÁN_truoc_23-12.xlsx");
    if !m23.exists() {
        eprintln!("Skipping real_data_ab_matrix_phases_1_to_4: example/input not present");
        return;
    }

    let tmp = std::env::temp_dir().join("fstore_phases1_4_test");
    let _ = fs::remove_dir_all(&tmp);
    fs::create_dir_all(&tmp).unwrap();

    // -------------------------------------------------------------------------
    // Phase 1 on real 23/12 (XH00010287 -> col Y) and 25/12 (XH00010330 -> col AA)
    // -------------------------------------------------------------------------
    let db = Database::open_in_memory().unwrap();
    db.upsert_sku_alias(&SkuAlias {
        id: None,
        source_code: "VN102456".to_string(),
        target_item_id: "VN101991".to_string(),
        source_name_hint: None,
        applies_to: "ALL".to_string(),
        note: None,
        created_at: None,
    })
    .unwrap();

    let r23 = run_reconciliation_service(
        &db,
        ReconciliationRequest {
            reconcile_date: "2026-12-23".to_string(),
            source_mode: SourceMode::Excel,
            master_workbook_path: Some(m23.to_string_lossy().to_string()),
            master_sheet_name: Some("THÁNG 12".to_string()),
            prev_block_start_col: None,
            nhap_paths: vec![root.join("23-12").join("BAO_CAO_TONG_HOP_NHAP_KHO_THEO_SAN_PHAM_(23_12_2026-23_12_2026).xlsx").to_string_lossy().to_string()],
            sales_path: Some(root.join("23-12").join("accounting_general_item--23_12_26.xlsx").to_string_lossy().to_string()),
            sales_sheet_name: None,
            xuat_paths: vec![root.join("23-12").join("BAO_CAO_TONG_HOP_XUAT_KHO_THEO_SAN_PHAM_(23_12_2026-23_12_2026).xlsx").to_string_lossy().to_string()],
            kitchen_loss_paths: vec![root.join("23-12").join("XH00010287.xlsx").to_string_lossy().to_string()],
            kiemke_path: Some(root.join("23-12").join("kiem ke.xlsx").to_string_lossy().to_string()),
            overrides: HashMap::new(),
            added_master_items: Vec::new(),
        },
    )
    .unwrap();

    let out23 = tmp.join("p1_23_12.xlsx");
    let logs23 = vec![
        DiscrepancyLogInput {
            item_id: "VN101825".to_string(),
            item_name: "PEANUT CRUMBLE BREAD".to_string(),
            diff_qty: 1.0,
            reason_type: "Bán nhầm mã".to_string(),
            paired_item_id: Some("VN100228".to_string()),
            note: "Bấm nhầm".to_string(),
            resolution_status: Some("chưa xử lý".to_string()),
            push_to_system_tasks: true,
        },
        DiscrepancyLogInput {
            item_id: "VN100228".to_string(),
            item_name: "HOT DOG BREAD".to_string(),
            diff_qty: -1.0,
            reason_type: "Bán nhầm mã".to_string(),
            paired_item_id: Some("VN101825".to_string()),
            note: "Bấm nhầm".to_string(),
            resolution_status: Some("chưa xử lý".to_string()),
            push_to_system_tasks: true,
        },
    ];
    let f23 = finalize_and_export_service(
        &db,
        FinalizeExportRequest {
            reconcile_date: "2026-12-23".to_string(),
            store_name: "fstore".to_string(),
            source_mode: SourceMode::Excel,
            source_workbook_path: Some(m23.to_string_lossy().to_string()),
            source_sheet_name: Some("THÁNG 12".to_string()),
            rows: r23.rows.clone(),
            discrepancy_logs: logs23,
            export_options: ExportOptions {
                mode: ExportMode::ModeAAppend,
                output_path: out23.to_string_lossy().to_string(),
                source_workbook_path: Some(m23.to_string_lossy().to_string()),
                source_sheet_name: Some("THÁNG 12".to_string()),
                existing_date_policy: ExistingDatePolicy::Overwrite,
                write_note_lech: true,
                allow_overwrite_source: false,
                prev_date_label: r23.summary.prev_source_date.clone(),
                include_kitchen_loss_in_monthly_export: false,
            },
        },
    )
    .unwrap();
    assert_eq!(f23.kitchen_loss_sheet_name.as_deref(), Some("HỦY BÁNH BẾP T12"));
    assert_eq!(f23.kitchen_loss_rows_written, 3, "XH00010287 has 3 SKUs");
    assert_eq!(f23.system_tasks_written, 1);

    // Check 23/12 col Y (25) values & AH formula repair
    {
        let book = umya_spreadsheet::reader::xlsx::read(&out23).unwrap();
        let h = book.sheet_by_name("HỦY BÁNH BẾP T12").unwrap();
        let mut by_code = HashMap::new();
        for r in 2..=h.highest_row() {
            let code = h.value((1, r)).trim().to_uppercase();
            if !code.is_empty() {
                by_code.insert(code, (h.value((25, r)), h.cell((34, r)).unwrap().formula().to_string()));
            }
        }
        assert_eq!(by_code.get("VN102173").unwrap().0, "1");
        assert_eq!(by_code.get("VN100026").unwrap().0, "1");
        assert_eq!(by_code.get("VN101694").unwrap().0, "1");
        assert_eq!(by_code.get("VN102450").unwrap().1, "SUM(C56:AG56)");
    }

    // 25/12 (XH00010330 -> col AA with alias VN102456 -> VN101991)
    let m25 = root.join("25-12").join("PHIẾU CHÊNH LỆCH SP BÁN_truoc_25-12.xlsx");
    let r25 = run_reconciliation_service(
        &db,
        ReconciliationRequest {
            reconcile_date: "2026-12-25".to_string(),
            source_mode: SourceMode::Excel,
            master_workbook_path: Some(m25.to_string_lossy().to_string()),
            master_sheet_name: Some("THÁNG 12".to_string()),
            prev_block_start_col: None,
            nhap_paths: vec![root.join("25-12").join("BAO_CAO_TONG_HOP_NHAP_KHO_THEO_SAN_PHAM_(25_12_2026-25_12_2026).xlsx").to_string_lossy().to_string()],
            sales_path: Some(root.join("25-12").join("accounting_general_item--25_12_26.xlsx").to_string_lossy().to_string()),
            sales_sheet_name: None,
            xuat_paths: vec![root.join("25-12").join("BAO_CAO_TONG_HOP_XUAT_KHO_THEO_SAN_PHAM_(25_12_2026-25_12_2026).xlsx").to_string_lossy().to_string()],
            kitchen_loss_paths: vec![root.join("25-12").join("XH00010330.xlsx").to_string_lossy().to_string()],
            kiemke_path: Some(root.join("25-12").join("KK00004108.xlsx").to_string_lossy().to_string()),
            overrides: HashMap::new(),
            added_master_items: Vec::new(),
        },
    )
    .unwrap();
    let out25 = tmp.join("p1_25_12.xlsx");
    let f25 = finalize_and_export_service(
        &db,
        FinalizeExportRequest {
            reconcile_date: "2026-12-25".to_string(),
            store_name: "fstore".to_string(),
            source_mode: SourceMode::Excel,
            source_workbook_path: Some(m25.to_string_lossy().to_string()),
            source_sheet_name: Some("THÁNG 12".to_string()),
            rows: r25.rows.clone(),
            discrepancy_logs: Vec::new(),
            export_options: ExportOptions {
                mode: ExportMode::ModeAAppend,
                output_path: out25.to_string_lossy().to_string(),
                source_workbook_path: Some(m25.to_string_lossy().to_string()),
                source_sheet_name: Some("THÁNG 12".to_string()),
                existing_date_policy: ExistingDatePolicy::Overwrite,
                write_note_lech: true,
                allow_overwrite_source: false,
                prev_date_label: r25.summary.prev_source_date.clone(),
                include_kitchen_loss_in_monthly_export: false,
            },
        },
    )
    .unwrap();
    assert_eq!(f25.kitchen_loss_rows_written, 4);
    {
        let book = umya_spreadsheet::reader::xlsx::read(&out25).unwrap();
        let h = book.sheet_by_name("HỦY BÁNH BẾP T12").unwrap();
        let mut aa = HashMap::new();
        for r in 2..=h.highest_row() {
            aa.insert(h.value((1, r)).trim().to_uppercase(), h.value((27, r)));
        }
        assert_eq!(aa.get("VN100026").map(|s| s.as_str()), Some("2"));
        assert_eq!(aa.get("VN101825").map(|s| s.as_str()), Some("11"));
        assert_eq!(aa.get("VN101991").map(|s| s.as_str()), Some("5"), "alias VN102456 -> VN101991");
        assert_eq!(aa.get("VN102131").map(|s| s.as_str()), Some("5"));
    }

    // -------------------------------------------------------------------------
    // Phase 4: Rollover THÁNG 12 -> THÁNG 1/2027 + immediate Day 1 reconcile
    // -------------------------------------------------------------------------
    let out_ref = root.join("OUTPUT_PHIẾU CHÊNH LỆCH SP BÁN.xlsx");
    let preview = preview_rollover_month_service(
        out_ref.to_string_lossy().to_string(),
        Some("THÁNG 12".to_string()),
        None,
        None,
    )
    .unwrap();
    assert_eq!(preview.source_month, 12);
    assert_eq!(preview.target_month, 1);
    assert_eq!(preview.target_year, 2027);
    assert_eq!(preview.sku_count, 142);
    assert!(!preview.already_exists);

    let rolled = tmp.join("rolled_2027_01.xlsx");
    let r_res = rollover_month_workbook_service(
        &db,
        RolloverMonthRequest {
            source_workbook_path: out_ref.to_string_lossy().to_string(),
            output_path: rolled.to_string_lossy().to_string(),
            source_sheet_name: Some("THÁNG 12".to_string()),
            target_month: 1,
            target_year: 2027,
            allow_overwrite_source: false,
            use_sqlite_closing: false,
        },
    )
    .unwrap();
    assert_eq!(r_res.target_sheet_name, "THÁNG 1");
    assert_eq!(r_res.target_note_sheet_name, "NOTE LỆCH THÁNG 1");
    assert_eq!(r_res.target_kitchen_sheet_name, "HỦY BÁNH BẾP T1");

    // Duplicate-month guard
    let dup_err = rollover_month_wb(
        &rolled,
        &tmp.join("rolled_dup.xlsx"),
        Some("THÁNG 12"),
        1,
        2027,
        false,
        None,
    )
    .unwrap_err()
    .to_string();
    assert!(dup_err.contains("đã tồn tại"), "unexpected dup err: {dup_err}");

    // Verify year-aware preview picks THÁNG 1 (2027) as latest and reads closing stocks from col J
    let p_after = preview_master_workbook(&rolled, None).unwrap();
    assert_eq!(p_after.selected_sheet, "THÁNG 1");
    let day1_open = read_master_sheet(&rolled, "THÁNG 1", 10).unwrap();
    assert_eq!(day1_open.len(), 142);
    let dec29_closing = read_master_sheet(&out_ref, "THÁNG 12", 184).unwrap();
    for (o, c) in day1_open.iter().zip(dec29_closing.iter()) {
        assert_eq!(o.item_id, c.item_id);
        assert_eq!(o.prev_stock, c.prev_stock, "carry-forward mismatch for {}", o.item_id);
    }

    // Simulated Day 1 (2027-01-01) export onto rolled-over workbook
    let mut jan1_rows = Vec::new();
    for m in &day1_open {
        jan1_rows.push(make_row(&m.item_id, &m.item_name, m.prev_stock, 2.0, 1.0, 0.0, if m.item_id == "VN100026" { 1.0 } else { 0.0 }, m.prev_stock + 1.0));
    }
    let out_jan1 = tmp.join("rolled_2027_01_day1.xlsx");
    let j1_res = export_mode_a_append(&ModeAExportRequest {
        source_path: rolled.clone(),
        output_path: out_jan1.clone(),
        sheet_name: "THÁNG 1".to_string(),
        reconcile_date: "2027-01-01".to_string(),
        prev_date_label: Some("2026-12-31".to_string()),
        existing_date_policy: ExistingDatePolicy::Overwrite,
        write_note_lech: true,
        allow_overwrite_source: false,
        rows: jan1_rows,
        discrepancy_logs: Vec::new(),
        aliases: Vec::new(),
        prev_system_tasks: Vec::new(),
        current_system_tasks: Vec::new(),
        include_kitchen_loss_in_monthly_export: false,
    })
    .unwrap();
    assert_eq!(j1_res.written_col_range, "J:O");
    assert_eq!(j1_res.kitchen_loss_sheet_name.as_deref(), Some("HỦY BÁNH BẾP T1"));
    assert_eq!(j1_res.kitchen_loss_rows_written, 1);
    assert_eq!(j1_res.monthly_summary_rows_updated, 142);

    // Re-export Day 1 over rolled workbook & verify NOTE LỆCH A:E never collides with A3:A7 or duplicates
    let out_jan1_2 = tmp.join("rolled_2027_01_day1_twice.xlsx");
    let mut jan1_rows_diff = jan1_rows_for_note_test(&day1_open);
    let _ = export_mode_a_append(&ModeAExportRequest {
        source_path: rolled.clone(),
        output_path: out_jan1_2.clone(),
        sheet_name: "THÁNG 1".to_string(),
        reconcile_date: "2027-01-01".to_string(),
        prev_date_label: Some("2026-12-31".to_string()),
        existing_date_policy: ExistingDatePolicy::Overwrite,
        write_note_lech: true,
        allow_overwrite_source: false,
        rows: jan1_rows_diff.clone(),
        discrepancy_logs: Vec::new(),
        aliases: Vec::new(),
        prev_system_tasks: Vec::new(),
        current_system_tasks: Vec::new(),
        include_kitchen_loss_in_monthly_export: false,
    })
    .unwrap();
    let _ = export_mode_a_append(&ModeAExportRequest {
        source_path: out_jan1_2.clone(),
        output_path: out_jan1_2.clone(),
        sheet_name: "THÁNG 1".to_string(),
        reconcile_date: "2027-01-01".to_string(),
        prev_date_label: Some("2026-12-31".to_string()),
        existing_date_policy: ExistingDatePolicy::Overwrite,
        write_note_lech: true,
        allow_overwrite_source: true,
        rows: std::mem::take(&mut jan1_rows_diff),
        discrepancy_logs: Vec::new(),
        aliases: Vec::new(),
        prev_system_tasks: Vec::new(),
        current_system_tasks: Vec::new(),
        include_kitchen_loss_in_monthly_export: false,
    })
    .unwrap();
    {
        let b = umya_spreadsheet::reader::xlsx::read(&out_jan1_2).unwrap();
        let n = b.sheet_by_name("NOTE LỆCH THÁNG 1").unwrap();
        assert_eq!(n.value((1, 4)).trim(), "", "A3:A7 header merge must stay clean");
        assert_eq!(n.value((1, 8)).trim(), "01/01/2027", "first data row must start at row 8");
        assert_eq!(n.value((1, 9)).trim(), "01/01/2027");
        assert_eq!(n.value((1, 10)).trim(), "", "double overwrite must not duplicate A:E rows");
    }

    // Confirm externalLinks preserved on rolled workbook too
    let zf = fs::File::open(&out_jan1).unwrap();
    let mut zip = zip::ZipArchive::new(zf).unwrap();
    assert!(zip.by_name("xl/externalLinks/externalLink1.xml").is_ok());

    let _ = fs::remove_dir_all(&tmp);
}

fn jan1_rows_for_note_test(day1_open: &[fstore_lib::excel::MasterSheetRow]) -> Vec<ReconciliationRow> {
    day1_open
        .iter()
        .map(|m| {
            let diff = if m.item_id == "VN101825" {
                1.0
            } else if m.item_id == "VN100228" {
                -1.0
            } else {
                0.0
            };
            make_row(
                &m.item_id,
                &m.item_name,
                m.prev_stock,
                2.0,
                1.0,
                0.0,
                0.0,
                m.prev_stock + 1.0 - diff,
            )
        })
        .collect()
}
