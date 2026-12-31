use std::path::{Path, PathBuf};
use std::sync::Mutex;

use rusqlite::{params, Connection, OptionalExtension};
use thiserror::Error;

pub const CURRENT_DB_SCHEMA_VERSION: i64 = 1;
pub const CURRENT_EXCLUSION_SEED_VERSION: i64 = 2;
pub const APP_MIN_ROLLBACK_VERSION: &str = "1.0.0";

pub fn max_semver_str(a: &str, b: &str) -> String {
    let parse = |s: &str| semver::Version::parse(s.trim().trim_start_matches('v'));
    match (parse(a), parse(b)) {
        (Ok(va), Ok(vb)) => {
            if va >= vb {
                va.to_string()
            } else {
                vb.to_string()
            }
        }
        (Ok(va), Err(_)) => va.to_string(),
        (Err(_), Ok(vb)) => vb.to_string(),
        (Err(_), Err(_)) => APP_MIN_ROLLBACK_VERSION.to_string(),
    }
}

use crate::models::{
    DiscrepancyLogInput, DiscrepancyLogRecord, DraftPayload, ExclusionRule, ExclusionRuleType,
    KitchenLossContribution, MasterItem, ReconciliationRow, SessionDetail, SessionSummary,
    SkuAlias, SourceMode, SystemTaskEntry,
};

#[derive(Debug, Error)]
pub enum DbError {
    #[error("Lỗi cơ sở dữ liệu SQLite: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("Lỗi JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Lỗi khóa dữ liệu nội bộ")]
    Lock,
    #[error("Không tìm thấy dữ liệu: {0}")]
    NotFound(String),
    #[error("{0}")]
    Validation(String),
}

pub struct Database {
    conn: Mutex<Connection>,
    db_path: Option<PathBuf>,
}

fn norm_code(raw: &str) -> String {
    raw.trim().to_uppercase()
}

fn source_mode_to_str(mode: SourceMode) -> &'static str {
    match mode {
        SourceMode::Excel => "EXCEL",
        SourceMode::Sqlite => "SQLITE",
    }
}

fn source_mode_from_str(s: &str) -> SourceMode {
    match s.trim().to_uppercase().as_str() {
        "SQLITE" => SourceMode::Sqlite,
        _ => SourceMode::Excel,
    }
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, DbError> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).ok();
        }
        let conn = Connection::open(path)?;
        let db = Self {
            conn: Mutex::new(conn),
            db_path: Some(path.to_path_buf()),
        };
        db.init_schema()?;
        Ok(db)
    }

    pub fn open_in_memory() -> Result<Self, DbError> {
        let conn = Connection::open_in_memory()?;
        let db = Self {
            conn: Mutex::new(conn),
            db_path: None,
        };
        db.init_schema()?;
        Ok(db)
    }

    fn init_schema(&self) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        conn.execute_batch(include_str!("schema.sql"))?;
        Self::migrate_reconciliation_lines_columns(&conn)?;
        Self::migrate_reconciliation_sessions_columns(&conn)?;
        Self::migrate_discrepancy_and_system_tasks(&conn)?;
        Self::migrate_exclusion_rules_seed_v2(&conn)?;
        Self::sync_app_meta(&conn)?;
        Ok(())
    }

    fn sync_app_meta(conn: &Connection) -> Result<(), DbError> {
        let existing_schema: Option<String> = conn
            .query_row(
                "SELECT value FROM app_meta WHERE key = 'schema_version'",
                [],
                |row| row.get(0),
            )
            .optional()?;
        let existing_schema_num = existing_schema
            .and_then(|s| s.parse::<i64>().ok())
            .unwrap_or(0);
        let next_schema = existing_schema_num.max(CURRENT_DB_SCHEMA_VERSION);
        conn.execute(
            "INSERT INTO app_meta (key, value, updated_at)
             VALUES ('schema_version', ?1, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET
                value = excluded.value,
                updated_at = datetime('now')",
            params![next_schema.to_string()],
        )?;

        let existing_min: Option<String> = conn
            .query_row(
                "SELECT value FROM app_meta WHERE key = 'min_compatible_version'",
                [],
                |row| row.get(0),
            )
            .optional()?;
        let next_min = match existing_min {
            Some(prev) => max_semver_str(&prev, APP_MIN_ROLLBACK_VERSION),
            None => APP_MIN_ROLLBACK_VERSION.to_string(),
        };
        conn.execute(
            "INSERT INTO app_meta (key, value, updated_at)
             VALUES ('min_compatible_version', ?1, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET
                value = excluded.value,
                updated_at = datetime('now')",
            params![next_min],
        )?;
        Ok(())
    }

    fn migrate_exclusion_rules_seed_v2(conn: &Connection) -> Result<(), DbError> {
        let current: Option<String> = conn
            .query_row(
                "SELECT value FROM app_meta WHERE key = 'exclusion_rules_seed_version'",
                [],
                |row| row.get(0),
            )
            .optional()?;
        let ver = current.and_then(|s| s.parse::<i64>().ok()).unwrap_or(0);
        if ver >= CURRENT_EXCLUSION_SEED_VERSION {
            return Ok(());
        }
        const SEED_V2: &[(&str, &str)] = &[
            ("CODE_PREFIX", "MY6"),
            ("CODE_PREFIX", "MY7"),
            ("CODE_PREFIX", "MY9"),
            ("CODE_PREFIX", "KR6"),
            ("CODE_PREFIX", "VN3"),
            ("NAME_CONTAINS", "CANDLE"),
            ("NAME_CONTAINS", "PAPER CUP"),
        ];
        for (rule_type, pattern) in SEED_V2 {
            conn.execute(
                "INSERT OR IGNORE INTO exclusion_rules (rule_type, pattern, is_active)
                 VALUES (?1, ?2, 1)",
                params![rule_type, pattern],
            )?;
        }
        conn.execute(
            "INSERT INTO app_meta (key, value, updated_at)
             VALUES ('exclusion_rules_seed_version', ?1, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET
                value = excluded.value,
                updated_at = datetime('now')",
            params![CURRENT_EXCLUSION_SEED_VERSION.to_string()],
        )?;
        Ok(())
    }

    pub fn get_min_compatible_version(&self) -> Result<String, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let val: Option<String> = conn
            .query_row(
                "SELECT value FROM app_meta WHERE key = 'min_compatible_version'",
                [],
                |row| row.get(0),
            )
            .optional()?;
        Ok(match val {
            Some(v) => max_semver_str(&v, APP_MIN_ROLLBACK_VERSION),
            None => APP_MIN_ROLLBACK_VERSION.to_string(),
        })
    }

    pub fn set_app_meta(&self, key: &str, value: &str) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        conn.execute(
            "INSERT INTO app_meta (key, value, updated_at)
             VALUES (?1, ?2, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET
                value = excluded.value,
                updated_at = datetime('now')",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn create_backup(&self, label: &str) -> Result<Option<PathBuf>, DbError> {
        let Some(ref db_path) = self.db_path else {
            return Ok(None);
        };
        let parent = match db_path.parent() {
            Some(p) if !p.as_os_str().is_empty() => p,
            _ => Path::new("."),
        };
        let backups_dir = parent.join("backups");
        std::fs::create_dir_all(&backups_dir)
            .map_err(|e| DbError::Validation(format!("Không thể tạo thư mục sao lưu: {}", e)))?;

        let sanitized: String = label
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-' || *c == '_')
            .collect();
        let safe_label = if sanitized.is_empty() {
            "backup"
        } else {
            &sanitized
        };
        let stamp = chrono::Local::now().format("%Y%m%d_%H%M%S_%3f");
        let file_name = format!("fstore_{}_{}.db", safe_label, stamp);
        let dest_path = backups_dir.join(file_name);
        let dest_str = dest_path.to_string_lossy().to_string();

        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        conn.execute("VACUUM INTO ?1", params![dest_str])?;
        drop(conn);

        // Prune fstore_*.db backups, keeping the 5 newest by filename timestamp
        if let Ok(entries) = std::fs::read_dir(&backups_dir) {
            let mut backup_files: Vec<(String, PathBuf)> = entries
                .filter_map(|e| e.ok())
                .filter_map(|e| {
                    let path = e.path();
                    if !path.is_file() {
                        return None;
                    }
                    let name = path.file_name()?.to_string_lossy().to_string();
                    if name.starts_with("fstore_") && name.ends_with(".db") {
                        Some((name, path))
                    } else {
                        None
                    }
                })
                .collect();
            backup_files.sort_by(|a, b| b.0.cmp(&a.0));
            for (_, old_path) in backup_files.into_iter().skip(5) {
                let _ = std::fs::remove_file(old_path);
            }
        }

        Ok(Some(dest_path))
    }

    fn migrate_reconciliation_lines_columns(conn: &Connection) -> Result<(), DbError> {
        let mut stmt = conn.prepare("PRAGMA table_info(reconciliation_lines)")?;
        let existing: std::collections::HashSet<String> = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .collect::<Result<_, _>>()?;
        drop(stmt);

        let migrations = [
            (
                "xuat_huy_total",
                "ALTER TABLE reconciliation_lines ADD COLUMN xuat_huy_total REAL NOT NULL DEFAULT 0",
            ),
            (
                "xuat_huy_kitchen",
                "ALTER TABLE reconciliation_lines ADD COLUMN xuat_huy_kitchen REAL NOT NULL DEFAULT 0",
            ),
            (
                "kitchen_loss_breakdown_json",
                "ALTER TABLE reconciliation_lines ADD COLUMN kitchen_loss_breakdown_json TEXT",
            ),
        ];
        for (col, sql) in migrations {
            if !existing.contains(col) {
                conn.execute(sql, [])?;
            }
        }
        Ok(())
    }

    fn migrate_reconciliation_sessions_columns(conn: &Connection) -> Result<(), DbError> {
        let mut stmt = conn.prepare("PRAGMA table_info(reconciliation_sessions)")?;
        let existing: std::collections::HashSet<String> = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .collect::<Result<_, _>>()?;
        drop(stmt);
        if !existing.contains("prev_source_date") {
            conn.execute(
                "ALTER TABLE reconciliation_sessions ADD COLUMN prev_source_date TEXT",
                [],
            )?;
        }
        Ok(())
    }

    fn migrate_discrepancy_and_system_tasks(conn: &Connection) -> Result<(), DbError> {
        let mut stmt = conn.prepare("PRAGMA table_info(discrepancy_logs)")?;
        let existing: std::collections::HashSet<String> = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .collect::<Result<_, _>>()?;
        drop(stmt);
        if !existing.contains("push_to_system_tasks") {
            conn.execute(
                "ALTER TABLE discrepancy_logs ADD COLUMN push_to_system_tasks INTEGER NOT NULL DEFAULT 1",
                [],
            )?;
        }
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS system_task_exports (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                reconcile_date TEXT NOT NULL,
                note_sheet_name TEXT NOT NULL,
                sell_sku TEXT NOT NULL,
                sell_name TEXT NOT NULL,
                press_sku TEXT NOT NULL,
                press_name TEXT NOT NULL,
                qty REAL NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );",
        )?;
        Ok(())
    }

    // -------------------------------------------------------------------------
    // Master Items
    // -------------------------------------------------------------------------
    pub fn list_master_items(&self, active_only: bool) -> Result<Vec<MasterItem>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let sql = if active_only {
            "SELECT id, item_id, item_name, unit_id, product_group, sort_order, is_active, updated_at
             FROM master_items WHERE is_active = 1 ORDER BY sort_order ASC, id ASC"
        } else {
            "SELECT id, item_id, item_name, unit_id, product_group, sort_order, is_active, updated_at
             FROM master_items ORDER BY sort_order ASC, id ASC"
        };
        let mut stmt = conn.prepare(sql)?;
        let rows = stmt.query_map([], |row| {
            Ok(MasterItem {
                id: Some(row.get(0)?),
                item_id: row.get(1)?,
                item_name: row.get(2)?,
                unit_id: row.get(3)?,
                product_group: row.get(4)?,
                sort_order: row.get(5)?,
                is_active: row.get::<_, i64>(6)? != 0,
                updated_at: row.get(7)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub fn upsert_master_item(&self, item: &MasterItem) -> Result<MasterItem, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        Self::upsert_master_tx(&conn, item, false)
    }

    fn upsert_master_tx(
        conn: &Connection,
        item: &MasterItem,
        preserve_is_active: bool,
    ) -> Result<MasterItem, DbError> {
        let code = norm_code(&item.item_id);
        let name = item.item_name.trim().to_string();
        let unit = if item.unit_id.trim().is_empty() {
            "CAI".to_string()
        } else {
            item.unit_id.trim().to_uppercase()
        };
        let group = if item.product_group.trim().is_empty() {
            "OTHER".to_string()
        } else {
            item.product_group.trim().to_uppercase()
        };
        let sql = if preserve_is_active {
            "INSERT INTO master_items (item_id, item_name, unit_id, product_group, sort_order, is_active, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, datetime('now'))
             ON CONFLICT(item_id) DO UPDATE SET
               item_name = excluded.item_name,
               unit_id = excluded.unit_id,
               product_group = excluded.product_group,
               sort_order = excluded.sort_order,
               updated_at = datetime('now')"
        } else {
            "INSERT INTO master_items (item_id, item_name, unit_id, product_group, sort_order, is_active, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, datetime('now'))
             ON CONFLICT(item_id) DO UPDATE SET
               item_name = excluded.item_name,
               unit_id = excluded.unit_id,
               product_group = excluded.product_group,
               sort_order = excluded.sort_order,
               is_active = excluded.is_active,
               updated_at = datetime('now')"
        };
        conn.execute(
            sql,
            params![code, name, unit, group, item.sort_order, i64::from(item.is_active)],
        )?;
        let out = conn.query_row(
            "SELECT id, item_id, item_name, unit_id, product_group, sort_order, is_active, updated_at
             FROM master_items WHERE item_id = ?1",
            params![code],
            |row| {
                Ok(MasterItem {
                    id: Some(row.get(0)?),
                    item_id: row.get(1)?,
                    item_name: row.get(2)?,
                    unit_id: row.get(3)?,
                    product_group: row.get(4)?,
                    sort_order: row.get(5)?,
                    is_active: row.get::<_, i64>(6)? != 0,
                    updated_at: row.get(7)?,
                })
            },
        )?;
        Ok(out)
    }

    pub fn bulk_upsert_master_items(&self, items: &[MasterItem]) -> Result<usize, DbError> {
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;
        for item in items {
            Self::upsert_master_tx(&tx, item, true)?;
        }
        tx.commit()?;
        Ok(items.len())
    }

    pub fn delete_master_item(&self, item_id: &str) -> Result<(), DbError> {
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;
        let code = norm_code(item_id);
        tx.execute("DELETE FROM master_items WHERE item_id = ?1", params![code])?;
        tx.execute(
            "DELETE FROM sku_aliases WHERE UPPER(TRIM(target_item_id)) = ?1",
            params![code],
        )?;
        tx.commit()?;
        Ok(())
    }

    // -------------------------------------------------------------------------
    // SKU Aliases
    // -------------------------------------------------------------------------
    pub fn list_sku_aliases(&self) -> Result<Vec<SkuAlias>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let mut stmt = conn.prepare(
            "SELECT id, source_code, target_item_id, source_name_hint, applies_to, note, created_at
             FROM sku_aliases ORDER BY id ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(SkuAlias {
                id: Some(row.get(0)?),
                source_code: row.get(1)?,
                target_item_id: row.get(2)?,
                source_name_hint: row.get(3)?,
                applies_to: row.get(4)?,
                note: row.get(5)?,
                created_at: row.get(6)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub fn upsert_sku_alias(&self, alias: &SkuAlias) -> Result<SkuAlias, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let src = norm_code(&alias.source_code);
        let target = norm_code(&alias.target_item_id);
        if src.is_empty() || target.is_empty() {
            return Err(DbError::Validation(
                "Mã phụ và mã chính không được để trống.".to_string(),
            ));
        }
        if src == target {
            return Err(DbError::Validation(format!(
                "Mã '{src}' không thể tự gộp vào chính nó."
            )));
        }
        let applies = if alias.applies_to.trim().is_empty() {
            "ALL".to_string()
        } else {
            alias.applies_to.trim().to_uppercase()
        };
        conn.execute(
            "INSERT INTO sku_aliases (source_code, target_item_id, source_name_hint, applies_to, note)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(source_code) DO UPDATE SET
               target_item_id = excluded.target_item_id,
               source_name_hint = excluded.source_name_hint,
               applies_to = excluded.applies_to,
               note = excluded.note",
            params![src, target, alias.source_name_hint, applies, alias.note],
        )?;
        let out = conn.query_row(
            "SELECT id, source_code, target_item_id, source_name_hint, applies_to, note, created_at
             FROM sku_aliases WHERE source_code = ?1",
            params![src],
            |row| {
                Ok(SkuAlias {
                    id: Some(row.get(0)?),
                    source_code: row.get(1)?,
                    target_item_id: row.get(2)?,
                    source_name_hint: row.get(3)?,
                    applies_to: row.get(4)?,
                    note: row.get(5)?,
                    created_at: row.get(6)?,
                })
            },
        )?;
        Ok(out)
    }

    pub fn delete_sku_alias(&self, source_code: &str) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        conn.execute(
            "DELETE FROM sku_aliases WHERE source_code = ?1",
            params![norm_code(source_code)],
        )?;
        Ok(())
    }

    // -------------------------------------------------------------------------
    // Exclusion Rules
    // -------------------------------------------------------------------------
    pub fn list_exclusion_rules(&self, active_only: bool) -> Result<Vec<ExclusionRule>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let sql = if active_only {
            "SELECT id, rule_type, pattern, is_active FROM exclusion_rules WHERE is_active = 1 ORDER BY id ASC"
        } else {
            "SELECT id, rule_type, pattern, is_active FROM exclusion_rules ORDER BY id ASC"
        };
        let mut stmt = conn.prepare(sql)?;
        let rows = stmt.query_map([], |row| {
            let rt: String = row.get(1)?;
            Ok(ExclusionRule {
                id: Some(row.get(0)?),
                rule_type: ExclusionRuleType::from_db_str(&rt),
                pattern: row.get(2)?,
                is_active: row.get::<_, i64>(3)? != 0,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub fn upsert_exclusion_rule(&self, rule: &ExclusionRule) -> Result<ExclusionRule, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let rt = rule.rule_type.as_db_str();
        let pattern = rule.pattern.trim().to_string();
        if pattern.is_empty() {
            return Err(DbError::Validation(
                "Giá trị mẫu của quy tắc loại trừ không được để trống.".to_string(),
            ));
        }
        let resolved_id: i64 = if let Some(id) = rule.id {
            conn.execute(
                "UPDATE exclusion_rules SET rule_type = ?1, pattern = ?2, is_active = ?3 WHERE id = ?4",
                params![rt, pattern, i64::from(rule.is_active), id],
            )?;
            id
        } else if let Some(existing_id) = conn
            .query_row(
                "SELECT id FROM exclusion_rules WHERE rule_type = ?1 AND UPPER(pattern) = UPPER(?2) LIMIT 1",
                params![rt, pattern],
                |row| row.get::<_, i64>(0),
            )
            .optional()?
        {
            conn.execute(
                "UPDATE exclusion_rules SET is_active = ?1 WHERE id = ?2",
                params![i64::from(rule.is_active), existing_id],
            )?;
            existing_id
        } else {
            conn.execute(
                "INSERT INTO exclusion_rules (rule_type, pattern, is_active)
                 VALUES (?1, ?2, ?3)",
                params![rt, pattern, i64::from(rule.is_active)],
            )?;
            conn.last_insert_rowid()
        };
        let out = conn.query_row(
            "SELECT id, rule_type, pattern, is_active FROM exclusion_rules WHERE id = ?1",
            params![resolved_id],
            |row| {
                let rtype: String = row.get(1)?;
                Ok(ExclusionRule {
                    id: Some(row.get(0)?),
                    rule_type: ExclusionRuleType::from_db_str(&rtype),
                    pattern: row.get(2)?,
                    is_active: row.get::<_, i64>(3)? != 0,
                })
            },
        )?;
        Ok(out)
    }

    pub fn bulk_upsert_exclusion_rules(&self, rules: &[ExclusionRule]) -> Result<usize, DbError> {
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;
        let mut saved = 0usize;
        for rule in rules {
            let rt = rule.rule_type.as_db_str();
            let pattern = rule.pattern.trim();
            if pattern.is_empty() {
                continue;
            }
            if let Some(id) = rule.id {
                tx.execute(
                    "UPDATE exclusion_rules SET rule_type = ?1, pattern = ?2, is_active = ?3 WHERE id = ?4",
                    params![rt, pattern, i64::from(rule.is_active), id],
                )?;
            } else if let Some(existing_id) = tx
                .query_row(
                    "SELECT id FROM exclusion_rules WHERE rule_type = ?1 AND UPPER(pattern) = UPPER(?2) LIMIT 1",
                    params![rt, pattern],
                    |row| row.get::<_, i64>(0),
                )
                .optional()?
            {
                tx.execute(
                    "UPDATE exclusion_rules SET is_active = ?1 WHERE id = ?2",
                    params![i64::from(rule.is_active), existing_id],
                )?;
            } else {
                tx.execute(
                    "INSERT INTO exclusion_rules (rule_type, pattern, is_active)
                     VALUES (?1, ?2, ?3)",
                    params![rt, pattern, i64::from(rule.is_active)],
                )?;
            }
            saved += 1;
        }
        tx.commit()?;
        Ok(saved)
    }

    pub fn delete_exclusion_rule(&self, id: i64) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        conn.execute("DELETE FROM exclusion_rules WHERE id = ?1", params![id])?;
        Ok(())
    }

    // -------------------------------------------------------------------------
    // Sessions (DRAFT + FINALIZED with partial unique indexes)
    // -------------------------------------------------------------------------
    pub fn save_draft_session(&self, draft: &DraftPayload) -> Result<i64, DbError> {
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM reconciliation_sessions WHERE reconcile_date = ?1 AND status = 'DRAFT'",
            params![draft.reconcile_date],
        )?;
        let mut payload = draft.clone();
        payload.updated_at = Some(chrono::Utc::now().to_rfc3339());
        let json = serde_json::to_string(&payload)?;
        let (total, matched, disc) = if let Some(ref res) = draft.result {
            (
                res.summary.total_items as i64,
                res.summary.matched_count as i64,
                res.summary.discrepancy_count as i64,
            )
        } else {
            (0, 0, 0)
        };
        tx.execute(
            "INSERT INTO reconciliation_sessions
               (reconcile_date, store_name, source_mode, source_workbook_path, source_sheet_name,
                total_items, matched_count, discrepancy_count, status, draft_json, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'DRAFT', ?9, datetime('now'))",
            params![
                draft.reconcile_date,
                draft.store_name,
                source_mode_to_str(draft.source_mode),
                draft.master_workbook_path,
                draft.master_sheet_name,
                total,
                matched,
                disc,
                json,
            ],
        )?;
        let id = tx.last_insert_rowid();
        tx.commit()?;
        Ok(id)
    }

    pub fn load_latest_draft(&self) -> Result<Option<DraftPayload>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let raw: Option<String> = conn
            .query_row(
                "SELECT draft_json FROM reconciliation_sessions
                 WHERE status = 'DRAFT' AND draft_json IS NOT NULL
                 ORDER BY updated_at DESC, id DESC LIMIT 1",
                [],
                |row| row.get(0),
            )
            .optional()?;
        match raw {
            Some(s) => Ok(Some(serde_json::from_str(&s)?)),
            None => Ok(None),
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn finalize_session_atomic(
        &self,
        reconcile_date: &str,
        store_name: &str,
        source_mode: SourceMode,
        source_workbook_path: Option<&str>,
        source_sheet_name: Option<&str>,
        prev_source_date: Option<&str>,
        output_excel_path: Option<&str>,
        lines: &[ReconciliationRow],
        discrepancy_logs: &[DiscrepancyLogInput],
        sync_master_items: bool,
    ) -> Result<i64, DbError> {
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;

        // Atomically replace any existing FINALIZED and DRAFT sessions for this date
        tx.execute(
            "DELETE FROM reconciliation_sessions WHERE reconcile_date = ?1 AND status IN ('FINALIZED', 'DRAFT')",
            params![reconcile_date],
        )?;

        let total = lines.len() as i64;
        let matched = lines.iter().filter(|l| l.diff.abs() < 1e-6).count() as i64;
        let disc = total - matched;

        tx.execute(
            "INSERT INTO reconciliation_sessions
               (reconcile_date, store_name, source_mode, source_workbook_path, source_sheet_name,
                prev_source_date, output_excel_path, total_items, matched_count, discrepancy_count, status, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'FINALIZED', datetime('now'))",
            params![
                reconcile_date,
                store_name,
                source_mode_to_str(source_mode),
                source_workbook_path,
                source_sheet_name,
                prev_source_date,
                output_excel_path,
                total,
                matched,
                disc,
            ],
        )?;
        let session_id = tx.last_insert_rowid();

        for (idx, line) in lines.iter().enumerate() {
            let alias_json = serde_json::to_string(&line.alias_breakdown)?;
            let kitchen_json = serde_json::to_string(&line.kitchen_loss_breakdown)?;
            let ov_json = serde_json::to_string(&line.overridden_fields)?;
            tx.execute(
                "INSERT INTO reconciliation_lines
                   (session_id, item_id, item_name, unit_id, product_group, excel_row_index,
                    prev_stock_raw, prev_stock_final, nhap_raw, nhap_final, ban_raw, ban_final,
                    xuat_huy_raw, xuat_huy_final, xuat_huy_total, xuat_huy_kitchen,
                    kitchen_loss_breakdown_json, closing_raw, closing_final, diff,
                    has_zero_price_rows, sales_line_count, unit_price, alias_breakdown_json,
                    overridden_fields_json, override_reason, sort_order)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27)",
                params![
                    session_id,
                    norm_code(&line.item_id),
                    line.item_name,
                    line.unit_id,
                    line.product_group,
                    line.excel_row_index,
                    line.prev_stock_raw,
                    line.prev_stock_final,
                    line.nhap_raw,
                    line.nhap_final,
                    line.ban_raw,
                    line.ban_final,
                    line.xuat_huy_raw,
                    line.xuat_huy_final,
                    line.xuat_huy_total_raw,
                    line.xuat_huy_kitchen_raw,
                    kitchen_json,
                    line.closing_raw,
                    line.closing_final,
                    line.diff,
                    i64::from(line.has_zero_price_rows),
                    line.sales_line_count as i64,
                    line.unit_price,
                    alias_json,
                    ov_json,
                    line.override_reason,
                    idx as i32,
                ],
            )?;

            if sync_master_items || line.is_new_master_item {
                let m = MasterItem {
                    id: None,
                    item_id: line.item_id.clone(),
                    item_name: line.item_name.clone(),
                    unit_id: line.unit_id.clone(),
                    product_group: line.product_group.clone(),
                    sort_order: idx as i32,
                    is_active: true,
                    updated_at: None,
                };
                Self::upsert_master_tx(&tx, &m, !line.is_new_master_item)?;
            }
        }

        for log in discrepancy_logs {
            let status = log
                .resolution_status
                .as_deref()
                .unwrap_or("chưa xử lý")
                .to_string();
            tx.execute(
                "INSERT INTO discrepancy_logs
                   (session_id, reconcile_date, item_id, item_name, diff_qty, reason_type,
                    paired_item_id, note, resolution_status, push_to_system_tasks)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![
                    session_id,
                    reconcile_date,
                    norm_code(&log.item_id),
                    log.item_name,
                    log.diff_qty,
                    log.reason_type,
                    log.paired_item_id.as_deref().map(norm_code),
                    log.note,
                    status,
                    i64::from(log.push_to_system_tasks),
                ],
            )?;
        }

        tx.commit()?;
        Ok(session_id)
    }

    pub fn get_latest_finalized_before(
        &self,
        reconcile_date: &str,
    ) -> Result<Option<SessionDetail>, DbError> {
        let id: Option<i64> = {
            let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
            conn.query_row(
                "SELECT id FROM reconciliation_sessions
                 WHERE status = 'FINALIZED' AND reconcile_date < ?1
                 ORDER BY reconcile_date DESC, id DESC LIMIT 1",
                params![reconcile_date],
                |row| row.get(0),
            )
            .optional()?
        };
        match id {
            Some(sid) => Ok(Some(self.get_session_detail(sid)?)),
            None => Ok(None),
        }
    }

    pub fn list_finalized_sessions(&self) -> Result<Vec<SessionSummary>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let mut stmt = conn.prepare(
            "SELECT s.id, s.reconcile_date, s.store_name, s.source_mode, s.source_workbook_path, s.source_sheet_name,
                    s.output_excel_path, s.total_items, s.matched_count, s.discrepancy_count, s.status, s.created_at,
                    s.prev_source_date,
                    (SELECT COUNT(*) FROM reconciliation_lines l
                     WHERE l.session_id = s.id
                       AND l.overridden_fields_json IS NOT NULL
                       AND TRIM(l.overridden_fields_json) NOT IN ('', '[]')) AS overridden_count
             FROM reconciliation_sessions s
             WHERE s.status = 'FINALIZED'
             ORDER BY s.reconcile_date DESC, s.id DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            let mode_s: String = row.get(3)?;
            Ok(SessionSummary {
                id: row.get(0)?,
                reconcile_date: row.get(1)?,
                store_name: row.get(2)?,
                source_mode: source_mode_from_str(&mode_s),
                source_workbook_path: row.get(4)?,
                source_sheet_name: row.get(5)?,
                output_excel_path: row.get(6)?,
                total_items: row.get::<_, i64>(7)? as usize,
                matched_count: row.get::<_, i64>(8)? as usize,
                discrepancy_count: row.get::<_, i64>(9)? as usize,
                prev_source_date: row.get(12)?,
                overridden_count: row.get::<_, i64>(13)? as usize,
                status: row.get(10)?,
                created_at: row.get(11)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub fn get_session_detail(&self, session_id: i64) -> Result<SessionDetail, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let summary = conn
            .query_row(
                "SELECT s.id, s.reconcile_date, s.store_name, s.source_mode, s.source_workbook_path, s.source_sheet_name,
                        s.output_excel_path, s.total_items, s.matched_count, s.discrepancy_count, s.status, s.created_at,
                        s.prev_source_date,
                        (SELECT COUNT(*) FROM reconciliation_lines l
                         WHERE l.session_id = s.id
                           AND l.overridden_fields_json IS NOT NULL
                           AND TRIM(l.overridden_fields_json) NOT IN ('', '[]')) AS overridden_count
                 FROM reconciliation_sessions s WHERE s.id = ?1",
                params![session_id],
                |row| {
                    let mode_s: String = row.get(3)?;
                    Ok(SessionSummary {
                        id: row.get(0)?,
                        reconcile_date: row.get(1)?,
                        store_name: row.get(2)?,
                        source_mode: source_mode_from_str(&mode_s),
                        source_workbook_path: row.get(4)?,
                        source_sheet_name: row.get(5)?,
                        output_excel_path: row.get(6)?,
                        total_items: row.get::<_, i64>(7)? as usize,
                        matched_count: row.get::<_, i64>(8)? as usize,
                        discrepancy_count: row.get::<_, i64>(9)? as usize,
                        prev_source_date: row.get(12)?,
                        overridden_count: row.get::<_, i64>(13)? as usize,
                        status: row.get(10)?,
                        created_at: row.get(11)?,
                    })
                },
            )
            .optional()?
            .ok_or_else(|| DbError::NotFound(format!("Phiên #{session_id}")))?;

        let latest_date: Option<String> = conn
            .query_row(
                "SELECT MAX(reconcile_date) FROM reconciliation_sessions WHERE status = 'FINALIZED'",
                [],
                |row| row.get(0),
            )
            .optional()?
            .flatten();
        let is_latest_finalized = latest_date.as_deref() == Some(summary.reconcile_date.as_str());

        let mut line_stmt = conn.prepare(
            "SELECT item_id, item_name, unit_id, product_group, excel_row_index,
                    prev_stock_raw, prev_stock_final, nhap_raw, nhap_final, ban_raw, ban_final,
                    xuat_huy_raw, xuat_huy_final, closing_raw, closing_final, diff,
                    has_zero_price_rows, sales_line_count, unit_price, alias_breakdown_json,
                    overridden_fields_json, override_reason,
                    xuat_huy_total, xuat_huy_kitchen, kitchen_loss_breakdown_json
             FROM reconciliation_lines WHERE session_id = ?1 ORDER BY sort_order ASC, id ASC",
        )?;
        let lines = line_stmt
            .query_map(params![session_id], |row| {
                let xuat_huy_raw: f64 = row.get(11)?;
                let alias_j: Option<String> = row.get(19)?;
                let ov_j: Option<String> = row.get(20)?;
                let mut xuat_huy_total_raw: f64 = row.get(22)?;
                let xuat_huy_kitchen_raw: f64 = row.get(23)?;
                let kitchen_j: Option<String> = row.get(24)?;
                if xuat_huy_total_raw.abs() < 1e-9 && xuat_huy_kitchen_raw.abs() < 1e-9 {
                    xuat_huy_total_raw = xuat_huy_raw;
                }
                let kitchen_loss_breakdown: Vec<KitchenLossContribution> = kitchen_j
                    .and_then(|s| serde_json::from_str(&s).ok())
                    .unwrap_or_default();
                Ok(ReconciliationRow {
                    item_id: row.get(0)?,
                    item_name: row.get(1)?,
                    unit_id: row.get(2)?,
                    product_group: row.get(3)?,
                    excel_row_index: row.get(4)?,
                    is_new_master_item: false,
                    prev_stock_raw: row.get(5)?,
                    prev_stock_final: row.get(6)?,
                    nhap_raw: row.get(7)?,
                    nhap_final: row.get(8)?,
                    ban_raw: row.get(9)?,
                    ban_final: row.get(10)?,
                    xuat_huy_raw,
                    xuat_huy_final: row.get(12)?,
                    xuat_huy_total_raw,
                    xuat_huy_kitchen_raw,
                    kitchen_loss_breakdown,
                    closing_raw: row.get(13)?,
                    closing_final: row.get(14)?,
                    diff: row.get(15)?,
                    has_zero_price_rows: row.get::<_, i64>(16)? != 0,
                    sales_line_count: row.get::<_, i64>(17)? as usize,
                    unit_price: row.get(18)?,
                    alias_breakdown: alias_j
                        .and_then(|s| serde_json::from_str(&s).ok())
                        .unwrap_or_default(),
                    overridden_fields: ov_j
                        .and_then(|s| serde_json::from_str(&s).ok())
                        .unwrap_or_default(),
                    override_reason: row.get(21)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut log_stmt = conn.prepare(
            "SELECT id, session_id, reconcile_date, item_id, item_name, diff_qty,
                    reason_type, paired_item_id, note, resolution_status, push_to_system_tasks, created_at
             FROM discrepancy_logs WHERE session_id = ?1 ORDER BY id ASC",
        )?;
        let discrepancy_logs = log_stmt
            .query_map(params![session_id], |row| {
                Ok(DiscrepancyLogRecord {
                    id: row.get(0)?,
                    session_id: row.get(1)?,
                    reconcile_date: row.get(2)?,
                    item_id: row.get(3)?,
                    item_name: row.get(4)?,
                    diff_qty: row.get(5)?,
                    reason_type: row.get(6)?,
                    paired_item_id: row.get(7)?,
                    note: row.get(8)?,
                    resolution_status: row.get(9)?,
                    push_to_system_tasks: row.get::<_, i64>(10)? != 0,
                    created_at: row.get(11)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(SessionDetail {
            summary,
            lines,
            discrepancy_logs,
            is_latest_finalized,
        })
    }

    pub fn reopen_finalized_as_draft(&self, reconcile_date: &str) -> Result<DraftPayload, DbError> {
        let finalized_id: i64 = {
            let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
            conn.query_row(
                "SELECT id FROM reconciliation_sessions WHERE reconcile_date = ?1 AND status = 'FINALIZED'",
                params![reconcile_date],
                |row| row.get(0),
            )
            .optional()?
            .ok_or_else(|| DbError::NotFound(format!("Phiên đã chốt ngày {reconcile_date}")))?
        };
        let detail = self.get_session_detail(finalized_id)?;

        let mut notes = std::collections::HashMap::new();
        for log in &detail.discrepancy_logs {
            notes.insert(
                log.item_id.clone(),
                DiscrepancyLogInput {
                    item_id: log.item_id.clone(),
                    item_name: log.item_name.clone(),
                    diff_qty: log.diff_qty,
                    reason_type: log.reason_type.clone(),
                    paired_item_id: log.paired_item_id.clone(),
                    note: log.note.clone(),
                    resolution_status: Some(log.resolution_status.clone()),
                    push_to_system_tasks: log.push_to_system_tasks,
                },
            );
        }

        let mut overrides = std::collections::HashMap::new();
        for line in &detail.lines {
            if !line.overridden_fields.is_empty() {
                overrides.insert(
                    line.item_id.clone(),
                    crate::models::OverrideInput {
                        prev_stock: line
                            .overridden_fields
                            .contains(&"prevStock".to_string())
                            .then_some(line.prev_stock_final),
                        nhap: line
                            .overridden_fields
                            .contains(&"nhap".to_string())
                            .then_some(line.nhap_final),
                        ban: line
                            .overridden_fields
                            .contains(&"ban".to_string())
                            .then_some(line.ban_final),
                        xuat_huy: line
                            .overridden_fields
                            .contains(&"xuatHuy".to_string())
                            .then_some(line.xuat_huy_final),
                        closing_stock: line
                            .overridden_fields
                            .contains(&"closingStock".to_string())
                            .then_some(line.closing_final),
                        reason: line.override_reason.clone(),
                    },
                );
            }
        }

        let result = crate::models::ReconciliationResult {
            reconcile_date: detail.summary.reconcile_date.clone(),
            source_mode: detail.summary.source_mode,
            summary: crate::models::ReconciliationSummary {
                total_items: detail.summary.total_items,
                matched_count: detail.summary.matched_count,
                discrepancy_count: detail.summary.discrepancy_count,
                missing_count: detail.lines.iter().filter(|l| l.diff > 1e-6).count(),
                surplus_count: detail.lines.iter().filter(|l| l.diff < -1e-6).count(),
                overridden_count: detail
                    .lines
                    .iter()
                    .filter(|l| !l.overridden_fields.is_empty())
                    .count(),
                warning_count: 0,
                excluded_count: 0,
                prev_source_date: detail.summary.prev_source_date.clone(),
                date_gap_warning: None,
            },
            rows: detail.lines,
            warnings: Vec::new(),
            pair_suggestions: Vec::new(),
            excluded_items: Vec::new(),
        };

        let draft = DraftPayload {
            reconcile_date: detail.summary.reconcile_date,
            store_name: detail.summary.store_name,
            source_mode: detail.summary.source_mode,
            master_workbook_path: detail.summary.source_workbook_path,
            master_sheet_name: detail.summary.source_sheet_name,
            prev_block_start_col: None,
            nhap_paths: Vec::new(),
            sales_path: None,
            sales_sheet_name: None,
            xuat_paths: Vec::new(),
            kitchen_loss_paths: Vec::new(),
            kiemke_path: None,
            overrides,
            discrepancy_notes: notes,
            added_master_items: Vec::new(),
            result: Some(result),
            updated_at: None,
        };
        self.save_draft_session(&draft)?;
        Ok(draft)
    }

    pub fn count_sessions_for_date(&self, reconcile_date: &str, status: &str) -> Result<i64, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let n: i64 = conn.query_row(
            "SELECT COUNT(*) FROM reconciliation_sessions WHERE reconcile_date = ?1 AND status = ?2",
            params![reconcile_date, status],
            |row| row.get(0),
        )?;
        Ok(n)
    }

    pub fn count_discrepancy_logs_for_date(&self, reconcile_date: &str) -> Result<i64, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let n: i64 = conn.query_row(
            "SELECT COUNT(*) FROM discrepancy_logs WHERE reconcile_date = ?1",
            params![reconcile_date],
            |row| row.get(0),
        )?;
        Ok(n)
    }

    pub fn list_system_task_exports_for_date(
        &self,
        reconcile_date: &str,
        note_sheet_name: &str,
    ) -> Result<Vec<SystemTaskEntry>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let mut stmt = conn.prepare(
            "SELECT sell_sku, sell_name, press_sku, press_name, qty
             FROM system_task_exports
             WHERE reconcile_date = ?1 AND note_sheet_name = ?2
             ORDER BY id ASC",
        )?;
        let rows = stmt.query_map(params![reconcile_date, note_sheet_name], |row| {
            Ok(SystemTaskEntry {
                sell_sku: row.get(0)?,
                sell_name: row.get(1)?,
                press_sku: row.get(2)?,
                press_name: row.get(3)?,
                qty: row.get(4)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub fn replace_system_task_exports_for_date(
        &self,
        reconcile_date: &str,
        note_sheet_name: &str,
        tasks: &[SystemTaskEntry],
    ) -> Result<(), DbError> {
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM system_task_exports WHERE reconcile_date = ?1 AND note_sheet_name = ?2",
            params![reconcile_date, note_sheet_name],
        )?;
        for t in tasks {
            tx.execute(
                "INSERT INTO system_task_exports
                   (reconcile_date, note_sheet_name, sell_sku, sell_name, press_sku, press_name, qty)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    reconcile_date,
                    note_sheet_name,
                    norm_code(&t.sell_sku),
                    t.sell_name.trim(),
                    norm_code(&t.press_sku),
                    t.press_name.trim(),
                    t.qty,
                ],
            )?;
        }
        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_row(code: &str, name: &str, diff: f64) -> ReconciliationRow {
        ReconciliationRow {
            item_id: code.to_string(),
            item_name: name.to_string(),
            unit_id: "CAI".to_string(),
            product_group: "BREAD".to_string(),
            excel_row_index: Some(5),
            is_new_master_item: false,
            prev_stock_raw: 1.0,
            prev_stock_final: 1.0,
            nhap_raw: 2.0,
            nhap_final: 2.0,
            ban_raw: 1.0,
            ban_final: 1.0,
            xuat_huy_raw: 0.0,
            xuat_huy_final: 0.0,
            xuat_huy_total_raw: 0.0,
            xuat_huy_kitchen_raw: 0.0,
            kitchen_loss_breakdown: Vec::new(),
            closing_raw: 2.0 - diff,
            closing_final: 2.0 - diff,
            diff,
            has_zero_price_rows: false,
            sales_line_count: 1,
            unit_price: Some(35000.0),
            alias_breakdown: Vec::new(),
            overridden_fields: Vec::new(),
            override_reason: None,
        }
    }

    #[test]
    fn test_schema_seeds_default_alias_and_exclusions() {
        let db = Database::open_in_memory().unwrap();
        let aliases = db.list_sku_aliases().unwrap();
        assert!(aliases
            .iter()
            .any(|a| a.source_code == "VN102159" && a.target_item_id == "VN201074"));
        assert!(aliases
            .iter()
            .any(|a| a.source_code == "VN102160" && a.target_item_id == "VN201075"));

        let rules = db.list_exclusion_rules(true).unwrap();
        let has_rule = |t: ExclusionRuleType, pat: &str| {
            rules
                .iter()
                .any(|r| r.rule_type == t && r.pattern.eq_ignore_ascii_case(pat))
        };
        assert!(has_rule(ExclusionRuleType::NameContains, "(CK)"));
        assert!(has_rule(ExclusionRuleType::NameContains, "(B2B)"));
        for prefix in ["MY5", "VN200", "VN6", "VN7", "VN8", "VN9", "P0", "ST"] {
            assert!(
                has_rule(ExclusionRuleType::CodePrefix, prefix),
                "missing CODE_PREFIX {prefix}"
            );
        }
    }

    #[test]
    fn test_legacy_db_migration_and_kitchen_loss_persistence() {
        let conn = Connection::open_in_memory().unwrap();
        // Simulate pre-feature schema lacking xuat_huy_total / xuat_huy_kitchen / kitchen_loss_breakdown_json
        conn.execute_batch(
            "CREATE TABLE reconciliation_sessions (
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
            CREATE TABLE reconciliation_lines (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id INTEGER NOT NULL,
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
            );",
        )
        .unwrap();

        let db = Database {
            conn: Mutex::new(conn),
            db_path: None,
        };
        db.init_schema().unwrap();

        let mut row = sample_row("VN100026", "CHOUX CREAM BREAD", 0.0);
        row.xuat_huy_total_raw = 3.0;
        row.xuat_huy_kitchen_raw = 1.0;
        row.xuat_huy_raw = 2.0;
        row.xuat_huy_final = 2.0;
        row.kitchen_loss_breakdown = vec![KitchenLossContribution {
            voucher_code: "XH00010287".to_string(),
            reason: "Loss Kitchen".to_string(),
            quantity: 1.0,
        }];

        let sid = db
            .finalize_session_atomic(
                "2026-12-23",
                "fstore",
                SourceMode::Excel,
                None,
                None,
                None,
                None,
                &[row],
                &[],
                false,
            )
            .unwrap();
        let detail = db.get_session_detail(sid).unwrap();
        assert_eq!(detail.lines.len(), 1);
        let l = &detail.lines[0];
        assert_eq!(l.xuat_huy_total_raw, 3.0);
        assert_eq!(l.xuat_huy_kitchen_raw, 1.0);
        assert_eq!(l.xuat_huy_raw, 2.0);
        assert_eq!(l.kitchen_loss_breakdown.len(), 1);
        assert_eq!(l.kitchen_loss_breakdown[0].voucher_code, "XH00010287");
    }

    #[test]
    fn test_partial_unique_index_allows_finalized_and_draft_same_date() {
        let db = Database::open_in_memory().unwrap();
        let lines = vec![sample_row("VN101346", "FRESH CREAM CASTELLA CAKE", 1.0)];
        let logs = vec![DiscrepancyLogInput {
            item_id: "VN101346".to_string(),
            item_name: "FRESH CREAM CASTELLA CAKE".to_string(),
            diff_qty: 1.0,
            reason_type: "Hủy sót".to_string(),
            paired_item_id: None,
            note: "Kiểm tra lại".to_string(),
            resolution_status: Some("chưa xử lý".to_string()),
            push_to_system_tasks: true,
        }];

        db.finalize_session_atomic(
            "2026-12-28",
            "fstore",
            SourceMode::Excel,
            Some("test.xlsx"),
            Some("THÁNG 12"),
            Some("2026-12-27"),
            Some("out.xlsx"),
            &lines,
            &logs,
            true,
        )
        .unwrap();

        // Reopening must succeed concurrently with FINALIZED on the same date
        let draft = db.reopen_finalized_as_draft("2026-12-28").unwrap();
        assert_eq!(draft.reconcile_date, "2026-12-28");
        assert_eq!(db.count_sessions_for_date("2026-12-28", "FINALIZED").unwrap(), 1);
        assert_eq!(db.count_sessions_for_date("2026-12-28", "DRAFT").unwrap(), 1);

        // Atomic re-finalize replaces both old FINALIZED & DRAFT without duplicating logs
        db.finalize_session_atomic(
            "2026-12-28",
            "fstore",
            SourceMode::Excel,
            Some("test.xlsx"),
            Some("THÁNG 12"),
            Some("2026-12-27"),
            Some("out2.xlsx"),
            &lines,
            &logs,
            true,
        )
        .unwrap();
        assert_eq!(db.count_sessions_for_date("2026-12-28", "FINALIZED").unwrap(), 1);
        assert_eq!(db.count_sessions_for_date("2026-12-28", "DRAFT").unwrap(), 0);
        assert_eq!(db.count_discrepancy_logs_for_date("2026-12-28").unwrap(), 1);
    }

    #[test]
    fn test_get_latest_finalized_before_handles_date_gap() {
        let db = Database::open_in_memory().unwrap();
        let lines = vec![sample_row("VN101694", "BRIOCHE BREAD", 0.0)];
        db.finalize_session_atomic(
            "2026-12-26",
            "fstore",
            SourceMode::Sqlite,
            None,
            None,
            None,
            None,
            &lines,
            &[],
            true,
        )
        .unwrap();

        let prev = db.get_latest_finalized_before("2026-12-28").unwrap();
        assert!(prev.is_some());
        assert_eq!(prev.unwrap().summary.reconcile_date, "2026-12-26");
    }

    #[test]
    fn test_upsert_master_normalizes_item_id_upper_trim() {
        let db = Database::open_in_memory().unwrap();
        let item = MasterItem {
            id: None,
            item_id: " vn102378 ".to_string(),
            item_name: "HONEY GRILL CHICKEN MACARONI".to_string(),
            unit_id: "phan".to_string(),
            product_group: "BRUNCH".to_string(),
            sort_order: 1,
            is_active: true,
            updated_at: None,
        };
        let saved = db.upsert_master_item(&item).unwrap();
        assert_eq!(saved.item_id, "VN102378");
        assert_eq!(saved.unit_id, "PHAN");
        let list = db.list_master_items(true).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].item_id, "VN102378");
    }

    #[test]
    fn test_bulk_upsert_preserves_deactivated_master_item() {
        let db = Database::open_in_memory().unwrap();
        let item = MasterItem {
            id: None,
            item_id: "VN100999".to_string(),
            item_name: "OLD SEASONAL BREAD".to_string(),
            unit_id: "CAI".to_string(),
            product_group: "BREAD".to_string(),
            sort_order: 1,
            is_active: false,
            updated_at: None,
        };
        db.upsert_master_item(&item).unwrap();

        let from_excel = MasterItem {
            is_active: true,
            ..item.clone()
        };
        db.bulk_upsert_master_items(&[from_excel]).unwrap();

        let all = db.list_master_items(false).unwrap();
        let found = all.iter().find(|m| m.item_id == "VN100999").unwrap();
        assert!(
            !found.is_active,
            "Excel sync must not reactivate a deactivated Master item"
        );
    }

    #[test]
    fn test_upsert_sku_alias_rejects_empty_and_self_alias() {
        let db = Database::open_in_memory().unwrap();
        let empty = SkuAlias {
            id: None,
            source_code: "  ".to_string(),
            target_item_id: "VN201074".to_string(),
            source_name_hint: None,
            applies_to: "ALL".to_string(),
            note: None,
            created_at: None,
        };
        assert!(db.upsert_sku_alias(&empty).is_err());

        let self_alias = SkuAlias {
            source_code: " vn100036 ".to_string(),
            target_item_id: "VN100036".to_string(),
            ..empty
        };
        assert!(db.upsert_sku_alias(&self_alias).is_err());
    }

    #[test]
    fn test_upsert_exclusion_rule_case_insensitive_dedupe() {
        let db = Database::open_in_memory().unwrap();
        let before = db.list_exclusion_rules(false).unwrap().len();
        db.upsert_exclusion_rule(&ExclusionRule {
            id: None,
            rule_type: ExclusionRuleType::Category,
            pattern: "drinks".to_string(),
            is_active: false,
        })
        .unwrap();
        let after = db.list_exclusion_rules(false).unwrap();
        assert_eq!(after.len(), before);
        let drinks = after
            .iter()
            .find(|r| r.rule_type == ExclusionRuleType::Category && r.pattern.eq_ignore_ascii_case("Drinks"))
            .unwrap();
        assert!(!drinks.is_active);
    }

    #[test]
    fn test_delete_master_item_cleans_orphan_aliases() {
        let db = Database::open_in_memory().unwrap();
        db.upsert_master_item(&MasterItem {
            id: None,
            item_id: "VN201074".to_string(),
            item_name: "POUND CAKE".to_string(),
            unit_id: "CAI".to_string(),
            product_group: "POUND CAKE".to_string(),
            sort_order: 1,
            is_active: true,
            updated_at: None,
        })
        .unwrap();
        db.delete_master_item("vn201074").unwrap();
        let aliases = db.list_sku_aliases().unwrap();
        assert!(!aliases.iter().any(|a| a.target_item_id == "VN201074"));
    }

    #[test]
    fn test_app_meta_monotonically_tracks_min_compatible_version() {
        let db = Database::open_in_memory().unwrap();
        assert_eq!(db.get_min_compatible_version().unwrap(), APP_MIN_ROLLBACK_VERSION);

        // Simulate a future major migration bumping min_compatible_version to 2.0.0
        db.set_app_meta("min_compatible_version", "2.0.0").unwrap();
        assert_eq!(db.get_min_compatible_version().unwrap(), "2.0.0");

        // Re-running init_schema must never lower the compatibility floor
        db.init_schema().unwrap();
        assert_eq!(db.get_min_compatible_version().unwrap(), "2.0.0");

        // Setting a lower version string still respects APP_MIN_ROLLBACK_VERSION
        db.set_app_meta("min_compatible_version", "0.5.0").unwrap();
        assert_eq!(db.get_min_compatible_version().unwrap(), APP_MIN_ROLLBACK_VERSION);

        // Helper handles 'v' prefix and ordering
        assert_eq!(max_semver_str("v1.0.2", "1.0.10"), "1.0.10");
        assert_eq!(max_semver_str("2.0.0", "v1.9.9"), "2.0.0");
    }

    #[test]
    fn test_database_create_backup_and_prune_keeps_5() {
        let unique = format!(
            "fstore_backup_test_{}_{}",
            std::process::id(),
            chrono::Local::now().timestamp_nanos_opt().unwrap_or(0)
        );
        let temp_dir = std::env::temp_dir().join(unique);
        let db_path = temp_dir.join("fstore.db");
        let db = Database::open(&db_path).unwrap();

        let mut last_backup = None;
        for i in 1..=7 {
            let path = db
                .create_backup(&format!("before_v1.0.{}", i))
                .unwrap()
                .expect("file-backed db should produce backup");
            assert!(path.exists());
            last_backup = Some(path);
            std::thread::sleep(std::time::Duration::from_millis(5));
        }

        // Verify the newest backup opens cleanly as a valid SQLite DB
        let newest = last_backup.unwrap();
        let backup_conn = Connection::open(&newest).unwrap();
        let min_ver: String = backup_conn
            .query_row(
                "SELECT value FROM app_meta WHERE key = 'min_compatible_version'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(min_ver, APP_MIN_ROLLBACK_VERSION);
        drop(backup_conn);

        // Verify pruning retained exactly 5 backup files
        let backups_dir = temp_dir.join("backups");
        let count = std::fs::read_dir(&backups_dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| {
                let name = e.file_name().to_string_lossy().to_string();
                name.starts_with("fstore_") && name.ends_with(".db")
            })
            .count();
        assert_eq!(count, 5);

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_clean_machine_day0_init_migrations_and_user_dir_only() {
        let unique = format!(
            "fstore_day0_test_{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        );
        let temp_dir = std::env::temp_dir().join(unique);
        let nested_dir = temp_dir.join("nested_appdata");
        let db_path = nested_dir.join("fstore.db");
        assert!(!nested_dir.exists());

        let db = Database::open(&db_path).unwrap();
        assert!(db_path.exists());
        assert!(db.list_master_items(false).unwrap().is_empty());
        assert!(db.list_finalized_sessions().unwrap().is_empty());
        assert!(db.load_latest_draft().unwrap().is_none());
        assert!(db.list_sku_aliases().unwrap().len() >= 2);
        assert!(db.list_exclusion_rules(false).unwrap().len() >= 25);
        assert_eq!(db.get_min_compatible_version().unwrap(), "1.0.0");
        assert!(db
            .list_system_task_exports_for_date("2026-12-31", "NOTE LỆCH THÁNG 12")
            .unwrap()
            .is_empty());

        let backup = db
            .create_backup("before_v1.1.0")
            .unwrap()
            .expect("backup created on fresh Day 0 db");
        assert!(backup.starts_with(nested_dir.join("backups")));
        assert!(backup.exists());

        drop(db);
        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_exclusion_rules_seed_v2_runs_once_and_respects_user_deletion() {
        let unique = format!(
            "fstore_seed_v2_test_{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        );
        let temp_dir = std::env::temp_dir().join(unique);
        let db_path = temp_dir.join("fstore.db");

        {
            let db = Database::open(&db_path).unwrap();
            let rules = db.list_exclusion_rules(true).unwrap();
            for pat in ["MY6", "MY7", "MY9", "KR6", "VN3", "CANDLE", "PAPER CUP"] {
                assert!(
                    rules.iter().any(|r| r.pattern.eq_ignore_ascii_case(pat)),
                    "missing seed v2 rule {pat}"
                );
            }
            let vn3_id = rules
                .iter()
                .find(|r| r.rule_type == ExclusionRuleType::CodePrefix && r.pattern == "VN3")
                .and_then(|r| r.id)
                .unwrap();
            db.delete_exclusion_rule(vn3_id).unwrap();
        }

        // Re-opening must NOT re-insert the user-deleted VN3 rule
        {
            let db = Database::open(&db_path).unwrap();
            let rules = db.list_exclusion_rules(false).unwrap();
            assert!(
                !rules
                    .iter()
                    .any(|r| r.rule_type == ExclusionRuleType::CodePrefix && r.pattern == "VN3"),
                "VN3 rule should stay deleted after reopen"
            );
        }

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_bulk_upsert_exclusion_rules_atomic_and_dedup() {
        let db = Database::open_in_memory().unwrap();
        let before = db.list_exclusion_rules(false).unwrap().len();
        let saved = db
            .bulk_upsert_exclusion_rules(&[
                ExclusionRule {
                    id: None,
                    rule_type: ExclusionRuleType::CodeExact,
                    pattern: "TEST_SKU_1".to_string(),
                    is_active: true,
                },
                ExclusionRule {
                    id: None,
                    rule_type: ExclusionRuleType::CodeExact,
                    pattern: " test_sku_1 ".to_string(),
                    is_active: true,
                },
                ExclusionRule {
                    id: None,
                    rule_type: ExclusionRuleType::CodeExact,
                    pattern: "   ".to_string(),
                    is_active: true,
                },
                ExclusionRule {
                    id: None,
                    rule_type: ExclusionRuleType::CodeExact,
                    pattern: "TEST_SKU_2".to_string(),
                    is_active: true,
                },
            ])
            .unwrap();
        assert_eq!(saved, 3);
        let after = db.list_exclusion_rules(false).unwrap().len();
        assert_eq!(after, before + 2);
    }
}
