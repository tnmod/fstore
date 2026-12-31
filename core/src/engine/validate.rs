use std::collections::HashSet;

use crate::engine::normalize::token_similarity;
use crate::engine::reconcile::{ReconcileCoreOutput, ReconcileInputs};
use crate::models::{MiskeyPairSuggestion, ValidationWarning, WarningKind};

#[derive(Debug, Clone)]
pub struct ValidationOutput {
    pub warnings: Vec<ValidationWarning>,
    pub pair_suggestions: Vec<MiskeyPairSuggestion>,
}

fn is_non_integer(val: f64) -> bool {
    (val - val.round()).abs() > 1e-6
}

fn round1(val: f64) -> f64 {
    (val * 10.0).round() / 10.0
}

fn round6(val: f64) -> f64 {
    let r = (val * 1e6).round() / 1e6;
    if r == 0.0 {
        0.0
    } else {
        r
    }
}

pub fn run_validations(inputs: &ReconcileInputs, core: &ReconcileCoreOutput) -> ValidationOutput {
    let mut warnings: Vec<ValidationWarning> = Vec::new();
    let mut seq: usize = 0;
    let mut next_id = |prefix: &str| {
        seq += 1;
        format!("{prefix}-{seq}")
    };

    // -------------------------------------------------------------------------
    // V0: Kitchen Loss voucher guardrails
    // -------------------------------------------------------------------------
    let export_report_present = inputs.has_xuat_files || !inputs.xuat.goods_rows.is_empty();

    for voucher in &inputs.kitchen_loss_vouchers {
        if !voucher.is_kitchen_loss_reason {
            let reason_disp = if voucher.reason.trim().is_empty() {
                "không rõ lý do"
            } else {
                voucher.reason.trim()
            };
            warnings.push(ValidationWarning {
                id: next_id("V0-NONK"),
                kind: WarningKind::NonKitchenWasteVoucher,
                severity: "WARN".to_string(),
                item_id: voucher.voucher_code.clone(),
                item_name: voucher.file_name.clone(),
                source: "KITCHEN_LOSS".to_string(),
                message: format!(
                    "Phiếu {} ({}) có lý do '{}' — không phải hủy bếp (Loss Kitchen) nên hệ thống KHÔNG tự trừ khỏi cột Xuất hủy. Vui lòng kiểm tra lại.",
                    voucher.voucher_code, voucher.file_name, reason_disp
                ),
                quantity: None,
                unit_id: None,
                master_name: None,
                file_name_value: Some(voucher.reason.clone()),
                suggested_master_code: None,
                suggested_master_name: None,
                similarity: None,
            });
        }
    }

    let valid_kitchen_vouchers: Vec<&str> = inputs
        .kitchen_loss_vouchers
        .iter()
        .filter(|v| v.is_kitchen_loss_reason)
        .map(|v| v.voucher_code.as_str())
        .collect();
    if !valid_kitchen_vouchers.is_empty() && !export_report_present {
        let codes = valid_kitchen_vouchers.join(", ");
        warnings.push(ValidationWarning {
            id: next_id("V0-NOEXP"),
            kind: WarningKind::MissingExportReportForKitchenLoss,
            severity: "ERROR".to_string(),
            item_id: codes.clone(),
            item_name: "Thiếu báo cáo tổng hợp xuất kho".to_string(),
            source: "KITCHEN_LOSS".to_string(),
            message: format!(
                "Đã nạp phiếu hủy bếp ({codes}) nhưng thiếu file Báo cáo tổng hợp xuất kho trong ngày. Chưa thể trừ hủy bếp — cột Xuất hủy tạm giữ mức 0 (không để số âm)."
            ),
            quantity: None,
            unit_id: None,
            master_name: None,
            file_name_value: None,
            suggested_master_code: None,
            suggested_master_name: None,
            similarity: None,
        });
    }

    if export_report_present {
        for (item_id, item_name, xuat_total, xuat_kitchen) in &core.kitchen_exceeds_export {
            warnings.push(ValidationWarning {
                id: next_id("V0-OVER"),
                kind: WarningKind::KitchenLossExceedsExport,
                severity: "ERROR".to_string(),
                item_id: item_id.clone(),
                item_name: item_name.clone(),
                source: "KITCHEN_LOSS".to_string(),
                message: format!(
                    "Hủy bếp ({xuat_kitchen}) lớn hơn tổng xuất kho ({xuat_total}) của mã {item_id}. Hệ thống đã giữ Xuất hủy = 0 — hãy kiểm tra thời điểm xuất file hoặc ngày phiếu hủy."
                ),
                quantity: Some(*xuat_kitchen),
                unit_id: None,
                master_name: Some(item_name.clone()),
                file_name_value: None,
                suggested_master_code: None,
                suggested_master_name: None,
                similarity: None,
            });
        }
    }

    // -------------------------------------------------------------------------
    // V1: Decimal quantities on matched Master rows (using final values so overrides clear)
    //     + BOM anomalies + dup Kiểm kê
    // -------------------------------------------------------------------------
    for row in &core.rows {
        let checks = [
            ("NHAP", row.nhap_final),
            ("SALES", row.ban_final),
            ("XUAT", row.xuat_huy_final),
            ("KIEMKE", row.closing_final),
        ];
        for (src, qty) in checks {
            if is_non_integer(qty) {
                warnings.push(ValidationWarning {
                    id: next_id("V1-DEC"),
                    kind: WarningKind::DecimalQuantity,
                    severity: "ERROR".to_string(),
                    item_id: row.item_id.clone(),
                    item_name: row.item_name.clone(),
                    source: src.to_string(),
                    message: format!(
                        "Số lượng lẻ ({qty}) ở nguồn {src} — nghi ngờ lỗi định lượng hoặc nhập sai chi tiết."
                    ),
                    quantity: Some(qty),
                    unit_id: Some(row.unit_id.clone()),
                    master_name: Some(row.item_name.clone()),
                    file_name_value: None,
                    suggested_master_code: None,
                    suggested_master_name: None,
                    similarity: None,
                });
            }
        }
    }

    // BOM anomaly: Master item appearing in Xuất kho col B ("Sản phẩm -> Mã") with qty > 500
    for bom in &inputs.xuat.bom_product_rows {
        if bom.product_qty > 500.0 {
            if let Some(m) = core.rows.iter().find(|r| r.item_id == bom.product_code) {
                warnings.push(ValidationWarning {
                    id: next_id("V1-BOM"),
                    kind: WarningKind::BomAnomaly,
                    severity: "ERROR".to_string(),
                    item_id: m.item_id.clone(),
                    item_name: m.item_name.clone(),
                    source: "XUAT".to_string(),
                    message: format!(
                        "Phát hiện lỗi định lượng xuất kho: mã {} có số lượng bất thường ({:.0}) ở cột Sản phẩm. Vui lòng kiểm tra và sửa tay Nhập/Tồn nếu cần.",
                        m.item_id, bom.product_qty
                    ),
                    quantity: Some(bom.product_qty),
                    unit_id: Some(m.unit_id.clone()),
                    master_name: Some(m.item_name.clone()),
                    file_name_value: Some(bom.product_name.clone()),
                    suggested_master_code: None,
                    suggested_master_name: None,
                    similarity: None,
                });
            }
        }
    }

    // Duplicate codes in Kiểm kê
    for dup in &core.duplicate_kiemke_codes {
        let name = core
            .rows
            .iter()
            .find(|r| &r.item_id == dup)
            .map(|r| r.item_name.clone())
            .unwrap_or_else(|| dup.clone());
        warnings.push(ValidationWarning {
            id: next_id("V1-DUP"),
            kind: WarningKind::DuplicateInventoryRow,
            severity: "WARN".to_string(),
            item_id: dup.clone(),
            item_name: name,
            source: "KIEMKE".to_string(),
            message: format!(
                "Mã {dup} bị lặp dòng trong file Kiểm kê cuối ngày — hệ thống đã cộng dồn, hãy kiểm tra tránh ghi đúp."
            ),
            quantity: None,
            unit_id: None,
            master_name: None,
            file_name_value: None,
            suggested_master_code: None,
            suggested_master_name: None,
            similarity: None,
        });
    }

    // -------------------------------------------------------------------------
    // V1-INV: Suspected omitted item in stocktake file (prev > 0, absent from KK, expected > 0)
    // -------------------------------------------------------------------------
    if !inputs.kiemke.is_empty() {
        for row in &core.rows {
            if core.kiemke_matched_codes.contains(&row.item_id) {
                continue;
            }
            if row.overridden_fields.iter().any(|f| f == "closingStock") {
                continue;
            }
            if row.prev_stock_final <= 1e-6
                || row.closing_final.abs() >= 1e-6
                || row.diff <= 1e-6
            {
                continue;
            }
            let expected = round6(
                row.prev_stock_final + row.nhap_final - row.ban_final - row.xuat_huy_final,
            );
            if expected <= 1e-6 {
                continue;
            }
            warnings.push(ValidationWarning {
                id: next_id("V1-MISSINV"),
                kind: WarningKind::MissingFromInventory,
                severity: "WARN".to_string(),
                item_id: row.item_id.clone(),
                item_name: row.item_name.clone(),
                source: "KIEMKE".to_string(),
                message: format!(
                    "Tồn đầu {} + Nhập {} − Bán {} − Xuất hủy {} = dự kiến còn {}, nhưng mã này vắng mặt hoàn toàn trong file Kiểm kê nên đang tạm tính Tồn cuối = 0. Kiểm tra lại tủ thực tế xem có bị bỏ sót kiểm kê không.",
                    round6(row.prev_stock_final),
                    round6(row.nhap_final),
                    round6(row.ban_final),
                    round6(row.xuat_huy_final),
                    expected
                ),
                quantity: Some(expected),
                unit_id: Some(row.unit_id.clone()),
                master_name: Some(row.item_name.clone()),
                file_name_value: None,
                suggested_master_code: None,
                suggested_master_name: None,
                similarity: None,
            });
        }
    }

    // -------------------------------------------------------------------------
    // V2: Name–Code mismatch (< 0.45 similarity) on matched Master items
    // -------------------------------------------------------------------------
    let mut seen_v2: HashSet<(String, String, String)> = HashSet::new();
    for msn in &core.matched_source_names {
        if msn.via_alias {
            continue;
        }
        let Some(master) = core.rows.iter().find(|r| r.item_id == msn.item_id) else {
            continue;
        };
        let sim = token_similarity(&master.item_name, &msn.source_name);
        if sim < 0.45 {
            let key = (msn.item_id.clone(), msn.source.clone(), msn.source_name.to_uppercase());
            if !seen_v2.insert(key) {
                continue;
            }
            // Look for another Master item whose name matches the file's name closely
            let best_other = core
                .rows
                .iter()
                .filter(|other| other.item_id != msn.item_id)
                .map(|other| (other, token_similarity(&other.item_name, &msn.source_name)))
                .max_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal))
                .filter(|(_, s)| *s >= 0.65);

            warnings.push(ValidationWarning {
                id: next_id("V2-NAME"),
                kind: WarningKind::NameCodeMismatch,
                severity: "WARN".to_string(),
                item_id: master.item_id.clone(),
                item_name: master.item_name.clone(),
                source: msn.source.clone(),
                message: format!(
                    "Tên trong file {} khác với danh mục cho mã {} (độ khớp {:.0}%). Nghi ngờ sai hoặc tráo mã — vui lòng kiểm tra lại file chuẩn.",
                    msn.source,
                    master.item_id,
                    sim * 100.0
                ),
                quantity: None,
                unit_id: Some(master.unit_id.clone()),
                master_name: Some(master.item_name.clone()),
                file_name_value: Some(msn.source_name.clone()),
                suggested_master_code: best_other.map(|(o, _)| o.item_id.clone()),
                suggested_master_name: best_other.map(|(o, _)| o.item_name.clone()),
                similarity: Some(sim),
            });
        }
    }

    // -------------------------------------------------------------------------
    // V3: Unmapped products — deduplicate by item_id across multiple sources
    //     then split AliasSuggestion (>= 0.65) vs NewProductSku
    // -------------------------------------------------------------------------
    let mut grouped_unmapped: Vec<(&str, &str, Option<&str>, Vec<(&str, f64)>)> = Vec::new();
    let mut unmapped_idx: std::collections::HashMap<&str, usize> = std::collections::HashMap::new();
    for u in &core.unmapped_candidates {
        if let Some(&idx) = unmapped_idx.get(u.item_id.as_str()) {
            grouped_unmapped[idx].3.push((u.source.as_str(), u.quantity));
            if grouped_unmapped[idx].2.is_none() && u.unit_id.is_some() {
                grouped_unmapped[idx].2 = u.unit_id.as_deref();
            }
        } else {
            unmapped_idx.insert(u.item_id.as_str(), grouped_unmapped.len());
            grouped_unmapped.push((
                u.item_id.as_str(),
                u.item_name.as_str(),
                u.unit_id.as_deref(),
                vec![(u.source.as_str(), u.quantity)],
            ));
        }
    }

    for (item_id, item_name, unit_id, src_qtys) in grouped_unmapped {
        let primary_source = src_qtys[0].0;
        let total_qty = round6(src_qtys.iter().map(|(_, q)| *q).sum());
        let src_summary = if src_qtys.len() == 1 {
            primary_source.to_string()
        } else {
            src_qtys
                .iter()
                .map(|(s, q)| format!("{s}: {}", round6(*q)))
                .collect::<Vec<_>>()
                .join(", ")
        };

        let best_master = core
            .rows
            .iter()
            .map(|m| (m, token_similarity(&m.item_name, item_name)))
            .max_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));

        if let Some((m, sim)) = best_master.filter(|(_, s)| *s >= 0.65) {
            warnings.push(ValidationWarning {
                id: next_id("V3-ALIAS"),
                kind: WarningKind::AliasSuggestion,
                severity: "INFO".to_string(),
                item_id: item_id.to_string(),
                item_name: item_name.to_string(),
                source: primary_source.to_string(),
                message: format!(
                    "Mã {item_id} ({item_name}) từ {src_summary} trùng tên {:.0}% với mã {} ({}) trong danh mục. Có phải cùng loại bánh?",
                    sim * 100.0,
                    m.item_id,
                    m.item_name
                ),
                quantity: Some(total_qty),
                unit_id: unit_id.map(|s| s.to_string()),
                master_name: Some(m.item_name.clone()),
                file_name_value: Some(item_name.to_string()),
                suggested_master_code: Some(m.item_id.clone()),
                suggested_master_name: Some(m.item_name.clone()),
                similarity: Some(round1(sim * 100.0) / 100.0),
            });
        } else {
            warnings.push(ValidationWarning {
                id: next_id("V3-NEW"),
                kind: WarningKind::NewProductSku,
                severity: "WARN".to_string(),
                item_id: item_id.to_string(),
                item_name: item_name.to_string(),
                source: primary_source.to_string(),
                message: format!(
                    "Phát hiện sản phẩm mới {item_id} ({item_name}, SL = {total_qty}) từ {src_summary} chưa có trong danh mục."
                ),
                quantity: Some(total_qty),
                unit_id: unit_id.map(|s| s.to_string()),
                master_name: None,
                file_name_value: Some(item_name.to_string()),
                suggested_master_code: None,
                suggested_master_name: None,
                similarity: None,
            });
        }
    }

    // -------------------------------------------------------------------------
    // V4: Symmetric miskey pair suggestions (+k / -k)
    // -------------------------------------------------------------------------
    let pos_rows: Vec<_> = core.rows.iter().filter(|r| r.diff > 1e-6).collect();
    let neg_rows: Vec<_> = core.rows.iter().filter(|r| r.diff < -1e-6).collect();

    let mut all_pairs: Vec<MiskeyPairSuggestion> = Vec::new();
    for p in &pos_rows {
        for n in &neg_rows {
            let is_exact = (p.diff + n.diff).abs() < 1e-6;
            let same_group = p.product_group == n.product_group && p.product_group != "OTHER";
            if !is_exact && !same_group {
                continue;
            }
            let sim = token_similarity(&p.item_name, &n.item_name);
            let same_price = match (p.unit_price, n.unit_price) {
                (Some(pa), Some(pb)) if pa > 0.0 && (pa - pb).abs() < 1.0 => true,
                _ => false,
            };
            let mut score = if is_exact { 40.0 } else { 10.0 };
            let mut hints = Vec::new();
            if is_exact {
                hints.push(format!("lệch đối xứng +{}/{}", round6(p.diff), round6(n.diff)));
            }
            if same_group {
                score += 50.0;
                hints.push(format!("cùng nhóm {}", p.product_group));
            }
            score += sim * 30.0;
            if same_price {
                score += 20.0;
                hints.push("đồng giá bán".to_string());
            }

            all_pairs.push(MiskeyPairSuggestion {
                pos_item_id: p.item_id.clone(),
                pos_item_name: p.item_name.clone(),
                pos_diff: round6(p.diff),
                neg_item_id: n.item_id.clone(),
                neg_item_name: n.item_name.clone(),
                neg_diff: round6(n.diff),
                product_group: if same_group {
                    p.product_group.clone()
                } else {
                    format!("{} ↔ {}", p.product_group, n.product_group)
                },
                score: round1(score),
                reason_hint: hints.join(" • "),
                is_exact_offset: is_exact,
            });
        }
    }

    all_pairs.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));

    // Greedy deduplication: prefer highest-scoring non-overlapping exact pairs
    let mut used_pos: HashSet<String> = HashSet::new();
    let mut used_neg: HashSet<String> = HashSet::new();
    let mut pair_suggestions: Vec<MiskeyPairSuggestion> = Vec::new();
    for pair in all_pairs {
        if used_pos.contains(&pair.pos_item_id) || used_neg.contains(&pair.neg_item_id) {
            continue;
        }
        used_pos.insert(pair.pos_item_id.clone());
        used_neg.insert(pair.neg_item_id.clone());
        pair_suggestions.push(pair);
    }

    ValidationOutput {
        warnings,
        pair_suggestions,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::reconcile::{run_reconcile_core, MasterInputRow};
    use crate::excel::reader::{BomProductRow, RawInventoryRow, RawMovementRow, RawSalesRow, XuatFileData};
    use crate::models::{ExclusionRule, ExclusionRuleType};

    fn mk_master(code: &str, name: &str, prev: f64) -> MasterInputRow {
        MasterInputRow {
            item_id: code.to_string(),
            item_name: name.to_string(),
            unit_id: "CAI".to_string(),
            product_group: None,
            prev_stock: prev,
            excel_row_index: None,
            is_new_master_item: false,
        }
    }

    #[test]
    fn test_v1_detects_decimal_and_bom_anomaly_and_dup_kiemke() {
        let inputs = ReconcileInputs {
            master_rows: vec![
                mk_master("VN100026", "CHOUX CREAM BREAD", 0.0),
                mk_master("VN102416", "RED BEAN MOCHI MATCHA CREAM PASTRY", 0.0),
            ],
            nhap: vec![RawMovementRow {
                item_id: "VN100026".to_string(),
                item_name: "CHOUX CREAM BREAD".to_string(),
                group_code: None,
                group_name: None,
                unit_id: None,
                quantity: 12.5,
            }],
            xuat: XuatFileData {
                goods_rows: Vec::new(),
                bom_product_rows: vec![BomProductRow {
                    product_code: "VN102416".to_string(),
                    product_name: "RED BEAN MOCHI MATCHA CREAM PASTRY".to_string(),
                    product_qty: 48000.0,
                }],
            },
            kiemke: vec![
                RawInventoryRow {
                    item_id: "VN100026".to_string(),
                    item_name: "CHOUX CREAM BREAD".to_string(),
                    unit_id: None,
                    quantity: 1.0,
                },
                RawInventoryRow {
                    item_id: "VN100026".to_string(),
                    item_name: "CHOUX CREAM BREAD".to_string(),
                    unit_id: None,
                    quantity: 2.0,
                },
            ],
            ..Default::default()
        };
        let core = run_reconcile_core(&inputs);
        let v = run_validations(&inputs, &core);
        assert!(v.warnings.iter().any(|w| w.kind == WarningKind::DecimalQuantity && w.item_id == "VN100026"));
        assert!(v.warnings.iter().any(|w| w.kind == WarningKind::BomAnomaly && w.item_id == "VN102416"));
        assert!(v.warnings.iter().any(|w| w.kind == WarningKind::DuplicateInventoryRow && w.item_id == "VN100026"));
    }

    #[test]
    fn test_v2_detects_swapped_name_code_matcha() {
        let inputs = ReconcileInputs {
            master_rows: vec![
                mk_master("VN102416", "RED BEAN MOCHI MATCHA CREAM PASTRY", 0.0),
                mk_master("VN102417", "PISTACHIO MATCHA CREAM TART", 0.0),
            ],
            nhap: vec![RawMovementRow {
                item_id: "VN102416".to_string(),
                item_name: "PISTACHIO MATCHA CREAM TART".to_string(),
                group_code: None,
                group_name: None,
                unit_id: None,
                quantity: 3.0,
            }],
            ..Default::default()
        };
        let core = run_reconcile_core(&inputs);
        let v = run_validations(&inputs, &core);
        let w = v
            .warnings
            .iter()
            .find(|w| w.kind == WarningKind::NameCodeMismatch && w.item_id == "VN102416")
            .expect("expected V2 mismatch");
        assert_eq!(w.suggested_master_code.as_deref(), Some("VN102417"));
    }

    #[test]
    fn test_v3_splits_alias_suggestion_vs_new_sku_including_kiemke() {
        let inputs = ReconcileInputs {
            master_rows: vec![mk_master("VN201074", "(CK) SEMI CARAMEL WALNUT POUND CAKE", 0.0)],
            sales: vec![RawSalesRow {
                item_id: "VN102159".to_string(),
                item_name: "CARAMEL WALNUT POUND CAKE".to_string(),
                group_name: None,
                category_name: None,
                unit_id: None,
                quantity: 1.0,
                unit_price: 165000.0,
            }],
            kiemke: vec![RawInventoryRow {
                item_id: "VN102476".to_string(),
                item_name: "MINI CHOCO BANANA ROLL CAKE".to_string(),
                unit_id: Some("CAI".to_string()),
                quantity: 5.0,
            }],
            nhap: vec![RawMovementRow {
                item_id: "VN201070".to_string(),
                item_name: "(CK) CHILLI MUSTARD SAUCE".to_string(),
                group_code: None,
                group_name: None,
                unit_id: None,
                quantity: 0.2,
            }],
            exclusions: vec![ExclusionRule {
                id: None,
                rule_type: ExclusionRuleType::NameContains,
                pattern: "(CK)".to_string(),
                is_active: true,
            }],
            ..Default::default()
        };
        let core = run_reconcile_core(&inputs);
        let v = run_validations(&inputs, &core);

        let alias_w = v
            .warnings
            .iter()
            .find(|w| w.kind == WarningKind::AliasSuggestion && w.item_id == "VN102159")
            .expect("expected AliasSuggestion for VN102159");
        assert_eq!(alias_w.suggested_master_code.as_deref(), Some("VN201074"));

        assert!(v
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::NewProductSku && w.item_id == "VN102476"));
        assert!(!v.warnings.iter().any(|w| w.item_id == "VN201070"));
    }

    #[test]
    fn test_v4_suggests_symmetric_miskey_pairs_ranked_by_group_name_price() {
        let inputs = ReconcileInputs {
            master_rows: vec![
                mk_master("VN102184", "COOKIE CHOCOCHIP", 5.0),
                mk_master("VN102185", "COOKIE DOUBLE CHOCO", 5.0),
                mk_master("VN100390", "BAGUETTE", 5.0),
            ],
            sales: vec![
                RawSalesRow {
                    item_id: "VN102184".to_string(),
                    item_name: "COOKIE CHOCOCHIP".to_string(),
                    group_name: None,
                    category_name: None,
                    unit_id: None,
                    quantity: 1.0,
                    unit_price: 28000.0,
                },
                RawSalesRow {
                    item_id: "VN102185".to_string(),
                    item_name: "COOKIE DOUBLE CHOCO".to_string(),
                    group_name: None,
                    category_name: None,
                    unit_id: None,
                    quantity: 0.0,
                    unit_price: 28000.0,
                },
                RawSalesRow {
                    item_id: "VN100390".to_string(),
                    item_name: "BAGUETTE".to_string(),
                    group_name: None,
                    category_name: None,
                    unit_id: None,
                    quantity: 1.0,
                    unit_price: 30000.0,
                },
            ],
            kiemke: vec![
                RawInventoryRow {
                    item_id: "VN102184".to_string(),
                    item_name: "COOKIE CHOCOCHIP".to_string(),
                    unit_id: None,
                    quantity: 5.0, // diff = -1
                },
                RawInventoryRow {
                    item_id: "VN102185".to_string(),
                    item_name: "COOKIE DOUBLE CHOCO".to_string(),
                    unit_id: None,
                    quantity: 4.0, // diff = +1
                },
                RawInventoryRow {
                    item_id: "VN100390".to_string(),
                    item_name: "BAGUETTE".to_string(),
                    unit_id: None,
                    quantity: 5.0, // diff = -1
                },
            ],
            ..Default::default()
        };
        let core = run_reconcile_core(&inputs);
        let v = run_validations(&inputs, &core);
        assert!(!v.pair_suggestions.is_empty());
        let top = &v.pair_suggestions[0];
        assert_eq!(top.pos_item_id, "VN102185");
        assert_eq!(top.neg_item_id, "VN102184");
        assert!(top.is_exact_offset);
        assert_eq!(top.product_group, "COOKIE");
    }

    #[test]
    fn test_v3_deduplicates_new_sku_across_multiple_sources() {
        let inputs = ReconcileInputs {
            master_rows: vec![mk_master("VN100036", "MEAT FLOSS BREAD", 0.0)],
            nhap: vec![RawMovementRow {
                item_id: "VN102999".to_string(),
                item_name: "SPECIAL HOLIDAY ROLL".to_string(),
                group_code: None,
                group_name: None,
                unit_id: Some("CAI".to_string()),
                quantity: 5.0,
            }],
            sales: vec![RawSalesRow {
                item_id: "VN102999".to_string(),
                item_name: "SPECIAL HOLIDAY ROLL".to_string(),
                group_name: None,
                category_name: None,
                unit_id: None,
                quantity: 3.0,
                unit_price: 45000.0,
            }],
            kiemke: vec![RawInventoryRow {
                item_id: "VN102999".to_string(),
                item_name: "SPECIAL HOLIDAY ROLL".to_string(),
                unit_id: None,
                quantity: 2.0,
            }],
            ..Default::default()
        };
        let core = run_reconcile_core(&inputs);
        let v = run_validations(&inputs, &core);
        let v3_hits: Vec<_> = v
            .warnings
            .iter()
            .filter(|w| w.item_id == "VN102999")
            .collect();
        assert_eq!(v3_hits.len(), 1);
        assert_eq!(v3_hits[0].quantity, Some(10.0));
        assert!(v3_hits[0].message.contains("NHAP: 5"));
        assert!(v3_hits[0].message.contains("SALES: 3"));
    }

    #[test]
    fn test_v4_score_rounded_to_one_decimal() {
        let inputs = ReconcileInputs {
            master_rows: vec![
                mk_master("VN102184", "COOKIE ALMOND CHOCO CHIP BUTTER", 5.0),
                mk_master("VN102185", "COOKIE DOUBLE DARK CHOCO", 5.0),
            ],
            sales: vec![RawSalesRow {
                item_id: "VN102184".to_string(),
                item_name: "COOKIE ALMOND CHOCO CHIP BUTTER".to_string(),
                group_name: None,
                category_name: None,
                unit_id: None,
                quantity: 1.0,
                unit_price: 28000.0,
            }],
            kiemke: vec![
                RawInventoryRow {
                    item_id: "VN102184".to_string(),
                    item_name: "COOKIE ALMOND CHOCO CHIP BUTTER".to_string(),
                    unit_id: None,
                    quantity: 5.0,
                },
                RawInventoryRow {
                    item_id: "VN102185".to_string(),
                    item_name: "COOKIE DOUBLE DARK CHOCO".to_string(),
                    unit_id: None,
                    quantity: 4.0,
                },
            ],
            ..Default::default()
        };
        let core = run_reconcile_core(&inputs);
        let v = run_validations(&inputs, &core);
        let s = v.pair_suggestions[0].score;
        assert!(((s * 10.0).round() - s * 10.0).abs() < 1e-9, "score not rounded to 1 decimal: {s}");
    }

    #[test]
    fn test_kitchen_loss_guardrail_warnings() {
        use crate::excel::reader::KitchenLossVoucherData;

        let mk_voucher = |code: &str, reason: &str, is_k: bool, qty: f64| KitchenLossVoucherData {
            file_name: format!("{code}.xlsx"),
            voucher_code: code.to_string(),
            voucher_date: Some("2026-12-25".to_string()),
            reason: reason.to_string(),
            status: Some("Hoàn thành".to_string()),
            is_kitchen_loss_reason: is_k,
            rows: vec![RawMovementRow {
                item_id: "VN100026".to_string(),
                item_name: "CHOUX CREAM BREAD".to_string(),
                group_code: None,
                group_name: None,
                unit_id: Some("CAI".to_string()),
                quantity: qty,
            }],
        };

        // 1. Missing export summary report
        let inputs_no_exp = ReconcileInputs {
            master_rows: vec![mk_master("VN100026", "CHOUX CREAM BREAD", 0.0)],
            has_xuat_files: false,
            kitchen_loss_vouchers: vec![mk_voucher("XH00010330", "Loss Kitchen", true, 2.0)],
            ..Default::default()
        };
        let core_no_exp = run_reconcile_core(&inputs_no_exp);
        let val_no_exp = run_validations(&inputs_no_exp, &core_no_exp);
        assert!(val_no_exp
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::MissingExportReportForKitchenLoss));
        assert!(!val_no_exp
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::KitchenLossExceedsExport));
        assert_eq!(core_no_exp.rows[0].xuat_huy_final, 0.0);

        // 2. Kitchen loss exceeds export summary
        let inputs_exceed = ReconcileInputs {
            master_rows: vec![mk_master("VN100026", "CHOUX CREAM BREAD", 0.0)],
            has_xuat_files: true,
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
            kitchen_loss_vouchers: vec![mk_voucher("XH00010287", "Loss Kitchen", true, 3.0)],
            ..Default::default()
        };
        let core_exceed = run_reconcile_core(&inputs_exceed);
        let val_exceed = run_validations(&inputs_exceed, &core_exceed);
        assert!(val_exceed
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::KitchenLossExceedsExport && w.item_id == "VN100026"));
        assert_eq!(core_exceed.rows[0].xuat_huy_final, 0.0);

        // 3. Non-kitchen waste voucher
        let inputs_nonk = ReconcileInputs {
            master_rows: vec![mk_master("VN100026", "CHOUX CREAM BREAD", 0.0)],
            has_xuat_files: true,
            kitchen_loss_vouchers: vec![mk_voucher("XH00099999", "Hết hạn quầy", false, 1.0)],
            ..Default::default()
        };
        let core_nonk = run_reconcile_core(&inputs_nonk);
        let val_nonk = run_validations(&inputs_nonk, &core_nonk);
        assert!(val_nonk
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::NonKitchenWasteVoucher && w.item_id == "XH00099999"));
    }

    #[test]
    fn test_v1_missing_from_inventory_precision() {
        let mk_kk = |code: &str, qty: f64| RawInventoryRow {
            item_id: code.to_string(),
            item_name: code.to_string(),
            unit_id: Some("CAI".to_string()),
            quantity: qty,
        };
        let mk_sale = |code: &str, qty: f64| RawSalesRow {
            item_id: code.to_string(),
            item_name: code.to_string(),
            group_name: None,
            category_name: None,
            unit_id: Some("CAI".to_string()),
            quantity: qty,
            unit_price: 50000.0,
        };

        // 1. Triggers for VN201074 (prev=12, sold=4, absent from KK -> expected=8)
        //    Does NOT trigger for:
        //    - SOLD_OUT (prev=4, sold=4, absent from KK -> expected=0)
        //    - EXPLICIT_ZERO (prev=5, in KK with qty=0)
        //    - FRESH_ITEM (prev=0, nhap=3, absent from KK)
        //    - OVERRIDDEN (prev=6, absent from KK, closingStock overridden to 6)
        let mut overrides = std::collections::HashMap::new();
        overrides.insert(
            "OVERRIDDEN".to_string(),
            crate::models::OverrideInput {
                prev_stock: None,
                nhap: None,
                ban: None,
                xuat_huy: None,
                closing_stock: Some(6.0),
                reason: Some("Bổ sung kiểm kê".to_string()),
            },
        );

        let inputs = ReconcileInputs {
            master_rows: vec![
                mk_master("VN201074", "(CK) SEMI CARAMEL WALNUT POUND CAKE", 12.0),
                mk_master("SOLD_OUT", "SOLD OUT BREAD", 4.0),
                mk_master("EXPLICIT_ZERO", "COUNTED ZERO CAKE", 5.0),
                mk_master("FRESH_ITEM", "FRESH BREAD", 0.0),
                mk_master("OVERRIDDEN", "OVERRIDDEN CAKE", 6.0),
            ],
            nhap: vec![RawMovementRow {
                item_id: "FRESH_ITEM".to_string(),
                item_name: "FRESH BREAD".to_string(),
                group_code: None,
                group_name: None,
                unit_id: Some("CAI".to_string()),
                quantity: 3.0,
            }],
            sales: vec![mk_sale("VN201074", 4.0), mk_sale("SOLD_OUT", 4.0)],
            kiemke: vec![mk_kk("EXPLICIT_ZERO", 0.0)],
            overrides,
            ..Default::default()
        };
        let core = run_reconcile_core(&inputs);
        let v = run_validations(&inputs, &core);
        let hits: Vec<_> = v
            .warnings
            .iter()
            .filter(|w| w.kind == WarningKind::MissingFromInventory)
            .collect();
        assert_eq!(hits.len(), 1, "expected exactly 1 hit, got {hits:?}");
        assert_eq!(hits[0].item_id, "VN201074");
        assert_eq!(hits[0].quantity, Some(8.0));

        // 2. Does NOT fire when no kiemke file is loaded at all
        let mut no_kk = inputs.clone();
        no_kk.kiemke.clear();
        let core_no_kk = run_reconcile_core(&no_kk);
        let v_no_kk = run_validations(&no_kk, &core_no_kk);
        assert!(!v_no_kk
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::MissingFromInventory));
    }
}
