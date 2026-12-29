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

pub fn run_validations(inputs: &ReconcileInputs, core: &ReconcileCoreOutput) -> ValidationOutput {
    let mut warnings: Vec<ValidationWarning> = Vec::new();
    let mut seq: usize = 0;
    let mut next_id = |prefix: &str| {
        seq += 1;
        format!("{prefix}-{seq}")
    };

    // -------------------------------------------------------------------------
    // V1: Decimal quantities on matched Master rows + BOM anomalies + dup Kiểm kê
    // -------------------------------------------------------------------------
    for row in &core.rows {
        let checks = [
            ("NHAP", row.nhap_raw),
            ("SALES", row.ban_raw),
            ("XUAT", row.xuat_huy_raw),
            ("KIEMKE", row.closing_raw),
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
                        "Số lượng lẻ thập phân ({qty}) ở nguồn {src} — nghi ngờ lỗi định lượng BOM / nhập chi tiết."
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
                        "Phát hiện lỗi BOM xuất kho: mã {} bung số lượng bất thường ({:.0}) ở cột Sản phẩm. Vui lòng kiểm tra và sửa tay Nhập/Tồn nếu cần.",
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
                    "Tên trong file {} khác xa Master cho mã {} (độ khớp {:.0}%). Nghi ngờ sai/tráo mã — hãy cập nhật lại file chuẩn.",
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
    // V3: Unmapped products — split AliasSuggestion (>= 0.65) vs NewProductSku
    // -------------------------------------------------------------------------
    for u in &core.unmapped_candidates {
        let best_master = core
            .rows
            .iter()
            .map(|m| (m, token_similarity(&m.item_name, &u.item_name)))
            .max_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));

        if let Some((m, sim)) = best_master.filter(|(_, s)| *s >= 0.65) {
            warnings.push(ValidationWarning {
                id: next_id("V3-ALIAS"),
                kind: WarningKind::AliasSuggestion,
                severity: "INFO".to_string(),
                item_id: u.item_id.clone(),
                item_name: u.item_name.clone(),
                source: u.source.clone(),
                message: format!(
                    "Mã {} ({}) từ {} trùng tên {:.0}% với mã Master {} ({}). Có phải cùng loại bánh?",
                    u.item_id,
                    u.item_name,
                    u.source,
                    sim * 100.0,
                    m.item_id,
                    m.item_name
                ),
                quantity: Some(u.quantity),
                unit_id: u.unit_id.clone(),
                master_name: Some(m.item_name.clone()),
                file_name_value: Some(u.item_name.clone()),
                suggested_master_code: Some(m.item_id.clone()),
                suggested_master_name: Some(m.item_name.clone()),
                similarity: Some(sim),
            });
        } else {
            warnings.push(ValidationWarning {
                id: next_id("V3-NEW"),
                kind: WarningKind::NewProductSku,
                severity: "WARN".to_string(),
                item_id: u.item_id.clone(),
                item_name: u.item_name.clone(),
                source: u.source.clone(),
                message: format!(
                    "Phát hiện mã bánh mới {} ({}, SL = {}) từ {} chưa có trong Master List.",
                    u.item_id, u.item_name, u.quantity, u.source
                ),
                quantity: Some(u.quantity),
                unit_id: u.unit_id.clone(),
                master_name: None,
                file_name_value: Some(u.item_name.clone()),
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
                hints.push(format!("lệch đối xứng +{}/{}", p.diff, n.diff));
            }
            if same_group {
                score += 50.0;
                hints.push(format!("cùng nhóm {}", p.product_group));
            }
            score += sim * 30.0;
            if same_price {
                score += 20.0;
                hints.push("đồng giá POS".to_string());
            }

            all_pairs.push(MiskeyPairSuggestion {
                pos_item_id: p.item_id.clone(),
                pos_item_name: p.item_name.clone(),
                pos_diff: p.diff,
                neg_item_id: n.item_id.clone(),
                neg_item_name: n.item_name.clone(),
                neg_diff: n.diff,
                product_group: if same_group {
                    p.product_group.clone()
                } else {
                    format!("{} ↔ {}", p.product_group, n.product_group)
                },
                score,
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
}
