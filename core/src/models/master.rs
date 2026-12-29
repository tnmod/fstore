use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MasterItem {
    pub id: Option<i64>,
    pub item_id: String,
    pub item_name: String,
    pub unit_id: String,
    pub product_group: String,
    pub sort_order: i32,
    pub is_active: bool,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SkuAlias {
    pub id: Option<i64>,
    pub source_code: String,
    pub target_item_id: String,
    pub source_name_hint: Option<String>,
    pub applies_to: String, // "ALL" | "SALES" | "NHAP" | "XUAT" | "KIEMKE"
    pub note: Option<String>,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ExclusionRuleType {
    Group,
    Category,
    NameContains,
    CodePrefix,
    CodeExact,
}

impl ExclusionRuleType {
    pub fn as_db_str(&self) -> &'static str {
        match self {
            ExclusionRuleType::Group => "GROUP",
            ExclusionRuleType::Category => "CATEGORY",
            ExclusionRuleType::NameContains => "NAME_CONTAINS",
            ExclusionRuleType::CodePrefix => "CODE_PREFIX",
            ExclusionRuleType::CodeExact => "CODE_EXACT",
        }
    }

    pub fn from_db_str(s: &str) -> Self {
        match s.trim().to_uppercase().as_str() {
            "GROUP" => ExclusionRuleType::Group,
            "CATEGORY" => ExclusionRuleType::Category,
            "NAME_CONTAINS" => ExclusionRuleType::NameContains,
            "CODE_PREFIX" => ExclusionRuleType::CodePrefix,
            "CODE_EXACT" => ExclusionRuleType::CodeExact,
            _ => ExclusionRuleType::NameContains,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExclusionRule {
    pub id: Option<i64>,
    pub rule_type: ExclusionRuleType,
    pub pattern: String,
    pub is_active: bool,
}
