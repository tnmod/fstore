use std::collections::{HashMap, HashSet};

use crate::engine::normalize::{infer_product_group, normalize_code};
use crate::excel::reader::{RawInventoryRow, RawMovementRow, RawSalesRow, XuatFileData};
use crate::models::{
    AliasContribution, ExcludedItem, ExclusionRule, ExclusionRuleType, OverrideInput,
    ReconciliationRow, SkuAlias,
};

#[derive(Debug, Clone)]
pub struct MasterInputRow {
    pub item_id: String,
    pub item_name: String,
    pub unit_id: String,
    pub product_group: Option<String>,
    pub prev_stock: f64,
    pub excel_row_index: Option<u32>,
    pub is_new_master_item: bool,
}

#[derive(Debug, Clone, Default)]
pub struct ReconcileInputs {
    pub master_rows: Vec<MasterInputRow>,
    pub nhap: Vec<RawMovementRow>,
    pub sales: Vec<RawSalesRow>,
    pub xuat: XuatFileData,
    pub kiemke: Vec<RawInventoryRow>,
    pub aliases: Vec<SkuAlias>,
    pub exclusions: Vec<ExclusionRule>,
    pub overrides: HashMap<String, OverrideInput>,
}

#[derive(Debug, Clone)]
pub struct UnmappedItem {
    pub item_id: String,
    pub item_name: String,
    pub source: String, // "NHAP" | "SALES" | "XUAT" | "KIEMKE"
    pub quantity: f64,
    pub unit_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct MatchedSourceName {
    pub item_id: String, // resolved Master code
    pub source: String,
    pub source_name: String,
    pub via_alias: bool,
}

#[derive(Debug, Clone)]
pub struct ReconcileCoreOutput {
    pub rows: Vec<ReconciliationRow>,
    pub unmapped_candidates: Vec<UnmappedItem>,
    pub excluded_items: Vec<ExcludedItem>,
    pub sales_price_map: HashMap<String, f64>,
    pub duplicate_kiemke_codes: Vec<String>,
    pub matched_source_names: Vec<MatchedSourceName>,
    pub inferred_groups_from_files: HashMap<String, String>,
}

fn match_exclusion_rule(
    rules: &[ExclusionRule],
    item_id: &str,
    item_name: &str,
    group_code: Option<&str>,
    group_name: Option<&str>,
    category_name: Option<&str>,
) -> Option<String> {
    let code_u = item_id.to_uppercase();
    let name_u = item_name.to_uppercase();
    let grp_c_u = group_code.unwrap_or("").trim().to_uppercase();
    let grp_n_u = group_name.unwrap_or("").trim().to_uppercase();
    let cat_u = category_name.unwrap_or("").trim().to_uppercase();

    for rule in rules {
        if !rule.is_active {
            continue;
        }
        let pat_u = rule.pattern.trim().to_uppercase();
        if pat_u.is_empty() {
            continue;
        }
        let matched = match rule.rule_type {
            ExclusionRuleType::Group => {
                (!grp_c_u.is_empty() && grp_c_u == pat_u)
                    || (!grp_n_u.is_empty() && grp_n_u == pat_u)
            }
            ExclusionRuleType::Category => {
                (!cat_u.is_empty() && cat_u == pat_u) || (!grp_n_u.is_empty() && grp_n_u == pat_u)
            }
            ExclusionRuleType::NameContains => name_u.contains(&pat_u),
            ExclusionRuleType::CodePrefix => code_u.starts_with(&pat_u),
            ExclusionRuleType::CodeExact => code_u == pat_u,
        };
        if matched {
            return Some(format!("{}:{}", rule.rule_type.as_db_str(), rule.pattern));
        }
    }
    None
}

fn resolve_alias(
    source_code: &str,
    source_tag: &str,
    aliases: &[SkuAlias],
    master_set: &HashSet<String>,
) -> (String, bool) {
    let norm_src = normalize_code(source_code);
    for a in aliases {
        if normalize_code(&a.source_code) == norm_src {
            let scope = a.applies_to.trim().to_uppercase();
            if scope == "ALL" || scope == source_tag {
                let target = normalize_code(&a.target_item_id);
                if master_set.contains(&target) {
                    return (target, true);
                }
            }
        }
    }
    (norm_src, false)
}

pub fn run_reconcile_core(inputs: &ReconcileInputs) -> ReconcileCoreOutput {
    // 1. Normalize Master codes first — Master List Left Join ALWAYS runs before exclusions!
    let master_set: HashSet<String> = inputs
        .master_rows
        .iter()
        .map(|m| normalize_code(&m.item_id))
        .collect();

    let mut nhap_sum: HashMap<String, f64> = HashMap::new();
    let mut ban_sum: HashMap<String, f64> = HashMap::new();
    let mut xuat_sum: HashMap<String, f64> = HashMap::new();
    let mut closing_sum: HashMap<String, f64> = HashMap::new();

    let mut has_zero_price: HashMap<String, bool> = HashMap::new();
    let mut sales_line_count: HashMap<String, usize> = HashMap::new();
    let mut sales_price_map: HashMap<String, f64> = HashMap::new();
    let mut alias_breakdowns: HashMap<String, Vec<AliasContribution>> = HashMap::new();
    let mut matched_source_names: Vec<MatchedSourceName> = Vec::new();
    let mut inferred_groups_from_files: HashMap<String, String> = HashMap::new();

    let mut unmapped_agg: HashMap<(String, String), UnmappedItem> = HashMap::new();
    let mut excluded_agg: HashMap<(String, String), ExcludedItem> = HashMap::new();

    let mut record_unmapped = |source: &str,
                               code: &str,
                               name: &str,
                               qty: f64,
                               unit_id: Option<&str>,
                               grp_code: Option<&str>,
                               grp_name: Option<&str>,
                               cat_name: Option<&str>| {
        if qty <= 1e-9 {
            return;
        }
        if let Some(rule_label) = match_exclusion_rule(
            &inputs.exclusions,
            code,
            name,
            grp_code,
            grp_name,
            cat_name,
        ) {
            let entry = excluded_agg
                .entry((source.to_string(), code.to_string()))
                .or_insert_with(|| ExcludedItem {
                    item_id: code.to_string(),
                    item_name: name.to_string(),
                    source: source.to_string(),
                    quantity: 0.0,
                    matched_rule: rule_label,
                });
            entry.quantity += qty;
        } else {
            let entry = unmapped_agg
                .entry((source.to_string(), code.to_string()))
                .or_insert_with(|| UnmappedItem {
                    item_id: code.to_string(),
                    item_name: name.to_string(),
                    source: source.to_string(),
                    quantity: 0.0,
                    unit_id: unit_id.map(|s| s.to_string()),
                });
            entry.quantity += qty;
        }
    };

    // 2. Process NHẬP KHO (GROUP BY SUM across 1 or many files)
    for row in &inputs.nhap {
        let raw_code = normalize_code(&row.item_id);
        let (target, via_alias) = resolve_alias(&raw_code, "NHAP", &inputs.aliases, &master_set);
        if master_set.contains(&target) {
            *nhap_sum.entry(target.clone()).or_insert(0.0) += row.quantity;
            if via_alias {
                alias_breakdowns
                    .entry(target.clone())
                    .or_default()
                    .push(AliasContribution {
                        source_code: raw_code,
                        source_name: row.item_name.clone(),
                        source: "NHAP".to_string(),
                        quantity: row.quantity,
                    });
            }
            if let Some(ref gn) = row.group_name {
                inferred_groups_from_files
                    .entry(target.clone())
                    .or_insert_with(|| gn.clone());
            }
            matched_source_names.push(MatchedSourceName {
                item_id: target,
                source: "NHAP".to_string(),
                source_name: row.item_name.clone(),
                via_alias,
            });
        } else {
            record_unmapped(
                "NHAP",
                &raw_code,
                &row.item_name,
                row.quantity,
                row.unit_id.as_deref(),
                row.group_code.as_deref(),
                row.group_name.as_deref(),
                None,
            );
        }
    }

    // 3. Process SALES POS (GROUP BY SUM — captures all 0₫ rows)
    for row in &inputs.sales {
        let raw_code = normalize_code(&row.item_id);
        let (target, via_alias) = resolve_alias(&raw_code, "SALES", &inputs.aliases, &master_set);
        if master_set.contains(&target) {
            *ban_sum.entry(target.clone()).or_insert(0.0) += row.quantity;
            *sales_line_count.entry(target.clone()).or_insert(0) += 1;
            if row.unit_price.abs() < 1e-6 {
                has_zero_price.insert(target.clone(), true);
            } else {
                sales_price_map
                    .entry(target.clone())
                    .or_insert(row.unit_price);
            }
            if via_alias {
                alias_breakdowns
                    .entry(target.clone())
                    .or_default()
                    .push(AliasContribution {
                        source_code: raw_code,
                        source_name: row.item_name.clone(),
                        source: "SALES".to_string(),
                        quantity: row.quantity,
                    });
            }
            if let Some(ref gn) = row.group_name {
                inferred_groups_from_files
                    .entry(target.clone())
                    .or_insert_with(|| gn.clone());
            }
            matched_source_names.push(MatchedSourceName {
                item_id: target,
                source: "SALES".to_string(),
                source_name: row.item_name.clone(),
                via_alias,
            });
        } else {
            record_unmapped(
                "SALES",
                &raw_code,
                &row.item_name,
                row.quantity,
                row.unit_id.as_deref(),
                None,
                row.group_name.as_deref(),
                row.category_name.as_deref(),
            );
        }
    }

    // 4. Process XUẤT HỦY (col G goods_rows)
    for row in &inputs.xuat.goods_rows {
        let raw_code = normalize_code(&row.item_id);
        let (target, via_alias) = resolve_alias(&raw_code, "XUAT", &inputs.aliases, &master_set);
        if master_set.contains(&target) {
            *xuat_sum.entry(target.clone()).or_insert(0.0) += row.quantity;
            if via_alias {
                alias_breakdowns
                    .entry(target.clone())
                    .or_default()
                    .push(AliasContribution {
                        source_code: raw_code,
                        source_name: row.item_name.clone(),
                        source: "XUAT".to_string(),
                        quantity: row.quantity,
                    });
            }
            matched_source_names.push(MatchedSourceName {
                item_id: target,
                source: "XUAT".to_string(),
                source_name: row.item_name.clone(),
                via_alias,
            });
        } else {
            record_unmapped(
                "XUAT",
                &raw_code,
                &row.item_name,
                row.quantity,
                row.unit_id.as_deref(),
                row.group_code.as_deref(),
                row.group_name.as_deref(),
                None,
            );
        }
    }

    // 5. Process KIỂM KÊ CUỐI NGÀY (GROUP BY SUM + duplicate detection)
    let mut kiemke_counts: HashMap<String, usize> = HashMap::new();
    for row in &inputs.kiemke {
        let raw_code = normalize_code(&row.item_id);
        *kiemke_counts.entry(raw_code.clone()).or_insert(0) += 1;
        let (target, via_alias) = resolve_alias(&raw_code, "KIEMKE", &inputs.aliases, &master_set);
        if master_set.contains(&target) {
            *closing_sum.entry(target.clone()).or_insert(0.0) += row.quantity;
            if via_alias {
                alias_breakdowns
                    .entry(target.clone())
                    .or_default()
                    .push(AliasContribution {
                        source_code: raw_code,
                        source_name: row.item_name.clone(),
                        source: "KIEMKE".to_string(),
                        quantity: row.quantity,
                    });
            }
            matched_source_names.push(MatchedSourceName {
                item_id: target,
                source: "KIEMKE".to_string(),
                source_name: row.item_name.clone(),
                via_alias,
            });
        } else {
            // Kiểm kê has no group/category columns; exclusion_rules applies NAME_CONTAINS/CODE_PREFIX/CODE_EXACT
            record_unmapped(
                "KIEMKE",
                &raw_code,
                &row.item_name,
                row.quantity,
                row.unit_id.as_deref(),
                None,
                None,
                None,
            );
        }
    }
    let mut duplicate_kiemke_codes: Vec<String> = kiemke_counts
        .into_iter()
        .filter(|(_, c)| *c > 1)
        .map(|(code, _)| code)
        .collect();
    duplicate_kiemke_codes.sort();

    // 6. Left Join onto Master List preserving exact row order + applying manual overrides
    let mut rows = Vec::with_capacity(inputs.master_rows.len());
    for m in &inputs.master_rows {
        let code = normalize_code(&m.item_id);
        let prev_raw = m.prev_stock;
        let nhap_raw = *nhap_sum.get(&code).unwrap_or(&0.0);
        let ban_raw = *ban_sum.get(&code).unwrap_or(&0.0);
        let xuat_raw = *xuat_sum.get(&code).unwrap_or(&0.0);
        let closing_raw = *closing_sum.get(&code).unwrap_or(&0.0);

        let mut prev_final = prev_raw;
        let mut nhap_final = nhap_raw;
        let mut ban_final = ban_raw;
        let mut xuat_final = xuat_raw;
        let mut closing_final = closing_raw;
        let mut overridden_fields = Vec::new();
        let mut override_reason = None;

        if let Some(ov) = inputs.overrides.get(&code) {
            if let Some(v) = ov.prev_stock {
                prev_final = v;
                if (v - prev_raw).abs() > 1e-6 {
                    overridden_fields.push("prevStock".to_string());
                }
            }
            if let Some(v) = ov.nhap {
                nhap_final = v;
                if (v - nhap_raw).abs() > 1e-6 {
                    overridden_fields.push("nhap".to_string());
                }
            }
            if let Some(v) = ov.ban {
                ban_final = v;
                if (v - ban_raw).abs() > 1e-6 {
                    overridden_fields.push("ban".to_string());
                }
            }
            if let Some(v) = ov.xuat_huy {
                xuat_final = v;
                if (v - xuat_raw).abs() > 1e-6 {
                    overridden_fields.push("xuatHuy".to_string());
                }
            }
            if let Some(v) = ov.closing_stock {
                closing_final = v;
                if (v - closing_raw).abs() > 1e-6 {
                    overridden_fields.push("closingStock".to_string());
                }
            }
            override_reason = ov.reason.clone();
        }

        let diff = prev_final + nhap_final - ban_final - xuat_final - closing_final;
        let raw_grp = m
            .product_group
            .as_deref()
            .or_else(|| inferred_groups_from_files.get(&code).map(|s| s.as_str()));
        let product_group = infer_product_group(&m.item_name, raw_grp);

        rows.push(ReconciliationRow {
            item_id: code.clone(),
            item_name: m.item_name.clone(),
            unit_id: m.unit_id.clone(),
            product_group,
            excel_row_index: m.excel_row_index,
            is_new_master_item: m.is_new_master_item,
            prev_stock_raw: prev_raw,
            prev_stock_final: prev_final,
            nhap_raw,
            nhap_final,
            ban_raw,
            ban_final,
            xuat_huy_raw: xuat_raw,
            xuat_huy_final: xuat_final,
            closing_raw,
            closing_final,
            diff,
            has_zero_price_rows: *has_zero_price.get(&code).unwrap_or(&false),
            sales_line_count: *sales_line_count.get(&code).unwrap_or(&0),
            unit_price: sales_price_map.get(&code).copied(),
            alias_breakdown: alias_breakdowns.remove(&code).unwrap_or_default(),
            overridden_fields,
            override_reason,
        });
    }

    let mut unmapped_candidates: Vec<UnmappedItem> = unmapped_agg.into_values().collect();
    unmapped_candidates.sort_by(|a, b| a.source.cmp(&b.source).then(a.item_id.cmp(&b.item_id)));

    let mut excluded_items: Vec<ExcludedItem> = excluded_agg.into_values().collect();
    excluded_items.sort_by(|a, b| a.source.cmp(&b.source).then(a.item_id.cmp(&b.item_id)));

    ReconcileCoreOutput {
        rows,
        unmapped_candidates,
        excluded_items,
        sales_price_map,
        duplicate_kiemke_codes,
        matched_source_names,
        inferred_groups_from_files,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn master(code: &str, name: &str, prev: f64) -> MasterInputRow {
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
    fn test_group_by_sum_multiple_files_and_zero_price_sales() {
        let inputs = ReconcileInputs {
            master_rows: vec![master("VN100036", "MEAT FLOSS BREAD", 0.0)],
            nhap: vec![
                RawMovementRow {
                    item_id: "VN100036".to_string(),
                    item_name: "MEAT FLOSS BREAD".to_string(),
                    group_code: None,
                    group_name: Some("Soft Bread".to_string()),
                    unit_id: None,
                    quantity: 4.0,
                },
                RawMovementRow {
                    item_id: "VN100036".to_string(),
                    item_name: "MEAT FLOSS BREAD".to_string(),
                    group_code: None,
                    group_name: Some("Soft Bread".to_string()),
                    unit_id: None,
                    quantity: 5.0,
                },
            ],
            sales: vec![
                RawSalesRow {
                    item_id: "VN100036".to_string(),
                    item_name: "MEAT FLOSS BREAD".to_string(),
                    group_name: None,
                    category_name: None,
                    unit_id: None,
                    quantity: 7.0,
                    unit_price: 35000.0,
                },
                RawSalesRow {
                    item_id: "VN100036".to_string(),
                    item_name: "MEAT FLOSS BREAD".to_string(),
                    group_name: None,
                    category_name: None,
                    unit_id: None,
                    quantity: 2.0,
                    unit_price: 0.0,
                },
            ],
            ..Default::default()
        };
        let out = run_reconcile_core(&inputs);
        let r = &out.rows[0];
        assert_eq!(r.nhap_final, 9.0);
        assert_eq!(r.ban_final, 9.0);
        assert!(r.has_zero_price_rows);
        assert_eq!(r.sales_line_count, 2);
        assert_eq!(r.diff, 0.0);
    }

    #[test]
    fn test_alias_mapping_rolls_up_pos_to_warehouse() {
        let inputs = ReconcileInputs {
            master_rows: vec![master("VN201074", "(CK) SEMI CARAMEL WALNUT POUND CAKE", 1.0)],
            sales: vec![RawSalesRow {
                item_id: "VN102159".to_string(),
                item_name: "CARAMEL WALNUT POUND CAKE".to_string(),
                group_name: None,
                category_name: None,
                unit_id: None,
                quantity: 1.0,
                unit_price: 165000.0,
            }],
            aliases: vec![SkuAlias {
                id: None,
                source_code: "VN102159".to_string(),
                target_item_id: "VN201074".to_string(),
                source_name_hint: None,
                applies_to: "ALL".to_string(),
                note: None,
                created_at: None,
            }],
            ..Default::default()
        };
        let out = run_reconcile_core(&inputs);
        let r = &out.rows[0];
        assert_eq!(r.ban_final, 1.0);
        assert_eq!(r.alias_breakdown.len(), 1);
        assert_eq!(r.alias_breakdown[0].source_code, "VN102159");
        assert_eq!(r.diff, 0.0);
    }

    #[test]
    fn test_left_join_runs_before_exclusion_ck_vn201() {
        let inputs = ReconcileInputs {
            master_rows: vec![master("VN201074", "(CK) SEMI CARAMEL WALNUT POUND CAKE", 0.0)],
            nhap: vec![
                RawMovementRow {
                    item_id: "VN201074".to_string(),
                    item_name: "(CK) SEMI CARAMEL WALNUT POUND CAKE".to_string(),
                    group_code: None,
                    group_name: None,
                    unit_id: None,
                    quantity: 5.0,
                },
                RawMovementRow {
                    item_id: "VN201070".to_string(),
                    item_name: "(CK) CHILLI MUSTARD SAUCE (200G/BN)".to_string(),
                    group_code: None,
                    group_name: None,
                    unit_id: None,
                    quantity: 0.2,
                },
            ],
            exclusions: vec![ExclusionRule {
                id: None,
                rule_type: ExclusionRuleType::NameContains,
                pattern: "(CK)".to_string(),
                is_active: true,
            }],
            ..Default::default()
        };
        let out = run_reconcile_core(&inputs);
        assert_eq!(out.rows[0].nhap_final, 5.0);
        assert!(out.unmapped_candidates.is_empty());
        assert_eq!(out.excluded_items.len(), 1);
        assert_eq!(out.excluded_items[0].item_id, "VN201070");
    }

    #[test]
    fn test_lowercase_master_code_matches_uppercase_inputs() {
        let inputs = ReconcileInputs {
            master_rows: vec![master(" vn102378 ", "HONEY GRILL CHICKEN MACARONI", 0.0)],
            nhap: vec![RawMovementRow {
                item_id: "VN102378".to_string(),
                item_name: "HONEY GRILL CHICKEN MACARONI".to_string(),
                group_code: None,
                group_name: None,
                unit_id: None,
                quantity: 2.0,
            }],
            sales: vec![RawSalesRow {
                item_id: "VN102378".to_string(),
                item_name: "HONEY GRILL CHICKEN MACARONI".to_string(),
                group_name: None,
                category_name: None,
                unit_id: None,
                quantity: 1.0,
                unit_price: 110000.0,
            }],
            xuat: XuatFileData {
                goods_rows: vec![RawMovementRow {
                    item_id: "VN102378".to_string(),
                    item_name: "HONEY GRILL CHICKEN MACARONI".to_string(),
                    group_code: None,
                    group_name: None,
                    unit_id: None,
                    quantity: 1.0,
                }],
                bom_product_rows: Vec::new(),
            },
            ..Default::default()
        };
        let out = run_reconcile_core(&inputs);
        assert_eq!(out.rows[0].item_id, "VN102378");
        assert_eq!(out.rows[0].diff, 0.0);
    }

    #[test]
    fn test_manual_override_recomputes_diff_and_preserves_raw() {
        let mut overrides = HashMap::new();
        overrides.insert(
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
        let inputs = ReconcileInputs {
            master_rows: vec![master("VN102416", "RED BEAN MOCHI MATCHA CREAM PASTRY", 0.0)],
            sales: vec![RawSalesRow {
                item_id: "VN102416".to_string(),
                item_name: "RED BEAN MOCHI MATCHA CREAM PASTRY".to_string(),
                group_name: None,
                category_name: None,
                unit_id: None,
                quantity: 1.0,
                unit_price: 48000.0,
            }],
            overrides,
            ..Default::default()
        };
        let out = run_reconcile_core(&inputs);
        let r = &out.rows[0];
        assert_eq!(r.nhap_raw, 0.0);
        assert_eq!(r.nhap_final, 4.0);
        assert_eq!(r.closing_raw, 0.0);
        assert_eq!(r.closing_final, 3.0);
        assert_eq!(r.diff, 0.0);
        assert_eq!(r.overridden_fields, vec!["nhap", "closingStock"]);
    }
}
