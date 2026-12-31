use std::collections::HashMap;
use std::path::Path;

use calamine::{open_workbook, Data, Range, Reader, Xlsx};
use chrono::{Duration, NaiveDate};
use thiserror::Error;

use crate::engine::normalize::normalize_code;
use crate::models::{DayBlockInfo, FileInspectResult, InputFileType, MasterWorkbookPreview};

#[derive(Debug, Error)]
pub enum ExcelReadError {
    #[error("File '{file_name}' đang được mở bởi Excel hoặc ứng dụng khác. Vui lòng đóng file và thử lại.")]
    FileLocked { file_name: String },
    #[error("Không tìm thấy file '{0}'.")]
    NotFound(String),
    #[error("Không tìm thấy sheet '{sheet}' trong file '{file_name}'.")]
    SheetNotFound { file_name: String, sheet: String },
    #[error("Không thể đọc file Excel '{file_name}': {detail}")]
    ParseError { file_name: String, detail: String },
}

pub fn map_io_error(path: &Path, err: &std::io::Error) -> ExcelReadError {
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file.xlsx")
        .to_string();
    if err.kind() == std::io::ErrorKind::NotFound {
        return ExcelReadError::NotFound(file_name);
    }
    if err.kind() == std::io::ErrorKind::PermissionDenied || err.raw_os_error() == Some(32) {
        return ExcelReadError::FileLocked { file_name };
    }
    ExcelReadError::ParseError {
        file_name,
        detail: err.to_string(),
    }
}

fn open_xlsx_friendly(path: &Path) -> Result<Xlsx<std::io::BufReader<std::fs::File>>, ExcelReadError> {
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file.xlsx")
        .to_string();
    // Pre-open via std::fs::File so we can detect Windows sharing violations (OS error 32) cleanly.
    if let Err(err) = std::fs::File::open(path) {
        return Err(map_io_error(path, &err));
    }
    open_workbook(path).map_err(|e: calamine::XlsxError| {
        let msg = e.to_string();
        if msg.contains("os error 32") || msg.to_lowercase().contains("permission denied") {
            ExcelReadError::FileLocked { file_name }
        } else {
            ExcelReadError::ParseError {
                file_name,
                detail: msg,
            }
        }
    })
}

pub fn col_idx_to_letter(mut col_1based: u32) -> String {
    let mut s = String::new();
    while col_1based > 0 {
        let rem = ((col_1based - 1) % 26) as u8;
        s.insert(0, (b'A' + rem) as char);
        col_1based = (col_1based - 1) / 26;
    }
    s
}

#[derive(Debug, Clone)]
pub struct MasterSheetRow {
    pub excel_row_index: u32, // 1-indexed
    pub item_id: String,      // TRIM + UPPER
    pub item_name: String,
    pub unit_id: String,
    pub prev_stock: f64,
}

#[derive(Debug, Clone)]
pub struct RawMovementRow {
    pub item_id: String, // TRIM + UPPER
    pub item_name: String,
    pub group_code: Option<String>,
    pub group_name: Option<String>,
    pub unit_id: Option<String>,
    pub quantity: f64,
}

#[derive(Debug, Clone)]
pub struct RawSalesRow {
    pub item_id: String, // TRIM + UPPER
    pub item_name: String,
    pub group_name: Option<String>,
    pub category_name: Option<String>,
    pub unit_id: Option<String>,
    pub quantity: f64,
    pub unit_price: f64,
}

#[derive(Debug, Clone)]
pub struct BomProductRow {
    pub product_code: String, // TRIM + UPPER (col B)
    pub product_name: String, // col C
    pub product_qty: f64,     // col F
}

#[derive(Debug, Clone, Default)]
pub struct XuatFileData {
    pub goods_rows: Vec<RawMovementRow>,
    pub bom_product_rows: Vec<BomProductRow>,
}

#[derive(Debug, Clone)]
pub struct RawInventoryRow {
    pub item_id: String, // TRIM + UPPER
    pub item_name: String,
    pub unit_id: Option<String>,
    pub quantity: f64,
}

#[derive(Debug, Clone, Default)]
pub struct KitchenLossVoucherData {
    pub file_name: String,
    pub voucher_code: String,
    pub voucher_date: Option<String>, // YYYY-MM-DD
    pub reason: String,
    pub status: Option<String>,
    pub is_kitchen_loss_reason: bool,
    pub rows: Vec<RawMovementRow>,
}

/// Fold Vietnamese accented vowels and đ/Đ into ASCII lowercase so tone-placement
/// variants like "huỷ" and "hủy" normalize identically.
pub fn strip_vi_diacritics(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        let mapped = match ch {
            'à' | 'á' | 'ả' | 'ã' | 'ạ' | 'ă' | 'ằ' | 'ắ' | 'ẳ' | 'ẵ' | 'ặ' | 'â' | 'ầ'
            | 'ấ' | 'ẩ' | 'ẫ' | 'ậ' | 'À' | 'Á' | 'Ả' | 'Ã' | 'Ạ' | 'Ă' | 'Ằ' | 'Ắ' | 'Ẳ'
            | 'Ẵ' | 'Ặ' | 'Â' | 'Ầ' | 'Ấ' | 'Ẩ' | 'Ẫ' | 'Ậ' => 'a',
            'è' | 'é' | 'ẻ' | 'ẽ' | 'ẹ' | 'ê' | 'ề' | 'ế' | 'ể' | 'ễ' | 'ệ' | 'È' | 'É'
            | 'Ẻ' | 'Ẽ' | 'Ẹ' | 'Ê' | 'Ề' | 'Ế' | 'Ể' | 'Ễ' | 'Ệ' => 'e',
            'ì' | 'í' | 'ỉ' | 'ĩ' | 'ị' | 'Ì' | 'Í' | 'Ỉ' | 'Ĩ' | 'Ị' => 'i',
            'ò' | 'ó' | 'ỏ' | 'õ' | 'ọ' | 'ô' | 'ồ' | 'ố' | 'ổ' | 'ỗ' | 'ộ' | 'ơ' | 'ờ'
            | 'ớ' | 'ở' | 'ỡ' | 'ợ' | 'Ò' | 'Ó' | 'Ỏ' | 'Õ' | 'Ọ' | 'Ô' | 'Ồ' | 'Ố' | 'Ổ'
            | 'Ỗ' | 'Ộ' | 'Ơ' | 'Ờ' | 'Ớ' | 'Ở' | 'Ỡ' | 'Ợ' => 'o',
            'ù' | 'ú' | 'ủ' | 'ũ' | 'ụ' | 'ư' | 'ừ' | 'ứ' | 'ử' | 'ữ' | 'ự' | 'Ù' | 'Ú'
            | 'Ủ' | 'Ũ' | 'Ụ' | 'Ư' | 'Ừ' | 'Ứ' | 'Ử' | 'Ữ' | 'Ự' => 'u',
            'ỳ' | 'ý' | 'ỷ' | 'ỹ' | 'ỵ' | 'Ỳ' | 'Ý' | 'Ỷ' | 'Ỹ' | 'Ỵ' => 'y',
            'đ' | 'Đ' => 'd',
            c => c.to_ascii_lowercase(),
        };
        out.push(mapped);
    }
    out
}

fn norm_ascii_header(s: &str) -> String {
    strip_vi_diacritics(&norm_header(s))
}

/// Returns true only when the voucher's `Lý do hủy` indicates Kitchen Loss / hủy bếp.
pub fn is_kitchen_loss_reason(reason: &str) -> bool {
    let folded = norm_ascii_header(reason);
    if folded.is_empty() {
        return false;
    }
    folded.contains("loss kitchen")
        || folded.contains("kitchen")
        || folded
            .split(|c: char| !c.is_alphanumeric())
            .any(|w| w == "bep")
}

fn is_total_footer_label(s: &str) -> bool {
    let folded = norm_ascii_header(s);
    folded == "tong" || folded == "tong cong" || folded.starts_with("tong ") || folded == "total"
}

fn extract_meta_value(range: &Range<Data>, row: usize, label_col: usize) -> Option<String> {
    let raw = cell_to_string(range.get((row, label_col)));
    if let Some((_, rhs)) = raw.split_once(':') {
        let v = rhs.trim();
        if !v.is_empty() {
            return Some(v.to_string());
        }
    }
    for next_c in (label_col + 1)..range.width().min(label_col + 4) {
        let v = cell_to_string(range.get((row, next_c)));
        if !v.is_empty() {
            return Some(v);
        }
    }
    None
}

struct VoucherMeta {
    voucher_code: Option<String>,
    primary_date: Option<String>,
    fallback_date: Option<String>,
    reason: Option<String>,
    status: Option<String>,
}

fn scan_voucher_metadata(range: &Range<Data>) -> VoucherMeta {
    let mut meta = VoucherMeta {
        voucher_code: None,
        primary_date: None,
        fallback_date: None,
        reason: None,
        status: None,
    };
    for r in 0..range.height().min(15) {
        for c in 0..range.width().min(4) {
            let cell = cell_to_string(range.get((r, c)));
            if cell.is_empty() {
                continue;
            }
            let folded = norm_ascii_header(&cell);
            if meta.voucher_code.is_none() && folded.starts_with("so don") {
                meta.voucher_code = extract_meta_value(range, r, c);
            } else if meta.status.is_none() && folded.starts_with("trang thai") {
                meta.status = extract_meta_value(range, r, c);
            } else if meta.reason.is_none() && folded.starts_with("ly do") {
                meta.reason = extract_meta_value(range, r, c);
            } else if meta.primary_date.is_none()
                && (folded.starts_with("thoi gian xuat") || folded.starts_with("thoi gian kiem ke"))
            {
                if let Some(val) = extract_meta_value(range, r, c) {
                    meta.primary_date =
                        parse_date_str(&val, None).map(|d| d.format("%Y-%m-%d").to_string());
                } else if c + 1 < range.width() {
                    meta.primary_date = parse_date_cell(range.get((r, c + 1)), None)
                        .map(|d| d.format("%Y-%m-%d").to_string());
                }
            } else if meta.fallback_date.is_none() && folded.starts_with("ngay tao") {
                if let Some(val) = extract_meta_value(range, r, c) {
                    meta.fallback_date =
                        parse_date_str(&val, None).map(|d| d.format("%Y-%m-%d").to_string());
                }
            }
        }
    }
    meta
}

fn find_header_col_ascii(
    range: &Range<Data>,
    header_row: usize,
    needles: &[&str],
) -> Option<usize> {
    let width = range.width();
    for c in 0..width {
        let h = norm_ascii_header(&cell_to_string(range.get((header_row, c))));
        if !h.is_empty() && needles.iter().any(|n| h == *n) {
            return Some(c);
        }
    }
    for c in 0..width {
        let h = norm_ascii_header(&cell_to_string(range.get((header_row, c))));
        if !h.is_empty() && needles.iter().any(|n| h.contains(n)) {
            return Some(c);
        }
    }
    None
}

fn find_kitchen_loss_header_row(range: &Range<Data>) -> Option<usize> {
    let start = 4usize.min(range.height());
    let end = 20usize.min(range.height().saturating_sub(1));
    if start > end {
        return None;
    }
    for r in start..=end {
        let has_code = find_header_col_ascii(range, r, &["ma hang"]).is_some();
        let has_qty = find_header_col_ascii(range, r, &["so luong"]).is_some();
        if has_code && has_qty {
            return Some(r);
        }
    }
    None
}

fn find_kk_header_row(range: &Range<Data>) -> Option<usize> {
    let start = 4usize.min(range.height());
    let end = 15usize.min(range.height().saturating_sub(1));
    if start > end {
        return None;
    }
    for r in start..=end {
        if find_header_col_ascii(range, r, &["thuc te"]).is_some() {
            return Some(r);
        }
    }
    None
}

fn cell_to_string(cell: Option<&Data>) -> String {
    match cell {
        Some(Data::String(s)) => s.trim().to_string(),
        Some(Data::Float(f)) => {
            if (*f - f.round()).abs() < 1e-9 {
                format!("{}", *f as i64)
            } else {
                f.to_string()
            }
        }
        Some(Data::Int(i)) => i.to_string(),
        Some(Data::Bool(b)) => b.to_string(),
        Some(Data::DateTime(dt)) => {
            if let Some(d) = parse_excel_serial(dt.as_f64()) {
                d.format("%Y-%m-%d").to_string()
            } else {
                format!("{}", dt.as_f64())
            }
        }
        Some(Data::DateTimeIso(s)) => s.trim().to_string(),
        Some(Data::DurationIso(s)) => s.trim().to_string(),
        Some(Data::Error(e)) => format!("#{e:?}"),
        Some(Data::Empty) | None => String::new(),
    }
}

fn is_ignored_item_code(code: &str) -> bool {
    let up = code.trim().to_uppercase();
    matches!(
        up.as_str(),
        "" | "-"
            | "TỔNG"
            | "TONG"
            | "TỔNG CỘNG"
            | "TONG CONG"
            | "TOTAL"
            | "SUBTOTAL"
            | "CỘNG"
            | "CONG"
    )
}

fn cell_to_f64(cell: Option<&Data>) -> f64 {
    match cell {
        Some(Data::Float(f)) => *f,
        Some(Data::Int(i)) => *i as f64,
        Some(Data::String(s)) => {
            let clean: String = s
                .trim()
                .replace('₫', "")
                .chars()
                .filter(|c| !c.is_whitespace())
                .collect();
            if clean.is_empty() {
                return 0.0;
            }
            let has_comma = clean.contains(',');
            let has_dot = clean.contains('.');
            let normalized = if has_comma && has_dot {
                let last_comma = clean.rfind(',').unwrap();
                let last_dot = clean.rfind('.').unwrap();
                if last_comma > last_dot {
                    // European/VN style: 1.250,5 -> 1250.5
                    clean.replace('.', "").replace(',', ".")
                } else {
                    // US style: 1,250.5 -> 1250.5
                    clean.replace(',', "")
                }
            } else if has_comma {
                let parts: Vec<&str> = clean.split(',').collect();
                let first_digits = parts[0].trim_start_matches('-').trim_start_matches('+');
                let is_thousands = parts.len() >= 2
                    && (1..=3).contains(&first_digits.len())
                    && first_digits.chars().all(|c| c.is_ascii_digit())
                    && parts[1..]
                        .iter()
                        .all(|p| p.len() == 3 && p.chars().all(|c| c.is_ascii_digit()));
                if is_thousands {
                    clean.replace(',', "")
                } else {
                    // Vietnamese decimal comma: "0,5" -> "0.5", "1,5" -> "1.5"
                    clean.replace(',', ".")
                }
            } else {
                clean
            };
            normalized.parse::<f64>().unwrap_or(0.0)
        }
        _ => 0.0,
    }
}

fn norm_header(s: &str) -> String {
    s.trim()
        .to_lowercase()
        .replace('\n', " ")
        .replace("(*)", "")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn parse_excel_serial(serial: f64) -> Option<NaiveDate> {
    if !(30000.0..=80000.0).contains(&serial) {
        return None;
    }
    let base = NaiveDate::from_ymd_opt(1899, 12, 30)?;
    base.checked_add_signed(Duration::days((serial + 1e-6).floor() as i64))
}

/// Parse dates like DD/MM/YYYY, YYYY-MM-DD, D-MMM, or Excel serial numbers.
/// Returns None for invalid dates like "14/13/2026".
pub fn parse_date_cell(cell: Option<&Data>, fallback_year: Option<i32>) -> Option<NaiveDate> {
    match cell? {
        Data::DateTime(dt) => parse_excel_serial(dt.as_f64()),
        Data::Float(f) => parse_excel_serial(*f),
        Data::Int(i) => parse_excel_serial(*i as f64),
        Data::DateTimeIso(s) => NaiveDate::parse_from_str(s.trim().get(0..10)?, "%Y-%m-%d").ok(),
        Data::String(raw) => parse_date_str(raw, fallback_year),
        _ => None,
    }
}

pub fn parse_date_str(raw: &str, fallback_year: Option<i32>) -> Option<NaiveDate> {
    let s = raw.trim();
    if s.is_empty() {
        return None;
    }
    // Check ISO YYYY-MM-DD safely on UTF-8 char boundaries
    if let Some(prefix) = s.get(0..10) {
        if let Ok(d) = NaiveDate::parse_from_str(prefix, "%Y-%m-%d") {
            return Some(d);
        }
    }
    // Extract DD/MM/YYYY or D/M/YY anywhere in a string (e.g. "Từ ngày: 28/12/2026 00:00")
    let tokens: Vec<&str> = s
        .split(|c: char| !c.is_ascii_digit() && c != '/' && c != '-' && c != '.')
        .filter(|t| !t.is_empty())
        .collect();
    for tok in tokens {
        let parts: Vec<&str> = tok
            .split(|c| c == '/' || c == '-' || c == '.')
            .filter(|p| !p.is_empty())
            .collect();
        if parts.len() == 3 {
            if let (Ok(a), Ok(b), Ok(c)) = (
                parts[0].parse::<u32>(),
                parts[1].parse::<u32>(),
                parts[2].parse::<i32>(),
            ) {
                let year = if c < 100 { 2000 + c } else { c };
                if (2000..=2100).contains(&year) {
                    if let Some(d) = NaiveDate::from_ymd_opt(year, b, a) {
                        return Some(d);
                    }
                }
            }
        } else if parts.len() == 2 {
            if let (Ok(day), Ok(month), Some(year)) = (
                parts[0].parse::<u32>(),
                parts[1].parse::<u32>(),
                fallback_year,
            ) {
                if let Some(d) = NaiveDate::from_ymd_opt(year, month, day) {
                    return Some(d);
                }
            }
        }
    }
    // Handle "27-Dec" style
    if let Some(year) = fallback_year {
        let with_year = format!("{s}-{year}");
        if let Ok(d) = NaiveDate::parse_from_str(&with_year, "%d-%b-%Y") {
            return Some(d);
        }
    }
    None
}

fn find_header_col(range: &Range<Data>, header_row: usize, needles: &[&str]) -> Option<usize> {
    let width = range.width();
    // Pass 1: exact normalized header match (prevents "Số lượng" colliding with "Số lượng sản phẩm")
    for c in 0..width {
        let h = norm_header(&cell_to_string(range.get((header_row, c))));
        if !h.is_empty() && needles.iter().any(|n| h == *n) {
            return Some(c);
        }
    }
    // Pass 2: substring fallback
    for c in 0..width {
        let h = norm_header(&cell_to_string(range.get((header_row, c))));
        if !h.is_empty() && needles.iter().any(|n| h.contains(n)) {
            return Some(c);
        }
    }
    None
}

/// Resolve a 2-tier header column (e.g. row 2 group header with merged left cell + row 3 sub-header).
fn find_two_tier_col(
    range: &Range<Data>,
    top_row: usize,
    sub_row: usize,
    top_needles: &[&str],
    sub_needles: &[&str],
) -> Option<usize> {
    let width = range.width();
    let mut last_top = String::new();
    for c in 0..width {
        let top_val = norm_header(&cell_to_string(range.get((top_row, c))));
        if !top_val.is_empty() {
            last_top = top_val;
        }
        let sub_val = norm_header(&cell_to_string(range.get((sub_row, c))));
        let top_match = top_needles.iter().any(|n| last_top.contains(n));
        let sub_match = sub_needles.iter().any(|n| sub_val == *n || sub_val.contains(n));
        if top_match && sub_match {
            return Some(c);
        }
    }
    None
}

pub fn pick_month_number(sheet_name: &str) -> Option<u32> {
    let up = sheet_name.trim().to_uppercase();
    if up.starts_with("THÁNG") || up.starts_with("THANG") {
        let digits: String = up.chars().filter(|c| c.is_ascii_digit()).collect();
        return digits.parse::<u32>().ok().filter(|m| (1..=12).contains(m));
    }
    None
}

struct DetectedFileMeta {
    file_type: InputFileType,
    selected_sheet: Option<String>,
    detected_date: Option<String>,
    row_count: usize,
    voucher_code: Option<String>,
    voucher_reason: Option<String>,
    voucher_status: Option<String>,
    extra_warning: Option<String>,
}

fn detect_file_type_from_wb(
    wb: &mut Xlsx<std::io::BufReader<std::fs::File>>,
) -> DetectedFileMeta {
    let sheets = wb.sheet_names().to_vec();
    let empty = |file_type, selected_sheet| DetectedFileMeta {
        file_type,
        selected_sheet,
        detected_date: None,
        row_count: 0,
        voucher_code: None,
        voucher_reason: None,
        voucher_status: None,
        extra_warning: None,
    };

    // 1. Master workbook: contains "THÁNG <MM>" sheets
    let mut month_sheets: Vec<(u32, String)> = sheets
        .iter()
        .filter_map(|s| pick_month_number(s).map(|m| (m, s.clone())))
        .collect();
    if !month_sheets.is_empty() {
        month_sheets.sort_by_key(|(m, _)| *m);
        let selected = month_sheets.last().unwrap().1.clone();
        let (count, last_date) = if let Ok(r) = wb.worksheet_range(&selected) {
            let cnt = (4..r.height())
                .filter(|&ri| !is_ignored_item_code(&cell_to_string(r.get((ri, 0)))))
                .count();
            let blocks = scan_day_blocks(&r);
            let ld = blocks.last().and_then(|b| b.date.clone());
            (cnt, ld)
        } else {
            (0, None)
        };
        return DetectedFileMeta {
            file_type: InputFileType::MasterWorkbook,
            selected_sheet: Some(selected),
            detected_date: last_date,
            row_count: count,
            voucher_code: None,
            voucher_reason: None,
            voucher_status: None,
            extra_warning: None,
        };
    }

    // 2. Kiểm kê template: sheet "Dữ liệu dùng để import" or name contains "kiểm kê"
    if let Some(s) = sheets
        .iter()
        .find(|s| s.to_lowercase().contains("import") || s.to_lowercase().contains("kiểm kê"))
        .cloned()
    {
        let cnt = wb
            .worksheet_range(&s)
            .map(|r| {
                (2..r.height())
                    .filter(|&ri| !is_ignored_item_code(&cell_to_string(r.get((ri, 0)))))
                    .count()
            })
            .unwrap_or(0);
        return DetectedFileMeta {
            file_type: InputFileType::KiemKe,
            selected_sheet: Some(s),
            detected_date: None,
            row_count: cnt,
            voucher_code: None,
            voucher_reason: None,
            voucher_status: None,
            extra_warning: None,
        };
    }

    let first_sheet = match sheets.first() {
        Some(s) => s.clone(),
        None => return empty(InputFileType::Unknown, None),
    };

    if let Ok(r) = wb.worksheet_range(&first_sheet) {
        let title_r0 = (0..r.width().min(10))
            .map(|c| norm_header(&cell_to_string(r.get((0, c)))))
            .collect::<Vec<_>>()
            .join(" ");
        let title_r0_ascii = strip_vi_diacritics(&title_r0);
        let title_r1 = (0..r.width().min(10))
            .map(|c| norm_header(&cell_to_string(r.get((1, c)))))
            .collect::<Vec<_>>()
            .join(" ");

        // 2b. Phiếu xuất huỷ / Loss Kitchen (XH...)
        if title_r0_ascii.contains("phieu xuat huy") {
            let meta = scan_voucher_metadata(&r);
            let reason = meta.reason.clone().unwrap_or_default();
            let header_row = find_kitchen_loss_header_row(&r).unwrap_or(10);
            let code_col = find_header_col_ascii(&r, header_row, &["ma hang"]).unwrap_or(1);
            let mut cnt = 0usize;
            for ri in (header_row + 1)..r.height() {
                if is_total_footer_label(&cell_to_string(r.get((ri, 0)))) {
                    break;
                }
                if !is_ignored_item_code(&cell_to_string(r.get((ri, code_col)))) {
                    cnt += 1;
                }
            }
            let is_kitchen = is_kitchen_loss_reason(&reason);
            let mut extra_warning = None;
            if is_kitchen {
                if let Some(ref st) = meta.status {
                    let st_ascii = norm_ascii_header(st);
                    if !st_ascii.is_empty()
                        && !st_ascii.contains("hoan thanh")
                        && !st_ascii.contains("completed")
                    {
                        extra_warning = Some(format!(
                            "Phiếu {} đang ở trạng thái '{}'. Vui lòng kiểm tra trước khi chốt.",
                            meta.voucher_code.as_deref().unwrap_or("XH"),
                            st
                        ));
                    }
                }
                return DetectedFileMeta {
                    file_type: InputFileType::KitchenLoss,
                    selected_sheet: Some(first_sheet),
                    detected_date: meta.primary_date.or(meta.fallback_date),
                    row_count: cnt,
                    voucher_code: meta.voucher_code,
                    voucher_reason: meta.reason,
                    voucher_status: meta.status,
                    extra_warning,
                };
            }
            let reason_disp = if reason.trim().is_empty() {
                "không rõ lý do"
            } else {
                reason.trim()
            };
            extra_warning = Some(format!(
                "Phiếu xuất huỷ {} có lý do '{}' (không phải hủy bếp / Loss Kitchen) nên chưa tự xếp vào ô Phiếu hủy bếp.",
                meta.voucher_code.as_deref().unwrap_or(""),
                reason_disp
            ));
            return DetectedFileMeta {
                file_type: InputFileType::Unknown,
                selected_sheet: Some(first_sheet),
                detected_date: meta.primary_date.or(meta.fallback_date),
                row_count: cnt,
                voucher_code: meta.voucher_code,
                voucher_reason: meta.reason,
                voucher_status: meta.status,
                extra_warning,
            };
        }

        // 2c. Phiếu kiểm kê (KK... / kiem ke.xlsx)
        if title_r0_ascii.contains("phieu kiem ke") {
            let meta = scan_voucher_metadata(&r);
            let header_row = find_kk_header_row(&r).unwrap_or(7);
            let code_col = find_header_col_ascii(&r, header_row, &["ma", "ma hang"]).unwrap_or(3);
            let mut cnt = 0usize;
            for ri in (header_row + 1)..r.height() {
                if is_total_footer_label(&cell_to_string(r.get((ri, 0)))) {
                    break;
                }
                if !is_ignored_item_code(&cell_to_string(r.get((ri, code_col)))) {
                    cnt += 1;
                }
            }
            return DetectedFileMeta {
                file_type: InputFileType::KiemKe,
                selected_sheet: Some(first_sheet),
                detected_date: meta.primary_date.or(meta.fallback_date),
                row_count: cnt,
                voucher_code: meta.voucher_code,
                voucher_reason: None,
                voucher_status: meta.status,
                extra_warning: None,
            };
        }

        // Check Kiểm kê by row 2 header
        if title_r1.contains("item_id") && title_r1.contains("quantity") {
            let cnt = (2..r.height())
                .filter(|&ri| !is_ignored_item_code(&cell_to_string(r.get((ri, 0)))))
                .count();
            return DetectedFileMeta {
                file_type: InputFileType::KiemKe,
                selected_sheet: Some(first_sheet),
                detected_date: None,
                row_count: cnt,
                voucher_code: None,
                voucher_reason: None,
                voucher_status: None,
                extra_warning: None,
            };
        }

        // 3. Nhập kho / Xuất hủy
        if title_r0.contains("nhập kho") || title_r0.contains("nhap kho") {
            let date = parse_date_str(&title_r1, None).map(|d| d.format("%Y-%m-%d").to_string());
            let code_col =
                find_two_tier_col(&r, 2, 3, &["hàng hoá", "hàng hóa"], &["mã"]).unwrap_or(6);
            let cnt = (4..r.height())
                .filter(|&ri| !is_ignored_item_code(&cell_to_string(r.get((ri, code_col)))))
                .count();
            return DetectedFileMeta {
                file_type: InputFileType::NhapKho,
                selected_sheet: Some(first_sheet),
                detected_date: date,
                row_count: cnt,
                voucher_code: None,
                voucher_reason: None,
                voucher_status: None,
                extra_warning: None,
            };
        }
        if title_r0.contains("xuất kho") || title_r0.contains("xuat kho") {
            let date = parse_date_str(&title_r1, None).map(|d| d.format("%Y-%m-%d").to_string());
            let code_col =
                find_two_tier_col(&r, 2, 3, &["hàng hoá", "hàng hóa"], &["mã"]).unwrap_or(6);
            let cnt = (4..r.height())
                .filter(|&ri| !is_ignored_item_code(&cell_to_string(r.get((ri, code_col)))))
                .count();
            return DetectedFileMeta {
                file_type: InputFileType::XuatHuy,
                selected_sheet: Some(first_sheet),
                detected_date: date,
                row_count: cnt,
                voucher_code: None,
                voucher_reason: None,
                voucher_status: None,
                extra_warning: None,
            };
        }

        // 4. Sales POS accounting_general_item (check Sheet 1 first)
        if title_r0.contains("báo cáo bán hàng")
            || (title_r1.contains("mã hàng") && title_r1.contains("giá bán"))
        {
            let date = parse_date_str(&title_r0, None).map(|d| d.format("%Y-%m-%d").to_string());
            let code_col = find_header_col(&r, 1, &["mã hàng"]).unwrap_or(0);
            let cnt = (2..r.height())
                .filter(|&ri| {
                    let v = cell_to_string(r.get((ri, code_col)));
                    !is_ignored_item_code(&v)
                })
                .count();
            return DetectedFileMeta {
                file_type: InputFileType::SalesPos,
                selected_sheet: Some(first_sheet),
                detected_date: date,
                row_count: cnt,
                voucher_code: None,
                voucher_reason: None,
                voucher_status: None,
                extra_warning: None,
            };
        }
    }

    // 5. Fallback for headerless Sales POS Sheet 1 (e.g. accounting_general_item--29_12_26.xlsx):
    // scan secondary sheets (e.g. "Tất cả cửa hàng") to detect SalesPos and extract date,
    // while keeping Sheet 1 selected and counting data rows starting from row 0 if headerless.
    for other_sheet in sheets.iter().skip(1) {
        if let Ok(other_r) = wb.worksheet_range(other_sheet) {
            let o_r0 = (0..other_r.width().min(10))
                .map(|c| norm_header(&cell_to_string(other_r.get((0, c)))))
                .collect::<Vec<_>>()
                .join(" ");
            let o_r1 = (0..other_r.width().min(12))
                .map(|c| norm_header(&cell_to_string(other_r.get((1, c)))))
                .collect::<Vec<_>>()
                .join(" ");
            if o_r0.contains("báo cáo bán hàng")
                || (o_r1.contains("mã hàng") && o_r1.contains("giá bán"))
            {
                let date =
                    parse_date_str(&o_r0, None).map(|d| d.format("%Y-%m-%d").to_string());
                let preferred_sheet = sheets
                    .iter()
                    .find(|s| !s.to_lowercase().contains("tất cả cửa hàng"))
                    .cloned()
                    .unwrap_or_else(|| other_sheet.clone());
                let cnt = if let Ok(sr) = wb.worksheet_range(&preferred_sheet) {
                    let hdr = (0..sr.height().min(6))
                        .find(|&ri| find_header_col(&sr, ri, &["mã hàng"]).is_some());
                    let (start_r, code_col) = match hdr {
                        Some(h) => (h + 1, find_header_col(&sr, h, &["mã hàng"]).unwrap_or(0)),
                        None => (0, 0),
                    };
                    (start_r..sr.height())
                        .filter(|&ri| !is_ignored_item_code(&cell_to_string(sr.get((ri, code_col)))))
                        .count()
                } else {
                    0
                };
                return DetectedFileMeta {
                    file_type: InputFileType::SalesPos,
                    selected_sheet: Some(preferred_sheet),
                    detected_date: date,
                    row_count: cnt,
                    voucher_code: None,
                    voucher_reason: None,
                    voucher_status: None,
                    extra_warning: None,
                };
            }
        }
    }

    empty(InputFileType::Unknown, Some(first_sheet))
}

fn input_file_type_label_vi(t: InputFileType) -> &'static str {
    match t {
        InputFileType::MasterWorkbook => "File tổng tháng",
        InputFileType::NhapKho => "Nhập kho",
        InputFileType::SalesPos => "Bán hàng",
        InputFileType::XuatHuy => "Xuất hủy / Xuất kho",
        InputFileType::KitchenLoss => "Phiếu hủy bếp (XH)",
        InputFileType::KiemKe => "Kiểm kê cuối ngày",
        InputFileType::Unknown => "Chưa xác định",
    }
}

pub fn inspect_input_file(
    path: &Path,
    expected_type: Option<InputFileType>,
) -> Result<FileInspectResult, ExcelReadError> {
    let mut wb = open_xlsx_friendly(path)?;
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file.xlsx")
        .to_string();
    let sheets = wb.sheet_names().to_vec();
    let detected = detect_file_type_from_wb(&mut wb);

    let type_mismatch = match expected_type {
        Some(exp) => exp != detected.file_type && detected.file_type != InputFileType::Unknown,
        None => false,
    };

    let warning = if type_mismatch {
        Some(format!(
            "Loại file phát hiện ({}) khác với ô đã chọn ({}). Vui lòng kiểm tra lại.",
            input_file_type_label_vi(detected.file_type),
            input_file_type_label_vi(expected_type.unwrap())
        ))
    } else if let Some(extra) = detected.extra_warning {
        Some(extra)
    } else if detected.file_type == InputFileType::Unknown {
        Some("Không tự nhận diện được loại file. Vui lòng chọn thủ công đúng ô báo cáo.".to_string())
    } else {
        None
    };

    Ok(FileInspectResult {
        path: path.to_string_lossy().to_string(),
        file_name,
        detected_file_type: detected.file_type,
        expected_file_type: expected_type,
        type_mismatch,
        sheets,
        selected_sheet: detected.selected_sheet,
        detected_date: detected.detected_date,
        row_count: detected.row_count,
        warning,
        voucher_code: detected.voucher_code,
        voucher_reason: detected.voucher_reason,
        voucher_status: detected.voucher_status,
    })
}

/// Scan all valid 6-column day blocks starting at column J (0-indexed 9).
/// Stops before any trailing non-day columns (like GB annotation column).
/// Date priority: Row 2, col+1 (K2, Q2, ..., FW2) FIRST; fallback to Row 1 col+0 only if Row 2 fails.
pub fn scan_day_blocks(range: &Range<Data>) -> Vec<DayBlockInfo> {
    let width = range.width();
    let mut blocks: Vec<DayBlockInfo> = Vec::new();
    let mut date_counts: HashMap<String, usize> = HashMap::new();

    // Infer fallback year from any valid Excel serial/ISO date on row 2 before falling back to current year
    let mut fallback_year = chrono::Local::now().year();
    let mut scan_c: usize = 9;
    while scan_c + 5 < width {
        if let Some(d) = parse_date_cell(range.get((1, scan_c + 1)), None) {
            fallback_year = d.year();
            break;
        }
        scan_c += 6;
    }

    let mut c: usize = 9; // Column J (0-indexed)
    while c + 5 < width {
        let h1 = norm_header(&cell_to_string(range.get((2, c)))); // Row 3
        let h6 = norm_header(&cell_to_string(range.get((2, c + 5))));
        let is_valid_block =
            (h1.contains("tồn") || h1.contains("ton")) && (h6.contains("chênh") || h6.contains("chenh") || h6.contains("lệch"));
        if !is_valid_block {
            break;
        }

        // Detect un-reconciled Day 1 rollover opening block at J:O:
        // K..N completely empty across data rows 5.. while J has opening stock.
        let is_unreconciled_opening = if c == 9 {
            let has_j = (4..range.height()).any(|ri| !cell_to_string(range.get((ri, 9))).is_empty());
            let has_kn = (4..range.height()).any(|ri| {
                (10..=13).any(|ci| !cell_to_string(range.get((ri, ci))).is_empty())
            });
            has_j && !has_kn
        } else {
            false
        };

        // Priority 1: Row 2, 2nd column of block (K2, Q2, ..., FW2)
        // If un-reconciled Day 1 rollover block, report opening-stock source date (J2 = prev month's last day).
        let row2_date = parse_date_cell(range.get((1, c + 1)), Some(fallback_year));
        let prev_date_parsed = parse_date_cell(
            range.get((1, c)),
            row2_date.map(|d| d.year()).or(Some(fallback_year)),
        );
        let parsed_date = if is_unreconciled_opening {
            prev_date_parsed.or(row2_date)
        } else {
            row2_date.or_else(|| parse_date_cell(range.get((0, c)), Some(fallback_year)))
        };
        let prev_date = prev_date_parsed.map(|d| d.format("%Y-%m-%d").to_string());

        let date_str = parsed_date.map(|d| d.format("%Y-%m-%d").to_string());
        if let Some(ref ds) = date_str {
            *date_counts.entry(ds.clone()).or_insert(0) += 1;
        }

        let start_1based = (c + 1) as u32;
        let col_range = format!(
            "{}:{}",
            col_idx_to_letter(start_1based),
            col_idx_to_letter(start_1based + 5)
        );

        blocks.push(DayBlockInfo {
            start_col: start_1based,
            col_range,
            date: date_str,
            prev_date,
            label: String::new(),
            is_duplicate_date: false,
        });
        c += 6;
    }

    for b in &mut blocks {
        let is_dup = b
            .date
            .as_ref()
            .and_then(|d| date_counts.get(d))
            .map(|&cnt| cnt > 1)
            .unwrap_or(false);
        b.is_duplicate_date = is_dup;
        let date_disp = b
            .date
            .as_ref()
            .and_then(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok())
            .map(|d| d.format("%d/%m/%Y").to_string())
            .unwrap_or_else(|| "Không rõ ngày".to_string());
        b.label = if is_dup {
            format!("{date_disp} ({} — trùng ngày)", b.col_range)
        } else {
            format!("{date_disp} ({})", b.col_range)
        };
    }

    blocks
}

use chrono::Datelike;

pub fn preview_master_workbook(
    path: &Path,
    sheet_name: Option<&str>,
) -> Result<MasterWorkbookPreview, ExcelReadError> {
    let mut wb = open_xlsx_friendly(path)?;
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file.xlsx")
        .to_string();
    let sheets = wb.sheet_names().to_vec();
    let mut month_pairs: Vec<(i32, u32, usize, String)> = sheets
        .iter()
        .enumerate()
        .filter_map(|(idx, s)| {
            let m = pick_month_number(s)?;
            let mut year = 0i32;
            if let Ok(r) = wb.worksheet_range(s) {
                let d1 = cell_to_string(r.get((0, 3)));
                if let Some(y) = d1
                    .split(|c: char| !c.is_ascii_digit())
                    .filter_map(|tok| (tok.len() == 4).then(|| tok.parse::<i32>().ok()).flatten())
                    .find(|&y| (2000..=2100).contains(&y))
                {
                    year = y;
                } else if let Some(d) = parse_date_cell(r.get((1, 10)), None) {
                    year = d.year();
                } else if let Some(d) = parse_date_cell(r.get((1, 9)), None) {
                    year = d.year();
                }
            }
            Some((year, m, idx, s.clone()))
        })
        .collect();
    month_pairs.sort_by_key(|(y, m, idx, _)| (*y, *m, *idx));
    let month_sheets: Vec<String> = month_pairs.iter().map(|(_, _, _, s)| s.clone()).collect();

    let selected_sheet = match sheet_name {
        Some(s) if sheets.iter().any(|x| x == s) => s.to_string(),
        Some(s) => {
            return Err(ExcelReadError::SheetNotFound {
                file_name,
                sheet: s.to_string(),
            })
        }
        None => month_sheets
            .last()
            .cloned()
            .or_else(|| sheets.first().cloned())
            .ok_or_else(|| ExcelReadError::ParseError {
                file_name: file_name.clone(),
                detail: "Workbook không có sheet nào".to_string(),
            })?,
    };

    let range = wb
        .worksheet_range(&selected_sheet)
        .map_err(|e| ExcelReadError::ParseError {
            file_name: file_name.clone(),
            detail: e.to_string(),
        })?;

    let day_blocks = scan_day_blocks(&range);
    let default_prev_block_col = day_blocks.last().map(|b| b.start_col);
    let last_day_end = day_blocks
        .last()
        .map(|b| (b.start_col + 5) as usize)
        .unwrap_or(9);

    let mut trailing_note_columns = Vec::new();
    for col in last_day_end..range.width() {
        let header = (0..4)
            .map(|r| cell_to_string(range.get((r, col))))
            .find(|s| !s.is_empty());
        if let Some(h) = header {
            trailing_note_columns.push(format!("{}: {}", col_idx_to_letter((col + 1) as u32), h));
        }
    }

    let master_item_count = (4..range.height())
        .filter(|&ri| !is_ignored_item_code(&cell_to_string(range.get((ri, 0)))))
        .count();

    Ok(MasterWorkbookPreview {
        path: path.to_string_lossy().to_string(),
        sheets,
        month_sheets,
        selected_sheet,
        day_blocks,
        default_prev_block_col,
        master_item_count,
        trailing_note_columns,
    })
}

pub fn read_master_sheet(
    path: &Path,
    sheet_name: &str,
    prev_block_start_col: u32,
) -> Result<Vec<MasterSheetRow>, ExcelReadError> {
    let mut wb = open_xlsx_friendly(path)?;
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file.xlsx")
        .to_string();
    let range = wb
        .worksheet_range(sheet_name)
        .map_err(|_| ExcelReadError::SheetNotFound {
            file_name,
            sheet: sheet_name.to_string(),
        })?;

    // 5th column of the 6-column block (0-indexed offset +4 from start_col-1).
    // For an un-reconciled Day 1 rollover block at J:O (cols K..N all empty while J has data),
    // read opening stock from column J (0-idx 9) instead of column N (0-idx 13).
    let closing_col_0idx = if prev_block_start_col == 10 {
        let has_j = (4..range.height()).any(|ri| !cell_to_string(range.get((ri, 9))).is_empty());
        let has_kn = (4..range.height()).any(|ri| {
            (10..=13).any(|ci| !cell_to_string(range.get((ri, ci))).is_empty())
        });
        if has_j && !has_kn {
            9usize
        } else {
            13usize
        }
    } else {
        (prev_block_start_col as usize).saturating_sub(1) + 4
    };
    let mut rows = Vec::new();
    for r in 4..range.height() {
        let raw_code = cell_to_string(range.get((r, 0)));
        let item_id = normalize_code(&raw_code);
        if is_ignored_item_code(&item_id) {
            continue;
        }
        let item_name = cell_to_string(range.get((r, 1)));
        let unit_id = {
            let u = cell_to_string(range.get((r, 2))).to_uppercase();
            if u.is_empty() {
                "CAI".to_string()
            } else {
                u
            }
        };
        let prev_stock = cell_to_f64(range.get((r, closing_col_0idx)));
        rows.push(MasterSheetRow {
            excel_row_index: (r + 1) as u32,
            item_id,
            item_name,
            unit_id,
            prev_stock,
        });
    }
    Ok(rows)
}

pub fn read_nhap_file(
    path: &Path,
    sheet_name: Option<&str>,
) -> Result<Vec<RawMovementRow>, ExcelReadError> {
    let mut wb = open_xlsx_friendly(path)?;
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file.xlsx")
        .to_string();
    let sheets = wb.sheet_names().to_vec();
    let sheet = sheet_name
        .map(|s| s.to_string())
        .or_else(|| sheets.iter().find(|s| s.to_lowercase().contains("dữ liệu")).cloned())
        .or_else(|| sheets.first().cloned())
        .ok_or_else(|| ExcelReadError::ParseError {
            file_name: file_name.clone(),
            detail: "Không có sheet".to_string(),
        })?;
    let range = wb
        .worksheet_range(&sheet)
        .map_err(|_| ExcelReadError::SheetNotFound {
            file_name,
            sheet: sheet.clone(),
        })?;

    let code_col = find_two_tier_col(&range, 2, 3, &["hàng hoá", "hàng hóa"], &["mã"]).unwrap_or(6);
    let name_col = find_two_tier_col(&range, 2, 3, &["hàng hoá", "hàng hóa"], &["tên"]).unwrap_or(7);
    let grp_code_col = find_two_tier_col(&range, 2, 3, &["nhóm hàng"], &["mã"]).unwrap_or(8);
    let grp_name_col = find_two_tier_col(&range, 2, 3, &["nhóm hàng"], &["tên"]).unwrap_or(9);
    let unit_col =
        find_two_tier_col(&range, 2, 3, &["đơn vị tính chính", "đvt chính"], &["mã"]).unwrap_or(12);
    let qty_col =
        find_two_tier_col(&range, 2, 3, &["đơn vị tính chính", "đvt chính"], &["số lượng"])
            .unwrap_or(14);

    let mut rows = Vec::new();
    for r in 4..range.height() {
        let code = normalize_code(&cell_to_string(range.get((r, code_col))));
        if is_ignored_item_code(&code) {
            continue;
        }
        let item_name = cell_to_string(range.get((r, name_col)));
        let gc = cell_to_string(range.get((r, grp_code_col)));
        let gn = cell_to_string(range.get((r, grp_name_col)));
        let u = cell_to_string(range.get((r, unit_col)));
        let quantity = cell_to_f64(range.get((r, qty_col)));
        rows.push(RawMovementRow {
            item_id: code,
            item_name,
            group_code: (!gc.is_empty()).then_some(gc),
            group_name: (!gn.is_empty()).then_some(gn),
            unit_id: (!u.is_empty()).then_some(u.to_uppercase()),
            quantity,
        });
    }
    Ok(rows)
}

pub fn read_sales_file(
    path: &Path,
    sheet_name: Option<&str>,
) -> Result<Vec<RawSalesRow>, ExcelReadError> {
    let mut wb = open_xlsx_friendly(path)?;
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file.xlsx")
        .to_string();
    let sheets = wb.sheet_names().to_vec();
    let sheet = match sheet_name {
        Some(s) if !s.trim().is_empty() => s.to_string(),
        _ => sheets
            .iter()
            .find(|s| !s.to_lowercase().contains("tất cả cửa hàng"))
            .or_else(|| sheets.first())
            .cloned()
            .ok_or_else(|| ExcelReadError::ParseError {
                file_name: file_name.clone(),
                detail: "Không có sheet".to_string(),
            })?,
    };
    let range = wb
        .worksheet_range(&sheet)
        .map_err(|_| ExcelReadError::SheetNotFound {
            file_name,
            sheet: sheet.clone(),
        })?;

    // Header-name PRIMARY resolution by scanning rows 0..=5;
    // falls back to headerless Sheet 1 positional layout (start at row 0, Giá bán = K = 10)
    // for exports where staff deleted title/header rows (e.g. accounting_general_item--29_12_26.xlsx).
    let header_row = (0..range.height().min(6))
        .find(|&ri| find_header_col(&range, ri, &["mã hàng"]).is_some());

    let (start_row, code_col, name_col, group_col, cat_col, unit_col, qty_col, price_col) =
        match header_row {
            Some(hr) => (
                hr + 1,
                find_header_col(&range, hr, &["mã hàng"]).unwrap_or(0),
                find_header_col(&range, hr, &["tên hàng"]).unwrap_or(1),
                find_header_col(&range, hr, &["nhóm món"]).unwrap_or(2),
                find_header_col(&range, hr, &["loại món"]).unwrap_or(3),
                find_header_col(&range, hr, &["đơn vị tính"]).unwrap_or(4),
                find_header_col(&range, hr, &["số lượng"]).unwrap_or(5),
                find_header_col(&range, hr, &["giá bán"]).unwrap_or(10),
            ),
            None => (0, 0, 1, 2, 3, 4, 5, 10),
        };

    let mut rows = Vec::new();
    for r in start_row..range.height() {
        let code = normalize_code(&cell_to_string(range.get((r, code_col))));
        if is_ignored_item_code(&code) {
            continue;
        }
        let item_name = cell_to_string(range.get((r, name_col)));
        let grp = cell_to_string(range.get((r, group_col)));
        let cat = cell_to_string(range.get((r, cat_col)));
        let u = cell_to_string(range.get((r, unit_col)));
        let quantity = cell_to_f64(range.get((r, qty_col)));
        let unit_price = cell_to_f64(range.get((r, price_col)));
        rows.push(RawSalesRow {
            item_id: code,
            item_name,
            group_name: (!grp.is_empty()).then_some(grp),
            category_name: (!cat.is_empty()).then_some(cat),
            unit_id: (!u.is_empty()).then_some(u.to_uppercase()),
            quantity,
            unit_price,
        });
    }
    Ok(rows)
}

pub fn read_xuat_file(
    path: &Path,
    sheet_name: Option<&str>,
) -> Result<XuatFileData, ExcelReadError> {
    let mut wb = open_xlsx_friendly(path)?;
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file.xlsx")
        .to_string();
    let sheets = wb.sheet_names().to_vec();
    let sheet = sheet_name
        .map(|s| s.to_string())
        .or_else(|| sheets.iter().find(|s| s.to_lowercase().contains("dữ liệu")).cloned())
        .or_else(|| sheets.first().cloned())
        .ok_or_else(|| ExcelReadError::ParseError {
            file_name: file_name.clone(),
            detail: "Không có sheet".to_string(),
        })?;
    let range = wb
        .worksheet_range(&sheet)
        .map_err(|_| ExcelReadError::SheetNotFound {
            file_name,
            sheet: sheet.clone(),
        })?;

    let prod_code_col = find_two_tier_col(&range, 2, 3, &["sản phẩm"], &["mã"]);
    let prod_name_col = find_two_tier_col(&range, 2, 3, &["sản phẩm"], &["tên"]);
    let prod_qty_col = find_header_col(&range, 2, &["số lượng sản phẩm"]);

    let code_col = find_two_tier_col(&range, 2, 3, &["hàng hoá", "hàng hóa"], &["mã"]).unwrap_or(6);
    let name_col = find_two_tier_col(&range, 2, 3, &["hàng hoá", "hàng hóa"], &["tên"]).unwrap_or(7);
    let grp_code_col = find_two_tier_col(&range, 2, 3, &["nhóm hàng"], &["mã"]).unwrap_or(8);
    let grp_name_col = find_two_tier_col(&range, 2, 3, &["nhóm hàng"], &["tên"]).unwrap_or(9);
    let unit_col =
        find_two_tier_col(&range, 2, 3, &["đơn vị tính chính", "đvt chính"], &["mã"]).unwrap_or(12);
    let qty_col =
        find_two_tier_col(&range, 2, 3, &["đơn vị tính chính", "đvt chính"], &["số lượng"])
            .unwrap_or(14);

    let mut goods_rows = Vec::new();
    let mut bom_map: HashMap<String, BomProductRow> = HashMap::new();

    for r in 4..range.height() {
        let code = normalize_code(&cell_to_string(range.get((r, code_col))));
        if is_ignored_item_code(&code) {
            continue;
        }
        let item_name = cell_to_string(range.get((r, name_col)));
        let gc = cell_to_string(range.get((r, grp_code_col)));
        let gn = cell_to_string(range.get((r, grp_name_col)));
        let u = cell_to_string(range.get((r, unit_col)));
        let quantity = cell_to_f64(range.get((r, qty_col)));
        goods_rows.push(RawMovementRow {
            item_id: code,
            item_name,
            group_code: (!gc.is_empty()).then_some(gc),
            group_name: (!gn.is_empty()).then_some(gn),
            unit_id: (!u.is_empty()).then_some(u.to_uppercase()),
            quantity,
        });

        // Only collect BOM product rows when the file actually has "Sản phẩm" columns
        // (THEO_SAN_PHAM format, NOT THEO_HANG_HOA format).
        if let (Some(pc_col), Some(pn_col), Some(pq_col)) =
            (prod_code_col, prod_name_col, prod_qty_col)
        {
            let pcode = normalize_code(&cell_to_string(range.get((r, pc_col))));
            if !pcode.is_empty() && pcode != "-" {
                let pname = cell_to_string(range.get((r, pn_col)));
                let pqty = cell_to_f64(range.get((r, pq_col)));
                let entry = bom_map.entry(pcode.clone()).or_insert(BomProductRow {
                    product_code: pcode,
                    product_name: pname,
                    product_qty: pqty,
                });
                if pqty > entry.product_qty {
                    entry.product_qty = pqty;
                }
            }
        }
    }

    Ok(XuatFileData {
        goods_rows,
        bom_product_rows: bom_map.into_values().collect(),
    })
}

pub fn read_kitchen_loss_file(
    path: &Path,
    sheet_name: Option<&str>,
) -> Result<KitchenLossVoucherData, ExcelReadError> {
    let mut wb = open_xlsx_friendly(path)?;
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file.xlsx")
        .to_string();
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("XH")
        .to_string();
    let sheets = wb.sheet_names().to_vec();
    let sheet = sheet_name
        .map(|s| s.to_string())
        .or_else(|| sheets.first().cloned())
        .ok_or_else(|| ExcelReadError::ParseError {
            file_name: file_name.clone(),
            detail: "Không có sheet".to_string(),
        })?;
    let range = wb
        .worksheet_range(&sheet)
        .map_err(|_| ExcelReadError::SheetNotFound {
            file_name: file_name.clone(),
            sheet: sheet.clone(),
        })?;

    let meta = scan_voucher_metadata(&range);
    let voucher_code = meta.voucher_code.unwrap_or(stem);
    let reason = meta.reason.unwrap_or_default();
    let is_kitchen = is_kitchen_loss_reason(&reason);
    let voucher_date = meta.primary_date.or(meta.fallback_date);

    let header_row = find_kitchen_loss_header_row(&range).unwrap_or(10);
    let code_col = find_header_col_ascii(&range, header_row, &["ma hang"]).unwrap_or(1);
    let name_col = find_header_col_ascii(&range, header_row, &["ten hang"]).unwrap_or(2);
    let unit_col =
        find_header_col_ascii(&range, header_row, &["ma don vi tinh", "don vi tinh"]).unwrap_or(5);
    let qty_col = find_header_col_ascii(&range, header_row, &["so luong"]).unwrap_or(7);

    let mut rows = Vec::new();
    for r in (header_row + 1)..range.height() {
        if is_total_footer_label(&cell_to_string(range.get((r, 0)))) {
            break;
        }
        let code = normalize_code(&cell_to_string(range.get((r, code_col))));
        if is_ignored_item_code(&code) {
            continue;
        }
        let item_name = cell_to_string(range.get((r, name_col)));
        let u = cell_to_string(range.get((r, unit_col)));
        let quantity = cell_to_f64(range.get((r, qty_col)));
        rows.push(RawMovementRow {
            item_id: code,
            item_name,
            group_code: None,
            group_name: None,
            unit_id: (!u.is_empty()).then_some(u.to_uppercase()),
            quantity,
        });
    }

    Ok(KitchenLossVoucherData {
        file_name,
        voucher_code,
        voucher_date,
        reason,
        status: meta.status,
        is_kitchen_loss_reason: is_kitchen,
        rows,
    })
}

pub fn read_kiemke_file(
    path: &Path,
    sheet_name: Option<&str>,
) -> Result<Vec<RawInventoryRow>, ExcelReadError> {
    let mut wb = open_xlsx_friendly(path)?;
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file.xlsx")
        .to_string();
    let sheets = wb.sheet_names().to_vec();
    let sheet = sheet_name
        .map(|s| s.to_string())
        .or_else(|| sheets.iter().find(|s| s.to_lowercase().contains("import")).cloned())
        .or_else(|| sheets.first().cloned())
        .ok_or_else(|| ExcelReadError::ParseError {
            file_name: file_name.clone(),
            detail: "Không có sheet".to_string(),
        })?;
    let range = wb
        .worksheet_range(&sheet)
        .map_err(|_| ExcelReadError::SheetNotFound {
            file_name,
            sheet: sheet.clone(),
        })?;

    // Check for second format: "Phiếu kiểm kê" (KK00004098 / KK00004108)
    let title_r0 = (0..range.width().min(6))
        .map(|c| norm_header(&cell_to_string(range.get((0, c)))))
        .collect::<Vec<_>>()
        .join(" ");
    let is_kk_voucher = strip_vi_diacritics(&title_r0).contains("phieu kiem ke");
    let kk_header = if is_kk_voucher {
        find_kk_header_row(&range).or(Some(7))
    } else {
        find_kk_header_row(&range)
    };

    if let Some(header_row) = kk_header {
        // Exact-first match prevents "mã" from colliding with "Mã kho" / "Mã đơn vị tính"
        let code_col = find_header_col_ascii(&range, header_row, &["ma", "ma hang"]).unwrap_or(3);
        let name_col = find_header_col_ascii(&range, header_row, &["ten", "ten hang"]).unwrap_or(4);
        let unit_col =
            find_header_col_ascii(&range, header_row, &["ma don vi tinh", "don vi tinh"])
                .unwrap_or(5);
        // CRITICAL: read "Thực tế" (Col I = 8), NEVER "Hệ thống" (Col H = 7)
        let qty_col = find_header_col_ascii(&range, header_row, &["thuc te"]).unwrap_or(8);

        let mut rows = Vec::new();
        for r in (header_row + 1)..range.height() {
            if is_total_footer_label(&cell_to_string(range.get((r, 0)))) {
                break;
            }
            let code = normalize_code(&cell_to_string(range.get((r, code_col))));
            if is_ignored_item_code(&code) {
                continue;
            }
            let item_name = cell_to_string(range.get((r, name_col)));
            let u = cell_to_string(range.get((r, unit_col)));
            let quantity = cell_to_f64(range.get((r, qty_col)));
            rows.push(RawInventoryRow {
                item_id: code,
                item_name,
                unit_id: (!u.is_empty()).then_some(u.to_uppercase()),
                quantity,
            });
        }
        return Ok(rows);
    }

    let code_col = find_header_col(&range, 1, &["item_id"]).unwrap_or(0);
    let name_col = find_header_col(&range, 1, &["item_name"]).unwrap_or(1);
    let unit_col = find_header_col(&range, 1, &["unit_id"]).unwrap_or(2);
    let qty_col = find_header_col(&range, 1, &["quantity"]).unwrap_or(3);

    let mut rows = Vec::new();
    for r in 2..range.height() {
        let code = normalize_code(&cell_to_string(range.get((r, code_col))));
        if is_ignored_item_code(&code) {
            continue;
        }
        let item_name = cell_to_string(range.get((r, name_col)));
        let u = cell_to_string(range.get((r, unit_col)));
        let quantity = cell_to_f64(range.get((r, qty_col)));
        rows.push(RawInventoryRow {
            item_id: code,
            item_name,
            unit_id: (!u.is_empty()).then_some(u.to_uppercase()),
            quantity,
        });
    }
    Ok(rows)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn example_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../example")
    }

    #[test]
    fn test_inspect_auto_classifies_all_5_example_files() {
        let ex = example_dir();
        let files = [
            (
                ex.join("output/PHIẾU CHÊNH LỆCH SP BÁN_DONE.xlsx"),
                InputFileType::MasterWorkbook,
            ),
            (
                ex.join("input/28-12/BAO_CAO_TONG_HOP_NHAP_KHO_THEO_SAN_PHAM_(28_12_2026-28_12_2026).xlsx"),
                InputFileType::NhapKho,
            ),
            (
                ex.join("input/28-12/accounting_general_item--28_12_26.xlsx"),
                InputFileType::SalesPos,
            ),
            (
                ex.join("input/28-12/BAO_CAO_TONG_HOP_XUAT_KHO_THEO_SAN_PHAM_(28_12_2026-28_12_2026).xlsx"),
                InputFileType::XuatHuy,
            ),
            (
                ex.join("input/28-12/FILE_NHAP_MAU_KIEM_KE_DAILY.xlsx"),
                InputFileType::KiemKe,
            ),
            (
                ex.join("input/23-12/kiem ke.xlsx"),
                InputFileType::KiemKe,
            ),
            (
                ex.join("input/23-12/XH00010287.xlsx"),
                InputFileType::KitchenLoss,
            ),
        ];
        for (p, expected) in files {
            if !p.exists() {
                eprintln!("[CI skip] missing local fixture: {}", p.display());
                return;
            }
            let res = inspect_input_file(&p, None).unwrap();
            assert_eq!(
                res.detected_file_type, expected,
                "misclassified {}",
                p.display()
            );
            assert!(!res.type_mismatch);
        }
    }

    #[test]
    fn test_sales_reader_header_resolution_sheet1_and_sheet2() {
        let p = example_dir().join("input/28-12/accounting_general_item--28_12_26.xlsx");
        if !p.exists() {
            eprintln!("[CI skip] missing local fixture: {}", p.display());
            return;
        }
        let s1 = read_sales_file(&p, None).unwrap();
        let s2 = read_sales_file(&p, Some("Tất cả cửa hàng")).unwrap();
        assert_eq!(s1.len(), s2.len());
        assert_eq!(s1.len(), 125);

        let sum_for = |rows: &[RawSalesRow], code: &str| -> (f64, bool) {
            let mut total = 0.0;
            let mut zero = false;
            for r in rows.iter().filter(|r| r.item_id == code) {
                total += r.quantity;
                if r.unit_price.abs() < 1e-6 {
                    zero = true;
                }
            }
            (total, zero)
        };
        assert_eq!(sum_for(&s1, "VN100036"), (9.0, true));
        assert_eq!(sum_for(&s2, "VN100036"), (9.0, true));
        assert_eq!(sum_for(&s1, "VN100228"), (13.0, true));
        assert_eq!(sum_for(&s2, "VN100228"), (13.0, true));
    }

    #[test]
    fn test_master_workbook_reads_row2_dates_and_ignores_trailing_col() {
        let p = example_dir().join("output/PHIẾU CHÊNH LỆCH SP BÁN_DONE.xlsx");
        if !p.exists() {
            eprintln!("[CI skip] missing local fixture: {}", p.display());
            return;
        }
        let preview = preview_master_workbook(&p, Some("THÁNG 12")).unwrap();
        assert_eq!(preview.master_item_count, 142);

        // Day 14 (CJ:CO) had typo 14/13/2026 in Row 1 on pristine files; Row 2 gives 2026-12-14
        let day14 = preview
            .day_blocks
            .iter()
            .find(|b| b.col_range == "CJ:CO")
            .unwrap();
        assert_eq!(day14.date.as_deref(), Some("2026-12-14"));

        // Duplicate 20/12 blocks must both be surfaced
        let dec20: Vec<_> = preview
            .day_blocks
            .iter()
            .filter(|b| b.date.as_deref() == Some("2026-12-20"))
            .collect();
        assert_eq!(dec20.len(), 2);
        assert!(dec20.iter().all(|b| b.is_duplicate_date));

        // Rightmost valid day block must stop at FV:GA (never include trailing GB col)
        let last = preview.day_blocks.last().unwrap();
        assert_eq!(last.col_range, "FV:GA");
        assert_eq!(last.date.as_deref(), Some("2026-12-28"));
    }

    #[test]
    fn test_xuat_reader_captures_bom_anomaly_vn102416() {
        let p = example_dir()
            .join("input/28-12/BAO_CAO_TONG_HOP_XUAT_KHO_THEO_SAN_PHAM_(28_12_2026-28_12_2026).xlsx");
        if !p.exists() {
            eprintln!("[CI skip] missing local fixture: {}", p.display());
            return;
        }
        let data = read_xuat_file(&p, None).unwrap();
        let bom = data
            .bom_product_rows
            .iter()
            .find(|b| b.product_code == "VN102416")
            .expect("VN102416 BOM row missing");
        assert_eq!(bom.product_qty, 48000.0);
    }

    #[test]
    fn test_locked_file_returns_vietnamese_error() {
        let err = std::io::Error::from_raw_os_error(32);
        let mapped = map_io_error(Path::new("C:\\tmp\\locked.xlsx"), &err);
        let msg = mapped.to_string();
        assert!(msg.contains("đang được mở bởi Excel"), "got: {msg}");
    }

    #[test]
    fn test_parse_excel_serial_afternoon_timestamp_stays_same_day() {
        // 46384 = 2026-12-28 00:00; 46384.75 = 2026-12-28 18:00 (must NOT roll to Dec 29)
        let morning = parse_excel_serial(46384.0).unwrap();
        let evening = parse_excel_serial(46384.75).unwrap();
        let almost_midnight = parse_excel_serial(46384.999).unwrap();
        let expected = NaiveDate::from_ymd_opt(2026, 12, 28).unwrap();
        assert_eq!(morning, expected);
        assert_eq!(evening, expected);
        assert_eq!(almost_midnight, expected);
    }

    #[test]
    fn test_find_header_col_prefers_exact_match_over_substring() {
        let mut range = Range::new((0, 0), (0, 5));
        range.set_value((0, 0), Data::String("Số lượng sản phẩm".to_string()));
        range.set_value((0, 5), Data::String("Số lượng".to_string()));
        assert_eq!(find_header_col(&range, 0, &["số lượng"]), Some(5));
    }

    #[test]
    fn test_parse_date_str_vietnamese_multibyte_at_byte_10_no_panic() {
        let expected = NaiveDate::from_ymd_opt(2026, 12, 28).unwrap();
        assert_eq!(parse_date_str("tổng hợp nhập 28/12/2026", None), Some(expected));
        assert_eq!(parse_date_str("chênh lệch ngày 28/12/2026", None), Some(expected));
    }

    #[test]
    fn test_cell_to_f64_vietnamese_decimal_and_thousands() {
        assert!((cell_to_f64(Some(&Data::String("0,5".to_string()))) - 0.5).abs() < 1e-9);
        assert!((cell_to_f64(Some(&Data::String("1,5".to_string()))) - 1.5).abs() < 1e-9);
        assert!((cell_to_f64(Some(&Data::String("48,000".to_string()))) - 48000.0).abs() < 1e-9);
        assert!((cell_to_f64(Some(&Data::String("1,250.5".to_string()))) - 1250.5).abs() < 1e-9);
        assert!((cell_to_f64(Some(&Data::String("1.250,5".to_string()))) - 1250.5).abs() < 1e-9);
    }

    #[test]
    fn test_is_ignored_item_code_filters_totals() {
        assert!(is_ignored_item_code(""));
        assert!(is_ignored_item_code("-"));
        assert!(is_ignored_item_code("Tổng cộng"));
        assert!(is_ignored_item_code("TOTAL"));
        assert!(!is_ignored_item_code("VN102476"));
    }

    #[test]
    fn test_is_kitchen_loss_reason_positive_and_negative() {
        assert!(is_kitchen_loss_reason("Loss Kitchen"));
        assert!(is_kitchen_loss_reason("loss kitchen "));
        assert!(is_kitchen_loss_reason("Hủy bếp"));
        assert!(is_kitchen_loss_reason("Huỷ bếp ca sáng"));
        assert!(is_kitchen_loss_reason("kitchen waste"));
        assert!(!is_kitchen_loss_reason("Hết hạn sử dụng"));
        assert!(!is_kitchen_loss_reason("Store Expiry"));
        assert!(!is_kitchen_loss_reason(""));
    }

    #[test]
    fn test_read_kitchen_loss_voucher_xh00010287() {
        let p = example_dir().join("input/23-12/XH00010287.xlsx");
        if !p.exists() {
            eprintln!("[CI skip] missing local fixture: {}", p.display());
            return;
        }
        let inspect = inspect_input_file(&p, None).unwrap();
        assert_eq!(inspect.detected_file_type, InputFileType::KitchenLoss);
        assert_eq!(inspect.voucher_code.as_deref(), Some("XH00010287"));
        assert_eq!(inspect.voucher_reason.as_deref(), Some("Loss Kitchen"));
        assert_eq!(inspect.detected_date.as_deref(), Some("2026-12-23"));
        assert_eq!(inspect.row_count, 3);

        let v = read_kitchen_loss_file(&p, None).unwrap();
        assert_eq!(v.voucher_code, "XH00010287");
        assert_eq!(v.voucher_date.as_deref(), Some("2026-12-23"));
        assert!(v.is_kitchen_loss_reason);
        assert_eq!(v.rows.len(), 3);
        assert_eq!(v.rows[0].item_id, "VN102173");
        assert_eq!(v.rows[0].quantity, 1.0);
        assert_eq!(v.rows[1].item_id, "VN100026");
        assert_eq!(v.rows[1].quantity, 1.0);
        assert_eq!(v.rows[2].item_id, "VN101694");
        assert_eq!(v.rows[2].quantity, 1.0);
    }

    #[test]
    fn test_read_kiemke_kk_format_reads_thuc_te_col_i() {
        let p = example_dir().join("input/23-12/kiem ke.xlsx");
        if !p.exists() {
            eprintln!("[CI skip] missing local fixture: {}", p.display());
            return;
        }
        let inspect = inspect_input_file(&p, None).unwrap();
        assert_eq!(inspect.detected_file_type, InputFileType::KiemKe);
        assert_eq!(inspect.voucher_code.as_deref(), Some("KK00004098"));
        assert_eq!(inspect.detected_date.as_deref(), Some("2026-12-23"));
        assert_eq!(inspect.row_count, 88);

        let rows = read_kiemke_file(&p, None).unwrap();
        assert_eq!(rows.len(), 88);
        let qty = |code: &str| rows.iter().find(|r| r.item_id == code).unwrap().quantity;
        // Must read Thực tế (Col I), NOT Hệ thống (Col H)
        assert_eq!(qty("VN102014"), 2.0);
        assert_eq!(qty("VN102017"), 5.0);
        assert_eq!(qty("VN102377"), 6.0);
        assert_eq!(qty("VN102476"), 5.0);
        assert!(!rows.iter().any(|r| r.item_id.to_uppercase().contains("TỔNG")));
    }
}
