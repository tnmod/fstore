PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS master_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id TEXT NOT NULL UNIQUE,
    item_name TEXT NOT NULL,
    unit_id TEXT NOT NULL DEFAULT 'CAI',
    product_group TEXT NOT NULL DEFAULT 'OTHER',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sku_aliases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_code TEXT NOT NULL UNIQUE,
    target_item_id TEXT NOT NULL,
    source_name_hint TEXT,
    applies_to TEXT NOT NULL DEFAULT 'ALL',
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS exclusion_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    rule_type TEXT NOT NULL,
    pattern TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    UNIQUE(rule_type, pattern)
);

-- NO table-level UNIQUE(reconcile_date): use partial unique indexes below so a
-- FINALIZED date can be reopened concurrently as a DRAFT for editing.
CREATE TABLE IF NOT EXISTS reconciliation_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reconcile_date TEXT NOT NULL,
    store_name TEXT NOT NULL DEFAULT 'fstore',
    source_mode TEXT NOT NULL,
    source_workbook_path TEXT,
    source_sheet_name TEXT,
    output_excel_path TEXT,
    total_items INTEGER NOT NULL DEFAULT 0,
    matched_count INTEGER NOT NULL DEFAULT 0,
    discrepancy_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    draft_json TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_finalized_date
    ON reconciliation_sessions(reconcile_date)
    WHERE status = 'FINALIZED';

CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_draft_date
    ON reconciliation_sessions(reconcile_date)
    WHERE status = 'DRAFT';

CREATE TABLE IF NOT EXISTS reconciliation_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL REFERENCES reconciliation_sessions(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    item_name TEXT NOT NULL,
    unit_id TEXT NOT NULL,
    product_group TEXT NOT NULL DEFAULT 'OTHER',
    excel_row_index INTEGER,
    prev_stock_raw REAL NOT NULL DEFAULT 0,
    prev_stock_final REAL NOT NULL DEFAULT 0,
    nhap_raw REAL NOT NULL DEFAULT 0,
    nhap_final REAL NOT NULL DEFAULT 0,
    ban_raw REAL NOT NULL DEFAULT 0,
    ban_final REAL NOT NULL DEFAULT 0,
    xuat_huy_raw REAL NOT NULL DEFAULT 0,
    xuat_huy_final REAL NOT NULL DEFAULT 0,
    xuat_huy_total REAL NOT NULL DEFAULT 0,
    xuat_huy_kitchen REAL NOT NULL DEFAULT 0,
    kitchen_loss_breakdown_json TEXT,
    closing_raw REAL NOT NULL DEFAULT 0,
    closing_final REAL NOT NULL DEFAULT 0,
    diff REAL NOT NULL DEFAULT 0,
    has_zero_price_rows INTEGER NOT NULL DEFAULT 0,
    sales_line_count INTEGER NOT NULL DEFAULT 0,
    unit_price REAL,
    alias_breakdown_json TEXT,
    overridden_fields_json TEXT,
    override_reason TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS discrepancy_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL REFERENCES reconciliation_sessions(id) ON DELETE CASCADE,
    reconcile_date TEXT NOT NULL,
    item_id TEXT NOT NULL,
    item_name TEXT NOT NULL,
    diff_qty REAL NOT NULL,
    reason_type TEXT NOT NULL DEFAULT 'Chưa rõ lý do',
    paired_item_id TEXT,
    note TEXT NOT NULL DEFAULT '',
    resolution_status TEXT NOT NULL DEFAULT 'chưa xử lý',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Default SKU Alias (real store data: POS VN102159 -> VN201074, VN102160 -> VN201075)
INSERT OR IGNORE INTO sku_aliases (source_code, target_item_id, source_name_hint, applies_to, note)
VALUES (
    'VN102159',
    'VN201074',
    'CARAMEL WALNUT POUND CAKE',
    'ALL',
    'Cặp mã POS và mã kho CK mặc định (cùng loại bánh).'
);

INSERT OR IGNORE INTO sku_aliases (source_code, target_item_id, source_name_hint, applies_to, note)
VALUES (
    'VN102160',
    'VN201075',
    'CHOCOLATE POUND CAKE',
    'ALL',
    'Cặp mã POS và mã kho CK mặc định (cùng loại bánh Chocolate Pound Cake).'
);

-- Default Exclusion Rules (5 types; NOTE: Master List Left Join always runs FIRST!)
INSERT OR IGNORE INTO exclusion_rules (rule_type, pattern, is_active) VALUES
    ('GROUP', 'RAWMATERIAL', 1),
    ('GROUP', 'MATERIAL', 1),
    ('GROUP', 'DOUGH', 1),
    ('GROUP', 'CKHCM', 1),
    ('GROUP', 'CK HCM', 1),
    ('GROUP', 'COFFEE', 1),
    ('GROUP', 'TEA', 1),
    ('GROUP', 'OTHERS DRINK', 1),
    ('GROUP', 'NON FOOD (MERCH)', 1),
    ('GROUP', 'SUPPLIES', 1),
    ('GROUP', 'MERCHANSIDE', 1),
    ('GROUP', '1700', 1),
    ('CATEGORY', 'Drinks', 1),
    ('CATEGORY', 'Merchandise', 1),
    ('NAME_CONTAINS', '(B2B)', 1),
    ('NAME_CONTAINS', '(CK)', 1),
    ('NAME_CONTAINS', '(SEMI)', 1),
    ('CODE_PREFIX', 'MY5', 1),
    ('CODE_PREFIX', 'VN200', 1),
    ('CODE_PREFIX', 'VN6', 1),
    ('CODE_PREFIX', 'VN7', 1),
    ('CODE_PREFIX', 'VN8', 1),
    ('CODE_PREFIX', 'VN9', 1),
    ('CODE_PREFIX', 'P0', 1),
    ('CODE_PREFIX', 'ST', 1);

CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
