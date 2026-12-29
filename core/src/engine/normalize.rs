use std::collections::HashSet;

pub fn normalize_code(raw: &str) -> String {
    raw.trim().to_uppercase()
}

/// Normalize a product name for resilient matching across POS, ERP, Kiểm kê, and Master List.
pub fn normalize_name(raw: &str) -> String {
    let mut s = raw.trim().to_uppercase();

    // Fix known store typos observed in historical spreadsheets
    const TYPO_FIXES: &[(&str, &str)] = &[
        ("PITASCHIO", "PISTACHIO"),
        ("CRANBERY", "CRANBERRY"),
        ("FUGDE", "FUDGE"),
        ("STAWBERRY", "STRAWBERRY"),
        ("VSILKY", "SILKY"),
        ("MADELIENE", "MADELEINE"),
        ("B EAR", "BEAR"),
        ("PASSTRY", "PASTRY"),
        ("CHEESE MOUSE", "CHEESE MOUSSE"),
        ("CHEES CAKE", "CHEESECAKE"),
        ("CREAMCHEESE", "CREAM CHEESE"),
        ("REDVELVET", "RED VELVET"),
        ("COFFE", "COFFEE"),
        ("TARTE", "TART"),
        ("BERY", "BERRY"),
        ("CHOCOCHIP", "CHOCO CHIP"),
        ("FRESHCREAM", "FRESH CREAM"),
        ("SLICED", "SLICE"),
    ];
    for (bad, good) in TYPO_FIXES {
        s = s.replace(bad, good);
    }

    // Strip common noise prefixes/tags (warehouse, size, packaging variants)
    const NOISE_TAGS: &[&str] = &[
        "(B2B)",
        "(HC)",
        "(CK)",
        "(VN)",
        "(IMP)",
        "(15)",
        "(18)",
        "(1)",
        "(2)",
        "(3)",
        "(SHORT)",
        "(SLICE)",
        "(SLICED)",
        "(5PCS)",
        "(6PCS)",
        "(8PCS)",
        "(2PCS)",
        "(2 PCS)",
        "(3EA)",
        "(2EA)",
        "SEMI ",
    ];
    for tag in NOISE_TAGS {
        s = s.replace(tag, " ");
    }

    // Strip trailing numeric code suffixes like "_122617" or "_573602"
    if let Some(idx) = s.rfind('_') {
        let tail = &s[idx + 1..];
        if !tail.is_empty() && tail.chars().all(|c| c.is_ascii_digit()) {
            s.truncate(idx);
        }
    }

    // Replace punctuation with spaces and collapse whitespace
    let cleaned: String = s
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == ' ' {
                c
            } else {
                ' '
            }
        })
        .collect();

    cleaned
        .split_whitespace()
        .filter(|tok| {
            // Drop standalone noise tokens after punctuation stripping
            !matches!(*tok, "SEMI" | "CK" | "HC" | "B2B" | "SHORT" | "SLICE" | "SLICED" | "1" | "2" | "3" | "15" | "18")
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Dice coefficient on deduplicated normalized word tokens: 2 * |A ∩ B| / (|A| + |B|).
pub fn token_similarity(a: &str, b: &str) -> f64 {
    let na = normalize_name(a);
    let nb = normalize_name(b);
    if na.is_empty() || nb.is_empty() {
        return 0.0;
    }
    if na == nb {
        return 1.0;
    }
    let ta: HashSet<&str> = na.split_whitespace().collect();
    let tb: HashSet<&str> = nb.split_whitespace().collect();
    let inter = ta.intersection(&tb).count() as f64;
    (2.0 * inter) / ((ta.len() + tb.len()) as f64)
}

/// Infer a stable product group used for ranking symmetric miskey (+k / -k) pairs.
pub fn infer_product_group(name: &str, raw_group: Option<&str>) -> String {
    let n = name.trim().to_uppercase();

    // Check specific high-signal product families first (matches NOTE LỆCH miskey history)
    if n.contains("COOKIE") {
        if n.contains("BOX") {
            return "COOKIE_BOX".to_string();
        }
        return "COOKIE".to_string();
    }
    if n.contains("LOAF") {
        return "LOAF".to_string();
    }
    if n.contains("DONUT") {
        return "DONUT".to_string();
    }
    if n.contains("SALAD") {
        return "SALAD".to_string();
    }
    if n.contains("SANDWICH") || n.contains("EGG HOLIC") || n.contains("TUNA HOLIC") {
        return "SANDWICH".to_string();
    }
    if n.contains("PUDDING") {
        return "PUDDING".to_string();
    }
    if n.contains("MADELEINE") || n.contains("MADELIENE") {
        return "MADELEINE".to_string();
    }
    if n.contains("MACARON") {
        return "MACARON".to_string();
    }
    if n.contains("ROLL CAKE") || n.contains("POUND CAKE") {
        if n.contains("SLICE") {
            return "ROLL_CAKE_SLICE".to_string();
        }
        if n.contains("MINI") {
            return "ROLL_CAKE_MINI".to_string();
        }
        return "ROLL_CAKE".to_string();
    }
    if n.contains("SHORT") || n.contains("SLICE") {
        return "SHORT_CAKE".to_string();
    }
    if n.contains("CASTELLA") {
        return "CASTELLA".to_string();
    }
    if n.contains("TART") {
        return "TART".to_string();
    }
    if n.contains("WATER") {
        return "WATER".to_string();
    }
    if n.contains("CAKE") || n.contains("CHEESECAKE") || n.contains("MOUSSE") || n.contains("YULE LOG") {
        return "WHOLE_CAKE".to_string();
    }
    if n.contains("CROISSANT") || n.contains("PASTRY") || n.contains("PAIN AU") {
        return "PASTRY".to_string();
    }
    if n.contains("BREAD") || n.contains("ROLL") || n.contains("BAGUETTE") || n.contains("MOCHI") {
        return "BREAD".to_string();
    }

    if let Some(g) = raw_group {
        let gu = g.trim().to_uppercase();
        if !gu.is_empty() {
            return gu.replace(' ', "_");
        }
    }
    "OTHER".to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_code_trim_upper() {
        assert_eq!(normalize_code(" vn102378 "), "VN102378");
        assert_eq!(normalize_code("Vn102159"), "VN102159");
    }

    #[test]
    fn test_name_similarity_alias_caramel_walnut() {
        let sim = token_similarity(
            "CARAMEL WALNUT POUND CAKE",
            "(CK) SEMI CARAMEL WALNUT POUND CAKE",
        );
        assert!(sim >= 0.99, "expected >= 0.99, got {sim}");
    }

    #[test]
    fn test_name_similarity_swapped_matcha_below_threshold() {
        let sim = token_similarity(
            "RED BEAN MOCHI MATCHA CREAM PASTRY",
            "PISTACHIO MATCHA CREAM TART",
        );
        assert!(sim < 0.45, "expected < 0.45, got {sim}");
    }

    #[test]
    fn test_name_similarity_size_prefix_ignored() {
        let sim = token_similarity("(18) BLACK FOREST CAKE", "BLACK FOREST CAKE (2)");
        assert!(sim >= 0.8, "expected >= 0.8, got {sim}");
    }

    #[test]
    fn test_name_similarity_typos_handled() {
        assert!(token_similarity("MINI VSILKY RAISIN ROLL CAKE", "MINI SILKY RAISIN ROLL CAKE") >= 0.99);
        assert!(token_similarity("CUTIE B EAR CHOCO CAKE 2", "(18) CUTIE BEAR CHOCO CAKE") >= 0.99);
        assert!(token_similarity("PITASCHIO MATCHA CREAM TART", "PISTACHIO MATCHA CREAM TART") >= 0.99);
    }

    #[test]
    fn test_infer_product_group_separates_cookie_box_and_single() {
        assert_eq!(infer_product_group("COOKIE PECAN CHOCO", None), "COOKIE");
        assert_eq!(
            infer_product_group("COOKIE PECAN CHOCO (BOX)", None),
            "COOKIE_BOX"
        );
        assert_eq!(
            infer_product_group("RAISIN LOAF BREAD (6PCS)", None),
            "LOAF"
        );
    }
}
