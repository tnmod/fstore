use std::collections::HashMap;
use std::path::PathBuf;

use fstore_lib::commands::reconcile_cmd::run_reconciliation_service;
use fstore_lib::db::Database;
use fstore_lib::excel::{inspect_input_file, preview_master_workbook};
use fstore_lib::models::{InputFileType, ReconciliationRequest, SourceMode, WarningKind};

fn dec23_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../example/input/23-12")
}

#[test]
fn test_dec23_full_reconciliation_with_kitchen_loss_and_kk_format() {
    let dir = dec23_dir();
    if !dir.exists() {
        eprintln!("[CI skip] missing local fixture dir: {}", dir.display());
        return;
    }
    let master_path = dir.join("PHIẾU CHÊNH LỆCH SP BÁN_truoc_23-12.xlsx");
    let nhap_path = dir.join("BAO_CAO_TONG_HOP_NHAP_KHO_THEO_SAN_PHAM_(23_12_2026-23_12_2026).xlsx");
    let sales_path = dir.join("accounting_general_item--23_12_26.xlsx");
    let xuat_path = dir.join("BAO_CAO_TONG_HOP_XUAT_KHO_THEO_SAN_PHAM_(23_12_2026-23_12_2026).xlsx");
    let kitchen_path = dir.join("XH00010287.xlsx");
    let kiemke_path = dir.join("kiem ke.xlsx");

    for p in [
        &master_path,
        &nhap_path,
        &sales_path,
        &xuat_path,
        &kitchen_path,
        &kiemke_path,
    ] {
        assert!(p.exists(), "missing 23-12 input file: {}", p.display());
    }

    // Verify auto-classification of all 6 files
    assert_eq!(
        inspect_input_file(&master_path, None)
            .unwrap()
            .detected_file_type,
        InputFileType::MasterWorkbook
    );
    assert_eq!(
        inspect_input_file(&nhap_path, None)
            .unwrap()
            .detected_file_type,
        InputFileType::NhapKho
    );
    assert_eq!(
        inspect_input_file(&sales_path, None)
            .unwrap()
            .detected_file_type,
        InputFileType::SalesPos
    );
    assert_eq!(
        inspect_input_file(&xuat_path, None)
            .unwrap()
            .detected_file_type,
        InputFileType::XuatHuy
    );
    assert_eq!(
        inspect_input_file(&kitchen_path, None)
            .unwrap()
            .detected_file_type,
        InputFileType::KitchenLoss
    );
    assert_eq!(
        inspect_input_file(&kiemke_path, None)
            .unwrap()
            .detected_file_type,
        InputFileType::KiemKe
    );

    let preview = preview_master_workbook(&master_path, Some("THÁNG 12")).unwrap();
    let dec22_block = preview.day_blocks.last().unwrap();
    assert_eq!(dec22_block.date.as_deref(), Some("2026-12-22"));

    let db = Database::open_in_memory().unwrap();
    let res = run_reconciliation_service(
        &db,
        ReconciliationRequest {
            reconcile_date: "2026-12-23".to_string(),
            source_mode: SourceMode::Excel,
            master_workbook_path: Some(master_path.to_string_lossy().to_string()),
            master_sheet_name: Some("THÁNG 12".to_string()),
            prev_block_start_col: Some(dec22_block.start_col),
            nhap_paths: vec![nhap_path.to_string_lossy().to_string()],
            sales_path: Some(sales_path.to_string_lossy().to_string()),
            sales_sheet_name: None,
            xuat_paths: vec![xuat_path.to_string_lossy().to_string()],
            kitchen_loss_paths: vec![kitchen_path.to_string_lossy().to_string()],
            kiemke_path: Some(kiemke_path.to_string_lossy().to_string()),
            overrides: HashMap::new(),
            added_master_items: Vec::new(),
        },
    )
    .unwrap();

    assert_eq!(res.summary.total_items, 142);

    let find = |code: &str| {
        res.rows
            .iter()
            .find(|r| r.item_id == code)
            .unwrap_or_else(|| panic!("missing row {code}"))
    };

    // Kitchen Loss items from XH00010287 subtracted cleanly -> xuat_huy = 0, diff = 0
    for code in ["VN102173", "VN100026", "VN101694"] {
        let r = find(code);
        assert_eq!(r.xuat_huy_total_raw, 1.0, "{code} xuat_huy_total_raw");
        assert_eq!(r.xuat_huy_kitchen_raw, 1.0, "{code} xuat_huy_kitchen_raw");
        assert_eq!(r.xuat_huy_raw, 0.0, "{code} xuat_huy_raw");
        assert_eq!(r.xuat_huy_final, 0.0, "{code} xuat_huy_final");
        assert_eq!(r.diff, 0.0, "{code} diff");
        assert_eq!(r.kitchen_loss_breakdown.len(), 1, "{code} breakdown");
        assert_eq!(r.kitchen_loss_breakdown[0].voucher_code, "XH00010287");
        assert_eq!(r.kitchen_loss_breakdown[0].reason, "Loss Kitchen");
        assert_eq!(r.kitchen_loss_breakdown[0].quantity, 1.0);
    }

    // Pound Cake aliases: VN102159 -> VN201074, VN102160 -> VN201075
    let pc_caramel = find("VN201074");
    assert_eq!(pc_caramel.ban_final, 4.0);
    assert_eq!(pc_caramel.diff, 0.0);

    let pc_choco = find("VN201075");
    assert_eq!(pc_choco.ban_final, 4.0);
    assert_eq!(pc_choco.diff, 0.0);

    // ST* combo parent codes must be excluded (no NewProductSku warnings for them)
    assert!(
        !res.warnings.iter().any(|w| w.kind == WarningKind::NewProductSku
            && (w.item_id == "ST100406" || w.item_id == "ST100375")),
        "ST* combo parent SKUs must be excluded, got warnings: {:?}",
        res.warnings
            .iter()
            .filter(|w| w.item_id.starts_with("ST"))
            .collect::<Vec<_>>()
    );

    // Complete 6-file dataset must emit zero kitchen-loss guardrail warnings
    assert!(
        !res.warnings.iter().any(|w| matches!(
            w.kind,
            WarningKind::MissingExportReportForKitchenLoss
                | WarningKind::KitchenLossExceedsExport
                | WarningKind::NonKitchenWasteVoucher
        )),
        "unexpected kitchen-loss warnings: {:?}",
        res.warnings
    );
}

#[test]
fn test_dec23_kitchen_loss_without_export_summary_warns_and_clamps_zero() {
    let dir = dec23_dir();
    if !dir.exists() {
        eprintln!("[CI skip] missing local fixture dir: {}", dir.display());
        return;
    }
    let master_path = dir.join("PHIẾU CHÊNH LỆCH SP BÁN_truoc_23-12.xlsx");
    let nhap_path = dir.join("BAO_CAO_TONG_HOP_NHAP_KHO_THEO_SAN_PHAM_(23_12_2026-23_12_2026).xlsx");
    let sales_path = dir.join("accounting_general_item--23_12_26.xlsx");
    let kitchen_path = dir.join("XH00010287.xlsx");
    let kiemke_path = dir.join("kiem ke.xlsx");

    let preview = preview_master_workbook(&master_path, Some("THÁNG 12")).unwrap();
    let dec22_block = preview.day_blocks.last().unwrap();

    let db = Database::open_in_memory().unwrap();
    let res = run_reconciliation_service(
        &db,
        ReconciliationRequest {
            reconcile_date: "2026-12-23".to_string(),
            source_mode: SourceMode::Excel,
            master_workbook_path: Some(master_path.to_string_lossy().to_string()),
            master_sheet_name: Some("THÁNG 12".to_string()),
            prev_block_start_col: Some(dec22_block.start_col),
            nhap_paths: vec![nhap_path.to_string_lossy().to_string()],
            sales_path: Some(sales_path.to_string_lossy().to_string()),
            sales_sheet_name: None,
            xuat_paths: Vec::new(),
            kitchen_loss_paths: vec![kitchen_path.to_string_lossy().to_string()],
            kiemke_path: Some(kiemke_path.to_string_lossy().to_string()),
            overrides: HashMap::new(),
            added_master_items: Vec::new(),
        },
    )
    .unwrap();

    assert!(
        res.warnings
            .iter()
            .any(|w| w.kind == WarningKind::MissingExportReportForKitchenLoss),
        "expected MissingExportReportForKitchenLoss warning"
    );
    assert!(
        !res.warnings
            .iter()
            .any(|w| w.kind == WarningKind::KitchenLossExceedsExport),
        "should not spam per-item KitchenLossExceedsExport when export report itself is missing"
    );

    for code in ["VN102173", "VN100026", "VN101694"] {
        let r = res.rows.iter().find(|r| r.item_id == code).unwrap();
        assert_eq!(r.xuat_huy_final, 0.0, "{code} must be clamped to 0 (never negative)");
    }
}
