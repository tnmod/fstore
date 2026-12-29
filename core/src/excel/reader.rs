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

fn cell_to_f64(cell: Option<&Data>) -> f64 {
    match cell {
        Some(Data::Float(f)) => *f,
        Some(Data::Int(i)) => *i as f64,
        Some(Data::String(s)) => {
            let clean = s
                .trim()
                .replace(',', "")
                .replace('₫', "")
                .replace(' ', "");
            clean.parse::<f64>().unwrap_or(0.0)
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
    // Check ISO YYYY-MM-DD
    if s.len() >= 10 {
        if let Ok(d) = NaiveDate::parse_from_str(&s[0..10], "%Y-%m-%d") {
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

fn pick_month_number(sheet_name: &str) -> Option<u32> {
    let up = sheet_name.trim().to_uppercase();
    if up.starts_with("THÁNG") || up.starts_with("THANG") {
        let digits: String = up.chars().filter(|c| c.is_ascii_digit()).collect();
        return digits.parse::<u32>().ok().filter(|m| (1..=12).contains(m));
    }
    None
}

fn detect_file_type_from_wb(
    wb: &mut Xlsx<std::io::BufReader<std::fs::File>>,
) -> (InputFileType, Option<String>, Option<String>, usize) {
    let sheets = wb.sheet_names().to_vec();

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
                .filter(|&ri| !cell_to_string(r.get((ri, 0))).is_empty())
                .count();
            let blocks = scan_day_blocks(&r);
            let ld = blocks.last().and_then(|b| b.date.clone());
            (cnt, ld)
        } else {
            (0, None)
        };
        return (InputFileType::MasterWorkbook, Some(selected), last_date, count);
    }

    // 2. Kiểm kê: sheet "Dữ liệu dùng để import" or row 2 has "item_id"
    if let Some(s) = sheets
        .iter()
        .find(|s| s.to_lowercase().contains("import") || s.to_lowercase().contains("kiểm kê"))
        .cloned()
    {
        let cnt = wb
            .worksheet_range(&s)
            .map(|r| {
                (2..r.height())
                    .filter(|&ri| !cell_to_string(r.get((ri, 0))).is_empty())
                    .count()
            })
            .unwrap_or(0);
        return (InputFileType::KiemKe, Some(s), None, cnt);
    }

    let first_sheet = match sheets.first() {
        Some(s) => s.clone(),
        None => return (InputFileType::Unknown, None, None, 0),
    };

    if let Ok(r) = wb.worksheet_range(&first_sheet) {
        let title_r0 = (0..r.width().min(10))
            .map(|c| norm_header(&cell_to_string(r.get((0, c)))))
            .collect::<Vec<_>>()
            .join(" ");
        let title_r1 = (0..r.width().min(10))
            .map(|c| norm_header(&cell_to_string(r.get((1, c)))))
            .collect::<Vec<_>>()
            .join(" ");

        // Check Kiểm kê by row 2 header
        if title_r1.contains("item_id") && title_r1.contains("quantity") {
            let cnt = (2..r.height())
                .filter(|&ri| !cell_to_string(r.get((ri, 0))).is_empty())
                .count();
            return (InputFileType::KiemKe, Some(first_sheet), None, cnt);
        }

        // 3. Nhập kho / Xuất hủy
        if title_r0.contains("nhập kho") || title_r0.contains("nhap kho") {
            let date = parse_date_str(&title_r1, None).map(|d| d.format("%Y-%m-%d").to_string());
            let cnt = (4..r.height())
                .filter(|&ri| !cell_to_string(r.get((ri, 6))).is_empty())
                .count();
            return (InputFileType::NhapKho, Some(first_sheet), date, cnt);
        }
        if title_r0.contains("xuất kho") || title_r0.contains("xuat kho") {
            let date = parse_date_str(&title_r1, None).map(|d| d.format("%Y-%m-%d").to_string());
            let cnt = (4..r.height())
                .filter(|&ri| !cell_to_string(r.get((ri, 6))).is_empty())
                .count();
            return (InputFileType::XuatHuy, Some(first_sheet), date, cnt);
        }

        // 4. Sales POS accounting_general_item
        if title_r0.contains("báo cáo bán hàng")
            || (title_r1.contains("mã hàng") && title_r1.contains("giá bán"))
        {
            let date = parse_date_str(&title_r0, None).map(|d| d.format("%Y-%m-%d").to_string());
            let code_col = find_header_col(&r, 1, &["mã hàng"]).unwrap_or(0);
            let cnt = (2..r.height())
                .filter(|&ri| {
                    let v = cell_to_string(r.get((ri, code_col)));
                    !v.is_empty() && v != "-"
                })
                .count();
            return (InputFileType::SalesPos, Some(first_sheet), date, cnt);
        }
    }

    (InputFileType::Unknown, Some(first_sheet), None, 0)
}

fn input_file_type_label_vi(t: InputFileType) -> &'static str {
    match t {
        InputFileType::MasterWorkbook => "Master tổng tháng",
        InputFileType::NhapKho => "Nhập kho",
        InputFileType::SalesPos => "Bán hàng POS",
        InputFileType::XuatHuy => "Xuất hủy / Xuất kho",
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
    let (detected_file_type, selected_sheet, detected_date, row_count) =
        detect_file_type_from_wb(&mut wb);

    let type_mismatch = match expected_type {
        Some(exp) => exp != detected_file_type && detected_file_type != InputFileType::Unknown,
        None => false,
    };

    let warning = if type_mismatch {
        Some(format!(
            "Loại file phát hiện ({}) khác với ô đã chọn ({}). Vui lòng kiểm tra lại.",
            input_file_type_label_vi(detected_file_type),
            input_file_type_label_vi(expected_type.unwrap())
        ))
    } else if detected_file_type == InputFileType::Unknown {
        Some("Không tự nhận diện được loại file. Vui lòng chọn thủ công đúng ô báo cáo.".to_string())
    } else {
        None
    };

    Ok(FileInspectResult {
        path: path.to_string_lossy().to_string(),
        file_name,
        detected_file_type,
        expected_file_type: expected_type,
        type_mismatch,
        sheets,
        selected_sheet,
        detected_date,
        row_count,
        warning,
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

        // Priority 1: Row 2, 2nd column of block (K2, Q2, ..., FW2)
        let row2_date = parse_date_cell(range.get((1, c + 1)), Some(fallback_year));
        // Priority 2: Row 1, 1st column of block fallback
        let parsed_date = row2_date.or_else(|| parse_date_cell(range.get((0, c)), Some(fallback_year)));
        let prev_date = parse_date_cell(range.get((1, c)), parsed_date.map(|d| d.year()))
            .map(|d| d.format("%Y-%m-%d").to_string());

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
    let mut month_pairs: Vec<(u32, String)> = sheets
        .iter()
        .filter_map(|s| pick_month_number(s).map(|m| (m, s.clone())))
        .collect();
    month_pairs.sort_by_key(|(m, _)| *m);
    let month_sheets: Vec<String> = month_pairs.iter().map(|(_, s)| s.clone()).collect();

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
        .filter(|&ri| !cell_to_string(range.get((ri, 0))).is_empty())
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

    // 5th column of the 6-column block (0-indexed offset +4 from start_col-1)
    let closing_col_0idx = (prev_block_start_col as usize).saturating_sub(1) + 4;
    let mut rows = Vec::new();
    for r in 4..range.height() {
        let raw_code = cell_to_string(range.get((r, 0)));
        let item_id = normalize_code(&raw_code);
        if item_id.is_empty() || item_id == "-" {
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
        if code.is_empty() || code == "-" {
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

    // Header-name PRIMARY resolution on Row 2 (index 1); fallback to Sheet 1 positions (Giá bán = K = 10)
    let code_col = find_header_col(&range, 1, &["mã hàng"]).unwrap_or(0);
    let name_col = find_header_col(&range, 1, &["tên hàng"]).unwrap_or(1);
    let group_col = find_header_col(&range, 1, &["nhóm món"]).unwrap_or(2);
    let cat_col = find_header_col(&range, 1, &["loại món"]).unwrap_or(3);
    let unit_col = find_header_col(&range, 1, &["đơn vị tính"]).unwrap_or(4);
    let qty_col = find_header_col(&range, 1, &["số lượng"]).unwrap_or(5);
    let price_col = find_header_col(&range, 1, &["giá bán"]).unwrap_or(10);

    let mut rows = Vec::new();
    for r in 2..range.height() {
        let code = normalize_code(&cell_to_string(range.get((r, code_col))));
        if code.is_empty() || code == "-" {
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

    let prod_code_col = find_two_tier_col(&range, 2, 3, &["sản phẩm"], &["mã"]).unwrap_or(1);
    let prod_name_col = find_two_tier_col(&range, 2, 3, &["sản phẩm"], &["tên"]).unwrap_or(2);
    let prod_qty_col = find_header_col(&range, 2, &["số lượng sản phẩm"]).unwrap_or(5);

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
        if code.is_empty() || code == "-" {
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

        let pcode = normalize_code(&cell_to_string(range.get((r, prod_code_col))));
        if !pcode.is_empty() && pcode != "-" {
            let pname = cell_to_string(range.get((r, prod_name_col)));
            let pqty = cell_to_f64(range.get((r, prod_qty_col)));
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

    Ok(XuatFileData {
        goods_rows,
        bom_product_rows: bom_map.into_values().collect(),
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

    let code_col = find_header_col(&range, 1, &["item_id"]).unwrap_or(0);
    let name_col = find_header_col(&range, 1, &["item_name"]).unwrap_or(1);
    let unit_col = find_header_col(&range, 1, &["unit_id"]).unwrap_or(2);
    let qty_col = find_header_col(&range, 1, &["quantity"]).unwrap_or(3);

    let mut rows = Vec::new();
    for r in 2..range.height() {
        let code = normalize_code(&cell_to_string(range.get((r, code_col))));
        if code.is_empty() || code == "-" {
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
                ex.join("input/BAO_CAO_TONG_HOP_NHAP_KHO_THEO_SAN_PHAM_(28_12_2026-28_12_2026).xlsx"),
                InputFileType::NhapKho,
            ),
            (
                ex.join("input/accounting_general_item--28_12_26.xlsx"),
                InputFileType::SalesPos,
            ),
            (
                ex.join("input/BAO_CAO_TONG_HOP_XUAT_KHO_THEO_SAN_PHAM_(28_12_2026-28_12_2026).xlsx"),
                InputFileType::XuatHuy,
            ),
            (
                ex.join("input/FILE_NHAP_MAU_KIEM_KE_DAILY.xlsx"),
                InputFileType::KiemKe,
            ),
        ];
        for (p, expected) in files {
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
        let p = example_dir().join("input/accounting_general_item--28_12_26.xlsx");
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
            .join("input/BAO_CAO_TONG_HOP_XUAT_KHO_THEO_SAN_PHAM_(28_12_2026-28_12_2026).xlsx");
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
}
