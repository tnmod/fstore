use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use chrono::{Datelike, Duration, NaiveDate};
use thiserror::Error;
use umya_spreadsheet::helper::coordinate::{column_index_from_string, string_from_column_index};
use umya_spreadsheet::structs::{HorizontalAlignmentValues, PatternValues, VerticalAlignmentValues};
use umya_spreadsheet::Worksheet;
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

use crate::engine::normalize::normalize_code;
use crate::excel::reader::{parse_date_str, pick_month_number, strip_vi_diacritics};
use crate::models::{
    DiscrepancyLogInput, ExistingDatePolicy, ExportResult, ReconciliationRow,
    RolloverMonthPreview, RolloverMonthResult, SkuAlias, SystemTaskEntry,
};

// Synchronized ARGB palette (matches approved spec §5.4 & §5.5B)
const ARGB_MISSING_RED: &str = "FFFF0000";
const ARGB_SURPLUS_YELLOW: &str = "FFFFFF00";
const ARGB_OVERRIDE_ORANGE: &str = "FFF4B084"; // soft readable orange (#F4B084)
const ARGB_HEADER_DATE: &str = "FFFBE3D6";
const ARGB_HEADER_COL_INPUT: &str = "FFD86ECC";
const ARGB_HEADER_COL_DAY: &str = "FF83CBEB";
const ARGB_HEADER_COL_DIFF: &str = "FFD9D9D9";
const ARGB_HEADER_SUB: &str = "FFE6E6E6";

#[derive(Debug, Error)]
pub enum ExcelWriteError {
    #[error("File '{file_name}' đang được mở bởi Excel hoặc ứng dụng khác. Vui lòng đóng file và thử lại.")]
    FileLocked { file_name: String },
    #[error("Không được phép ghi đè trực tiếp lên file gốc '{0}'. Hãy chọn tên file output khác.")]
    RefuseOverwriteSource(String),
    #[error("Không tìm thấy sheet '{sheet}'. Trong Phase 1.0, vui lòng tạo/nhân bản sheet '{sheet}' trước trong Excel hoặc chọn xuất Chế độ B (báo cáo sạch).")]
    MonthSheetMissing { sheet: String },
    #[error("Không thể đọc file Excel nguồn: {0}")]
    ReadFailed(String),
    #[error("Không thể ghi file Excel đầu ra '{file_name}': {detail}")]
    WriteFailed { file_name: String, detail: String },
    #[error("Ngày đối chiếu không hợp lệ: {0}")]
    InvalidDate(String),
    #[error("Không thể tạo tháng mới: {0}")]
    RolloverFailed(String),
}

#[derive(Debug, Clone)]
pub struct ModeAExportRequest {
    pub source_path: PathBuf,
    pub output_path: PathBuf,
    pub sheet_name: String,
    pub reconcile_date: String, // YYYY-MM-DD
    pub prev_date_label: Option<String>,
    pub existing_date_policy: ExistingDatePolicy,
    pub write_note_lech: bool,
    pub allow_overwrite_source: bool,
    pub rows: Vec<ReconciliationRow>,
    pub discrepancy_logs: Vec<DiscrepancyLogInput>,
    pub aliases: Vec<SkuAlias>,
    pub prev_system_tasks: Vec<SystemTaskEntry>,
    pub current_system_tasks: Vec<SystemTaskEntry>,
    pub include_kitchen_loss_in_monthly_export: bool,
}

#[derive(Debug, Clone)]
pub struct ModeBExportRequest {
    pub output_path: PathBuf,
    pub store_name: String,
    pub reconcile_date: String, // YYYY-MM-DD
    pub prev_date_label: Option<String>,
    pub write_note_lech: bool,
    pub rows: Vec<ReconciliationRow>,
    pub discrepancy_logs: Vec<DiscrepancyLogInput>,
}

fn map_umya_write_error(path: &Path, err: impl std::fmt::Display) -> ExcelWriteError {
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("output.xlsx")
        .to_string();
    let msg = err.to_string();
    let low = msg.to_lowercase();
    if low.contains("os error 32")
        || low.contains("permission denied")
        || low.contains("sharing violation")
    {
        return ExcelWriteError::FileLocked { file_name };
    }
    ExcelWriteError::WriteFailed {
        file_name,
        detail: msg,
    }
}

fn map_write_io_error(path: &Path, err: &std::io::Error) -> ExcelWriteError {
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("output.xlsx")
        .to_string();
    if err.kind() == std::io::ErrorKind::PermissionDenied || err.raw_os_error() == Some(32) {
        return ExcelWriteError::FileLocked { file_name };
    }
    ExcelWriteError::WriteFailed {
        file_name,
        detail: err.to_string(),
    }
}

fn date_to_excel_serial(d: NaiveDate) -> f64 {
    let base = NaiveDate::from_ymd_opt(1899, 12, 30).unwrap();
    (d - base).num_days() as f64
}

fn parse_excel_serial_opt(serial: f64) -> Option<NaiveDate> {
    if !(30000.0..=80000.0).contains(&serial) {
        return None;
    }
    let base = NaiveDate::from_ymd_opt(1899, 12, 30)?;
    base.checked_add_signed(Duration::days((serial + 1e-6).floor() as i64))
}

fn parse_cell_coord(cell_ref: &str) -> Option<(u32, u32)> {
    let trimmed = cell_ref.trim().replace('$', "");
    let letters: String = trimmed.chars().take_while(|c| c.is_ascii_alphabetic()).collect();
    let digits: String = trimmed.chars().skip_while(|c| c.is_ascii_alphabetic()).collect();
    if letters.is_empty() || digits.is_empty() {
        return None;
    }
    let col = column_index_from_string(&letters);
    let row = digits.parse::<u32>().ok()?;
    (col >= 1 && row >= 1).then_some((col, row))
}

fn parse_merge_bounds(range: &str) -> Option<(u32, u32, u32, u32)> {
    let mut parts = range.split(':');
    let start = parse_cell_coord(parts.next()?)?;
    let end = parts.next().and_then(parse_cell_coord).unwrap_or(start);
    Some((
        start.0.min(end.0),
        start.1.min(end.1),
        start.0.max(end.0),
        start.1.max(end.1),
    ))
}

fn cell_has_content(ws: &Worksheet, col: u32, row: u32) -> bool {
    if !ws.value((col, row)).trim().is_empty() {
        return true;
    }
    ws.cell((col, row))
        .map(|c| !c.formula().trim().is_empty())
        .unwrap_or(false)
}

fn has_non_empty_trailing_content(ws: &Worksheet, from_col: u32, max_col: u32) -> bool {
    let max_row = ws.highest_row();
    for c in from_col..=max_col {
        for r in 1..=max_row {
            if cell_has_content(ws, c, r) {
                return true;
            }
        }
    }
    false
}

fn is_merge_range_empty(ws: &Worksheet, c1: u32, r1: u32, c2: u32, r2: u32) -> bool {
    for c in c1..=c2 {
        for r in r1..=r2 {
            if cell_has_content(ws, c, r) {
                return false;
            }
        }
    }
    true
}

fn prune_empty_merges_from_col(ws: &mut Worksheet, from_col: u32) {
    let keep: Vec<String> = ws
        .merge_cells()
        .iter()
        .filter_map(|m| {
            let rng = m.range();
            let keep_it = match parse_merge_bounds(&rng) {
                Some((c1, r1, c2, r2)) => !(c1 >= from_col && is_merge_range_empty(ws, c1, r1, c2, r2)),
                None => true,
            };
            keep_it.then_some(rng)
        })
        .collect();
    ws.merge_cells_mut().clear();
    for rng in keep {
        ws.add_merge_cells(rng);
    }
}

fn ensure_day_block_merges(ws: &mut Worksheet, start_col: u32) {
    let end_col = start_col + 5;
    let keep: Vec<String> = ws
        .merge_cells()
        .iter()
        .filter_map(|m| {
            let rng = m.range();
            let overlaps_header = match parse_merge_bounds(&rng) {
                Some((c1, r1, c2, r2)) => {
                    let row_ov = r1 <= 2 && r2 >= 1;
                    let col_ov = c1 <= end_col && c2 >= start_col;
                    row_ov && col_ov
                }
                None => false,
            };
            (!overlaps_header).then_some(rng)
        })
        .collect();
    ws.merge_cells_mut().clear();
    for rng in keep {
        ws.add_merge_cells(rng);
    }
    let c1 = string_from_column_index(start_col);
    let c2 = string_from_column_index(start_col + 1);
    let c6 = string_from_column_index(end_col);
    ws.add_merge_cells(format!("{c1}1:{c6}1"));
    ws.add_merge_cells(format!("{c2}2:{c6}2"));
}

fn clone_header_font(ws: &Worksheet, sample_col: Option<u32>, row: u32) -> (String, f64, bool) {
    if let Some(col) = sample_col {
        if let Some(f) = ws.cell((col, row)).and_then(|c| c.style().font()) {
            let name = f.name().trim();
            let size = f.size();
            if !name.is_empty() && size > 0.0 {
                return (name.to_string(), size, true);
            }
        }
    }
    ("Calibri".to_string(), 11.0, true)
}

fn ws_parse_date(ws: &Worksheet, col: u32, row: u32, fallback_year: i32) -> Option<NaiveDate> {
    let raw = ws.value((col, row));
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(num) = trimmed.parse::<f64>() {
        if let Some(d) = parse_excel_serial_opt(num) {
            return Some(d);
        }
    }
    parse_date_str(trimmed, Some(fallback_year))
}

fn set_solid_fill(ws: &mut Worksheet, coord: (u32, u32), argb: &str) {
    let fill = ws.style_mut(coord).fill_mut().pattern_fill_mut();
    fill.set_pattern_type(PatternValues::Solid);
    fill.foreground_color_mut().set_argb_str(argb);
}

fn clear_fill(ws: &mut Worksheet, coord: (u32, u32)) {
    let fill = ws.style_mut(coord).fill_mut().pattern_fill_mut();
    fill.set_pattern_type(PatternValues::None);
}

fn same_path_ci(a: &Path, b: &Path) -> bool {
    let norm = |p: &Path| {
        p.canonicalize()
            .unwrap_or_else(|_| p.to_path_buf())
            .to_string_lossy()
            .replace('/', "\\")
            .to_lowercase()
    };
    norm(a) == norm(b)
}

fn col_letters_of_cell(cell_ref: &str) -> &str {
    cell_ref.trim_end_matches(|c: char| c.is_ascii_digit())
}

fn set_center(ws: &mut Worksheet, coord: (u32, u32)) {
    let align = ws.style_mut(coord).alignment_mut();
    align.set_horizontal(HorizontalAlignmentValues::Center);
    align.set_vertical(VerticalAlignmentValues::Center);
    align.set_wrap_text(true);
}

/// Preserves `xl/externalLinks/*` (and corresponding `<externalReferences>`, rels, and content types)
/// from `src_xlsx` into `out_xlsx` because `umya-spreadsheet` omits them on round-trip.
/// Handles arbitrary XML attribute ordering in `workbook.xml.rels`.
pub fn preserve_external_links(src_xlsx: &Path, out_xlsx: &Path) -> Result<(), ExcelWriteError> {
    let src_file = File::open(src_xlsx).map_err(|e| map_write_io_error(src_xlsx, &e))?;
    let mut src_zip = ZipArchive::new(src_file).map_err(|e| ExcelWriteError::ReadFailed(e.to_string()))?;

    let mut ext_files: Vec<(String, Vec<u8>)> = Vec::new();
    for i in 0..src_zip.len() {
        let mut entry = src_zip
            .by_index(i)
            .map_err(|e| ExcelWriteError::ReadFailed(e.to_string()))?;
        let name = entry.name().to_string();
        if name.starts_with("xl/externalLinks/") {
            let mut buf = Vec::new();
            entry
                .read_to_end(&mut buf)
                .map_err(|e| ExcelWriteError::ReadFailed(e.to_string()))?;
            ext_files.push((name, buf));
        }
    }
    if ext_files.is_empty() {
        return Ok(());
    }

    let src_wb_xml = {
        let mut s = String::new();
        src_zip
            .by_name("xl/workbook.xml")
            .map_err(|e| ExcelWriteError::ReadFailed(e.to_string()))?
            .read_to_string(&mut s)
            .map_err(|e| ExcelWriteError::ReadFailed(e.to_string()))?;
        s
    };
    let src_rels_xml = {
        let mut s = String::new();
        src_zip
            .by_name("xl/_rels/workbook.xml.rels")
            .map_err(|e| ExcelWriteError::ReadFailed(e.to_string()))?
            .read_to_string(&mut s)
            .map_err(|e| ExcelWriteError::ReadFailed(e.to_string()))?;
        s
    };

    let mut ordered_targets: Vec<String> = Vec::new();
    if let (Some(start), Some(end)) = (
        src_wb_xml.find("<externalReferences>"),
        src_wb_xml.find("</externalReferences>"),
    ) {
        let mut rest = &src_wb_xml[start..end];
        while let Some(pos) = rest.find("r:id=\"") {
            let after = &rest[pos + 6..];
            if let Some(q) = after.find('"') {
                let rid = &after[..q];
                let needle = format!("Id=\"{rid}\"");
                if let Some(rpos) = src_rels_xml.find(&needle) {
                    let tag_start = src_rels_xml[..rpos].rfind('<').unwrap_or(0);
                    let tag_end = src_rels_xml[rpos..].find('>').unwrap_or(0) + rpos;
                    let tag = &src_rels_xml[tag_start..=tag_end];
                    if let Some(tpos) = tag.find("Target=\"") {
                        let t_after = &tag[tpos + 8..];
                        if let Some(tq) = t_after.find('"') {
                            let norm_target = t_after[..tq]
                                .trim_start_matches('/')
                                .trim_start_matches("xl/")
                                .to_string();
                            ordered_targets.push(norm_target);
                        }
                    }
                }
                rest = &after[q + 1..];
            } else {
                break;
            }
        }
    }
    if ordered_targets.is_empty() {
        return Ok(());
    }

    let tmp_path = out_xlsx.with_extension("fstore_tmp.xlsx");
    let result: Result<(), ExcelWriteError> = (|| {
        let out_file = File::open(out_xlsx).map_err(|e| map_write_io_error(out_xlsx, &e))?;
        let mut out_in = ZipArchive::new(out_file)
            .map_err(|e| ExcelWriteError::ReadFailed(e.to_string()))?;
        let tmp_file = File::create(&tmp_path).map_err(|e| map_write_io_error(&tmp_path, &e))?;
        let mut out_writer = ZipWriter::new(tmp_file);

        let out_rels_orig = {
            let mut s = String::new();
            out_in
                .by_name("xl/_rels/workbook.xml.rels")
                .map_err(|e| ExcelWriteError::ReadFailed(e.to_string()))?
                .read_to_string(&mut s)
                .map_err(|e| ExcelWriteError::ReadFailed(e.to_string()))?;
            s
        };
        let mut max_rid: u32 = 0;
        let mut scan = out_rels_orig.as_str();
        while let Some(pos) = scan.find("Id=\"rId") {
            let after = &scan[pos + 7..];
            if let Some(q) = after.find('"') {
                if let Ok(n) = after[..q].parse::<u32>() {
                    max_rid = max_rid.max(n);
                }
                scan = &after[q + 1..];
            } else {
                break;
            }
        }

        let new_rids: Vec<(String, String)> = ordered_targets
            .iter()
            .map(|target| {
                max_rid += 1;
                (format!("rId{max_rid}"), target.clone())
            })
            .collect();

        let write_err = |e: zip::result::ZipError| ExcelWriteError::WriteFailed {
            file_name: out_xlsx
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("output.xlsx")
                .to_string(),
            detail: e.to_string(),
        };

        let mut written_names = std::collections::HashSet::new();
        for i in 0..out_in.len() {
            let mut entry = out_in.by_index(i).map_err(write_err)?;
            let name = entry.name().to_string();
            let opts = SimpleFileOptions::default().compression_method(entry.compression());
            let mut data = Vec::new();
            entry
                .read_to_end(&mut data)
                .map_err(|e| map_write_io_error(out_xlsx, &e))?;
            written_names.insert(name.clone());

            if name == "xl/_rels/workbook.xml.rels" {
                let mut xml = String::from_utf8(data).unwrap_or_default();
                let additions: String = new_rids
                    .iter()
                    .map(|(rid, target)| {
                        format!(
                            "<Relationship Id=\"{rid}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLink\" Target=\"{target}\"/>"
                        )
                    })
                    .collect();
                xml = xml.replace("</Relationships>", &format!("{additions}</Relationships>"));
                out_writer.start_file(&name, opts).map_err(write_err)?;
                out_writer
                    .write_all(xml.as_bytes())
                    .map_err(|e| map_write_io_error(out_xlsx, &e))?;
            } else if name == "xl/workbook.xml" {
                let mut xml = String::from_utf8(data).unwrap_or_default();
                if !xml.contains("<externalReferences>") {
                    let refs: String = new_rids
                        .iter()
                        .map(|(rid, _)| format!("<externalReference r:id=\"{rid}\"/>"))
                        .collect();
                    xml = xml.replace(
                        "</sheets>",
                        &format!("</sheets><externalReferences>{refs}</externalReferences>"),
                    );
                }
                out_writer.start_file(&name, opts).map_err(write_err)?;
                out_writer
                    .write_all(xml.as_bytes())
                    .map_err(|e| map_write_io_error(out_xlsx, &e))?;
            } else if name == "[Content_Types].xml" {
                let mut xml = String::from_utf8(data).unwrap_or_default();
                let mut overrides = String::new();
                for (_, target) in &new_rids {
                    let part = if target.starts_with('/') {
                        target.clone()
                    } else if target.starts_with("xl/") {
                        format!("/{target}")
                    } else {
                        format!("/xl/{target}")
                    };
                    if !xml.contains(&part) {
                        overrides.push_str(&format!(
                            "<Override PartName=\"{part}\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.externalLink+xml\"/>"
                        ));
                    }
                }
                xml = xml.replace("</Types>", &format!("{overrides}</Types>"));
                out_writer.start_file(&name, opts).map_err(write_err)?;
                out_writer
                    .write_all(xml.as_bytes())
                    .map_err(|e| map_write_io_error(out_xlsx, &e))?;
            } else {
                out_writer.start_file(&name, opts).map_err(write_err)?;
                out_writer
                    .write_all(&data)
                    .map_err(|e| map_write_io_error(out_xlsx, &e))?;
            }
        }

        let def_opts = SimpleFileOptions::default();
        for (name, data) in ext_files {
            if written_names.contains(&name) {
                continue;
            }
            out_writer.start_file(&name, def_opts).map_err(write_err)?;
            out_writer
                .write_all(&data)
                .map_err(|e| map_write_io_error(out_xlsx, &e))?;
        }
        out_writer.finish().map_err(write_err)?;
        Ok(())
    })();

    if let Err(e) = result {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(e);
    }

    if let Err(e) = std::fs::rename(&tmp_path, out_xlsx) {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(map_write_io_error(out_xlsx, &e));
    }
    Ok(())
}

fn write_day_block_headers(
    ws: &mut Worksheet,
    start_col: u32,
    rec_date: NaiveDate,
    prev_date: NaiveDate,
    add_merges: bool,
) {
    let prev_sample_base = (start_col >= 16).then(|| start_col - 6);
    let (r1_name, r1_size, r1_bold) = clone_header_font(ws, prev_sample_base, 1);

    ws.cell_mut((start_col, 1))
        .set_value(rec_date.format("%d/%m/%Y").to_string());
    set_solid_fill(ws, (start_col, 1), ARGB_MISSING_RED);
    {
        let f = ws.style_mut((start_col, 1)).font_mut();
        f.set_name(&r1_name);
        f.set_size(r1_size);
        f.set_bold(r1_bold);
    }
    set_center(ws, (start_col, 1));

    ws.cell_mut((start_col, 2))
        .set_value_number(date_to_excel_serial(prev_date));
    ws.style_mut((start_col, 2))
        .number_format_mut()
        .set_format_code("d-mmm");
    set_solid_fill(ws, (start_col, 2), ARGB_HEADER_DATE);
    set_center(ws, (start_col, 2));

    ws.cell_mut((start_col + 1, 2))
        .set_value_number(date_to_excel_serial(rec_date));
    ws.style_mut((start_col + 1, 2))
        .number_format_mut()
        .set_format_code("d-mmm");
    set_solid_fill(ws, (start_col + 1, 2), ARGB_HEADER_DATE);
    set_center(ws, (start_col + 1, 2));

    if add_merges {
        ensure_day_block_merges(ws, start_col);
    }

    let titles = [
        ("SỐ LƯỢNG TỒN NGÀY HÔM TRƯỚC", ARGB_HEADER_COL_INPUT),
        ("TỔNG HỢP NHẬP", ARGB_HEADER_COL_INPUT),
        ("SỐ LƯỢNG BÁN ", ARGB_HEADER_COL_DAY),
        ("SỐ LƯỢNG XUẤT HỦY", ARGB_HEADER_COL_DAY),
        ("SỐ LƯỢNG TỒN CUỐI NGÀY", ARGB_HEADER_COL_DAY),
        ("CHÊNH LỆCH", ARGB_HEADER_COL_DIFF),
    ];
    for (idx, (title, color)) in titles.iter().enumerate() {
        let col = start_col + idx as u32;
        let sample_col = prev_sample_base.map(|b| b + idx as u32);
        let (r3_name, r3_size, r3_bold) = clone_header_font(ws, sample_col, 3);
        let (r4_name, r4_size, r4_bold) = clone_header_font(ws, sample_col, 4);

        ws.cell_mut((col, 3)).set_value(*title);
        set_solid_fill(ws, (col, 3), color);
        {
            let f = ws.style_mut((col, 3)).font_mut();
            f.set_name(&r3_name);
            f.set_size(r3_size);
            f.set_bold(r3_bold);
        }
        set_center(ws, (col, 3));

        ws.cell_mut((col, 4)).set_value("quantity");
        set_solid_fill(ws, (col, 4), if idx == 5 { ARGB_HEADER_SUB } else { color });
        {
            let f = ws.style_mut((col, 4)).font_mut();
            f.set_name(&r4_name);
            f.set_size(r4_size);
            f.set_bold(r4_bold);
        }
        set_center(ws, (col, 4));
    }
}

fn write_row_values(ws: &mut Worksheet, start_col: u32, row_idx: u32, row: &ReconciliationRow) {
    let c1 = string_from_column_index(start_col);
    let c2 = string_from_column_index(start_col + 1);
    let c3 = string_from_column_index(start_col + 2);
    let c4 = string_from_column_index(start_col + 3);
    let c5 = string_from_column_index(start_col + 4);

    ws.cell_mut((start_col, row_idx))
        .set_value_number(row.prev_stock_final);
    ws.cell_mut((start_col + 1, row_idx))
        .set_value_number(row.nhap_final);
    ws.cell_mut((start_col + 2, row_idx))
        .set_value_number(row.ban_final);
    ws.cell_mut((start_col + 3, row_idx))
        .set_value_number(row.xuat_huy_final);
    ws.cell_mut((start_col + 4, row_idx))
        .set_value_number(row.closing_final);

    let formula = format!("{c1}{row_idx}+{c2}{row_idx}-{c3}{row_idx}-{c4}{row_idx}-{c5}{row_idx}");
    let clean_diff = if row.diff.abs() < 1e-9 {
        0.0
    } else {
        (row.diff * 1e6).round() / 1e6
    };
    ws.cell_mut((start_col + 5, row_idx))
        .set_formula(formula)
        .set_formula_result_number(clean_diff);

    // Highlight overridden cells in soft readable orange #F4B084 (ARGB FFF4B084);
    // explicitly reset fill when overwriting a cell that is no longer overridden.
    let ov_map = [
        ("prevStock", start_col),
        ("nhap", start_col + 1),
        ("ban", start_col + 2),
        ("xuatHuy", start_col + 3),
        ("closingStock", start_col + 4),
    ];
    for (field, col) in ov_map {
        if row.overridden_fields.iter().any(|f| f == field) {
            set_solid_fill(ws, (col, row_idx), ARGB_OVERRIDE_ORANGE);
        } else {
            clear_fill(ws, (col, row_idx));
        }
    }

    // Highlight discrepancy cell; reset fill when diff == 0
    if row.diff > 1e-6 {
        set_solid_fill(ws, (start_col + 5, row_idx), ARGB_MISSING_RED);
    } else if row.diff < -1e-6 {
        set_solid_fill(ws, (start_col + 5, row_idx), ARGB_SURPLUS_YELLOW);
    } else {
        clear_fill(ws, (start_col + 5, row_idx));
    }
}

fn fmt_audit_num(v: f64) -> String {
    let r = (v * 1000.0).round() / 1000.0;
    let r = if r == 0.0 { 0.0 } else { r };
    if (r - r.round()).abs() < 1e-6 {
        format!("{}", r.round() as i64)
    } else {
        format!("{r}")
    }
}

fn format_mode_b_audit_note(row: &ReconciliationRow) -> Option<String> {
    let mut parts: Vec<String> = Vec::new();
    if !row.overridden_fields.is_empty() {
        let mut field_changes: Vec<String> = Vec::new();
        for (key, label, raw, final_v) in [
            ("prevStock", "Tồn đầu", row.prev_stock_raw, row.prev_stock_final),
            ("nhap", "Nhập", row.nhap_raw, row.nhap_final),
            ("ban", "Bán", row.ban_raw, row.ban_final),
            ("xuatHuy", "Xuất hủy", row.xuat_huy_raw, row.xuat_huy_final),
            ("closingStock", "Tồn cuối", row.closing_raw, row.closing_final),
        ] {
            if row.overridden_fields.iter().any(|f| f == key) {
                field_changes.push(format!(
                    "{label} {} → {}",
                    fmt_audit_num(raw),
                    fmt_audit_num(final_v)
                ));
            }
        }
        let reason = row
            .override_reason
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("(chưa ghi lý do)");
        if field_changes.is_empty() {
            parts.push(format!("Sửa tay | Lý do: {reason}"));
        } else {
            parts.push(format!("Sửa tay: {} | Lý do: {reason}", field_changes.join("; ")));
        }
    }
    if row.xuat_huy_kitchen_raw > 1e-6 {
        let codes: Vec<String> = row
            .kitchen_loss_breakdown
            .iter()
            .map(|k| k.voucher_code.clone())
            .collect();
        if codes.is_empty() {
            parts.push(format!("Hủy bếp: -{}", fmt_audit_num(row.xuat_huy_kitchen_raw)));
        } else {
            parts.push(format!(
                "Hủy bếp: -{} ({})",
                fmt_audit_num(row.xuat_huy_kitchen_raw),
                codes.join(", ")
            ));
        }
    }
    (!parts.is_empty()).then(|| parts.join(" · "))
}

fn format_note_lech_text(log: Option<&DiscrepancyLogInput>) -> String {
    let Some(l) = log else {
        return "chưa ghi chú".to_string();
    };
    let reason = l.reason_type.trim();
    let note = l.note.trim();
    let has_meaningful_reason = !reason.is_empty() && reason != "Chưa rõ lý do";
    let mut text = match (has_meaningful_reason, !note.is_empty()) {
        (true, true) => {
            if note.to_lowercase().starts_with(&reason.to_lowercase()) {
                note.to_string()
            } else {
                format!("{reason}: {note}")
            }
        }
        (true, false) => reason.to_string(),
        (false, true) => note.to_string(),
        (false, false) => {
            if !reason.is_empty() {
                reason.to_string()
            } else {
                "chưa ghi chú".to_string()
            }
        }
    };
    if let Some(pair) = l
        .paired_item_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if !text.contains(pair) {
            text.push_str(&format!(" (↔ {pair})"));
        }
    }
    text
}

fn write_note_lech_flat(
    book: &mut umya_spreadsheet::Workbook,
    note_sheet_name: &str,
    rec_date: NaiveDate,
    rows: &[ReconciliationRow],
    logs: &[DiscrepancyLogInput],
) -> usize {
    let date_disp = rec_date.format("%d/%m/%Y").to_string();
    let discrepancies: Vec<&ReconciliationRow> =
        rows.iter().filter(|r| r.diff.abs() > 1e-6).collect();
    let sheet_exists = book.sheet_by_name(note_sheet_name).is_ok();
    if discrepancies.is_empty() && !sheet_exists {
        return 0;
    }

    if !sheet_exists {
        let ws = book.new_sheet(note_sheet_name).expect("create note sheet");
        ws.cell_mut((1, 1)).set_value("BẢNG LỆCH SỐ DAILY");
        ws.add_merge_cells("A1:E1");
        for (col, title, width) in [
            (1, "NGÀY", 14.0),
            (2, "TÊN", 36.0),
            (3, "SỐ LƯỢNG", 13.0),
            (4, "NOTE", 42.0),
            (5, "TRẠNG THÁI", 16.0),
        ] {
            ws.cell_mut((col, 2)).set_value(title);
            ws.style_mut((col, 2)).font_mut().set_bold(true);
            set_solid_fill(ws, (col, 2), ARGB_SURPLUS_YELLOW);
            ws.column_dimension_mut(&string_from_column_index(col))
                .set_width(width);
        }
    }

    let ws = book.sheet_by_name_mut(note_sheet_name).unwrap();
    let highest_row = ws.highest_row();

    // Clear ONLY previous flat unmerged rows in A:E matching this exact date string (never touch G:I / H:I!)
    let mut is_merged_col_a = std::collections::HashSet::new();
    let mut max_merged_a_row: u32 = 2;
    for m in ws.merge_cells() {
        let rng = m.range();
        let parts: Vec<&str> = rng.split(':').collect();
        if parts.len() == 2 {
            let c1 = col_letters_of_cell(parts[0]);
            let c2 = col_letters_of_cell(parts[1]);
            // Exact check for column A (avoid false hits on AA, AB, GA, GB, ...)
            if c1 == "A" || c2 == "A" {
                let r1: u32 = parts[0].chars().filter(|c| c.is_ascii_digit()).collect::<String>().parse().unwrap_or(0);
                let r2: u32 = parts[1].chars().filter(|c| c.is_ascii_digit()).collect::<String>().parse().unwrap_or(0);
                for rr in r1..=r2 {
                    is_merged_col_a.insert(rr);
                    if rr > max_merged_a_row {
                        max_merged_a_row = rr;
                    }
                }
            }
        }
    }
    for r in 3..=highest_row {
        if !is_merged_col_a.contains(&r) {
            let cell_date = ws.value((1, r));
            let matches_date = ws_parse_date(ws, 1, r, rec_date.year()) == Some(rec_date)
                || cell_date.trim() == date_disp;
            if matches_date {
                for col in 1..=5 {
                    ws.cell_mut((col, r)).set_value("");
                }
                clear_fill(ws, (3, r));
            }
        }
    }

    // Compact remaining non-empty unmerged flat rows in A:E strictly below the highest merged col-A row
    // so overwriting/resolving an earlier date never leaves blank gap holes.
    let compact_start = max_merged_a_row + 1;
    let mut kept_rows: Vec<[String; 5]> = Vec::new();
    for r in compact_start..=highest_row {
        if is_merged_col_a.contains(&r) {
            continue;
        }
        let vals = [
            ws.value((1, r)),
            ws.value((2, r)),
            ws.value((3, r)),
            ws.value((4, r)),
            ws.value((5, r)),
        ];
        if vals.iter().any(|v| !v.trim().is_empty()) {
            kept_rows.push(vals);
        }
    }
    for r in compact_start..=highest_row {
        if is_merged_col_a.contains(&r) {
            continue;
        }
        for col in 1..=5 {
            ws.cell_mut((col, r)).set_value("");
        }
        clear_fill(ws, (3, r));
    }
    for (idx, vals) in kept_rows.iter().enumerate() {
        let dst = compact_start + idx as u32;
        ws.cell_mut((1, dst)).set_value(&vals[0]);
        ws.cell_mut((2, dst)).set_value(&vals[1]);
        if let Ok(num) = vals[2].trim().parse::<f64>() {
            ws.cell_mut((3, dst)).set_value_number(num);
            if num > 1e-6 {
                set_solid_fill(ws, (3, dst), ARGB_MISSING_RED);
            } else if num < -1e-6 {
                set_solid_fill(ws, (3, dst), ARGB_SURPLUS_YELLOW);
            }
        } else {
            ws.cell_mut((3, dst)).set_value(&vals[2]);
        }
        ws.cell_mut((4, dst)).set_value(&vals[3]);
        ws.cell_mut((5, dst)).set_value(&vals[4]);
    }

    if discrepancies.is_empty() {
        return 0;
    }

    // Find last non-empty row in A:E strictly below any merged col-A header/block
    // so new flat rows never collide with header merges like A3:A7 on rolled sheets.
    let mut last_ae_row: u32 = max_merged_a_row;
    for r in (max_merged_a_row + 1)..=ws.highest_row() {
        let has_ae = (1..=5).any(|col| !ws.value((col, r)).trim().is_empty());
        if has_ae {
            last_ae_row = r;
        }
    }

    let mut written = 0usize;
    let mut target_row = last_ae_row + 1;
    for row in discrepancies {
        let log = logs
            .iter()
            .find(|l| normalize_code(&l.item_id) == row.item_id);
        let note_text = format_note_lech_text(log);
        let status = log
            .and_then(|l| l.resolution_status.as_deref())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("chưa xử lý");

        let clean_diff = if row.diff.abs() < 1e-9 {
            0.0
        } else {
            (row.diff * 1e6).round() / 1e6
        };
        ws.cell_mut((1, target_row)).set_value(&date_disp);
        ws.cell_mut((2, target_row)).set_value(&row.item_name);
        ws.cell_mut((3, target_row)).set_value_number(clean_diff);
        set_solid_fill(
            ws,
            (3, target_row),
            if clean_diff > 0.0 {
                ARGB_MISSING_RED
            } else {
                ARGB_SURPLUS_YELLOW
            },
        );
        ws.cell_mut((4, target_row)).set_value(note_text);
        ws.cell_mut((5, target_row)).set_value(status);

        target_row += 1;
        written += 1;
    }

    written
}

pub fn export_mode_a_append(req: &ModeAExportRequest) -> Result<ExportResult, ExcelWriteError> {
    let rec_date = NaiveDate::parse_from_str(&req.reconcile_date, "%Y-%m-%d")
        .map_err(|_| ExcelWriteError::InvalidDate(req.reconcile_date.clone()))?;
    let prev_date = req
        .prev_date_label
        .as_deref()
        .and_then(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok())
        .unwrap_or_else(|| rec_date - Duration::days(1));

    if !req.allow_overwrite_source && same_path_ci(&req.source_path, &req.output_path) {
        return Err(ExcelWriteError::RefuseOverwriteSource(
            req.source_path.display().to_string(),
        ));
    }

    // Verify source is readable / not locked
    if let Err(err) = File::open(&req.source_path) {
        return Err(map_write_io_error(&req.source_path, &err));
    }
    // Verify output parent exists and is writable (catch locked destination early)
    if let Some(parent) = req.output_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| map_write_io_error(&req.output_path, &e))?;
    }
    if req.output_path.exists() {
        if let Err(err) = std::fs::OpenOptions::new().write(true).open(&req.output_path) {
            return Err(map_write_io_error(&req.output_path, &err));
        }
    }

    let mut book = umya_spreadsheet::reader::xlsx::read(&req.source_path)
        .map_err(|e| ExcelWriteError::ReadFailed(e.to_string()))?;

    let (written_col_range, new_master_rows_added) = {
        let ws = book
            .sheet_by_name_mut(&req.sheet_name)
            .map_err(|_| ExcelWriteError::MonthSheetMissing {
                sheet: req.sheet_name.clone(),
            })?;

        let max_col = ws.highest_column();
        let mut last_day_end_col: u32 = 9;
        let mut matching_existing_start: Option<u32> = None;

        let mut c: u32 = 10;
        while c + 5 <= max_col {
            let h1 = ws.value((c, 3)).to_uppercase();
            let h6 = ws.value((c + 5, 3)).to_uppercase();
            if (h1.contains("TỒN") || h1.contains("TON"))
                && (h6.contains("CHÊNH") || h6.contains("CHENH") || h6.contains("LỆCH"))
            {
                // Date priority: Row 2 col+1 first, Row 1 col+0 fallback
                let block_date = ws_parse_date(ws, c + 1, 2, rec_date.year())
                    .or_else(|| ws_parse_date(ws, c, 1, rec_date.year()));
                if block_date == Some(rec_date) {
                    matching_existing_start = Some(c);
                }
                last_day_end_col = c + 5;
                c += 6;
            } else {
                break;
            }
        }

        let (start_col, add_merges) =
            if let (Some(existing), ExistingDatePolicy::Overwrite) =
                (matching_existing_start, req.existing_date_policy)
            {
                // Never shift/insert columns on overwrite; prune any stray completely empty merges
                // strictly beyond the rightmost real day block (real note columns like GB are kept).
                prune_empty_merges_from_col(ws, last_day_end_col + 1);
                (existing, true)
            } else {
                let target_start = last_day_end_col + 1;
                if max_col >= target_start
                    && has_non_empty_trailing_content(ws, target_start, max_col)
                {
                    let start_letter = string_from_column_index(target_start);
                    ws.insert_new_column(&start_letter, 6);
                } else {
                    // Cleared template (e.g. user pressed Delete on FV:GA leaving empty merges/styles):
                    // drop those empty trailing merges instead of shifting them to GB1:GG1!
                    prune_empty_merges_from_col(ws, target_start);
                }
                (target_start, true)
            };

        // Map existing Master item codes -> row index
        let mut existing_rows: std::collections::HashMap<String, u32> =
            std::collections::HashMap::new();
        let mut last_master_row: u32 = 4;
        for r in 5..=ws.highest_row() {
            let code = normalize_code(&ws.value((1, r)));
            if !code.is_empty() && code != "-" {
                existing_rows.entry(code).or_insert(r);
                last_master_row = r;
            }
        }

        // Write headers
        write_day_block_headers(ws, start_col, rec_date, prev_date, add_merges);

        // Write rows (append any new V3 Master rows at bottom)
        let mut added_count = 0usize;
        for row in &req.rows {
            let code = normalize_code(&row.item_id);
            let target_row = if let Some(&r) = existing_rows.get(&code) {
                r
            } else {
                last_master_row += 1;
                let r = last_master_row;
                ws.cell_mut((1, r)).set_value(&code);
                ws.cell_mut((2, r)).set_value(&row.item_name);
                ws.cell_mut((3, r)).set_value(&row.unit_id);
                existing_rows.insert(code, r);
                added_count += 1;
                r
            };
            write_row_values(ws, start_col, target_row, row);
        }

        let range_label = format!(
            "{}:{}",
            string_from_column_index(start_col),
            string_from_column_index(start_col + 5)
        );
        (range_label, added_count)
    };

    let note_rows_written = if req.write_note_lech {
        let month_num = rec_date.month();
        let note_sheet = format!("NOTE LỆCH THÁNG {month_num}");
        write_note_lech_flat(&mut book, &note_sheet, rec_date, &req.rows, &req.discrepancy_logs)
    } else {
        0
    };

    // Phase 2: Automatic NHIỆM VỤ HỆ THỐNG (H:P) sync on NOTE LỆCH THÁNG {m}
    let system_tasks_written = if req.write_note_lech {
        let note_sheet = find_note_lech_sheet_name(&book, rec_date.month())
            .unwrap_or_else(|| format!("NOTE LỆCH THÁNG {}", rec_date.month()));
        sync_system_tasks_hp(
            &mut book,
            &note_sheet,
            &req.prev_system_tasks,
            &req.current_system_tasks,
        )
    } else {
        0
    };

    // Phase 1: Automatic Kitchen Loss Matrix Sync (HỦY BÁNH BẾP T{m})
    let (
        kitchen_loss_sheet_name,
        kitchen_loss_rows_written,
        kitchen_loss_new_rows_added,
        monthly_kitchen_totals,
    ) = sync_kitchen_loss_matrix(&mut book, rec_date, &req.rows, &req.aliases);

    // Phase 3: Automatic Monthly Summary Block (D:I) & Header Hygiene on THÁNG {m}
    let monthly_summary_rows_updated = refresh_monthly_summary_di(
        &mut book,
        &req.sheet_name,
        rec_date,
        req.include_kitchen_loss_in_monthly_export,
        &monthly_kitchen_totals,
    );

    // Write umya output to a staging file so `req.source_path` stays completely untouched
    // even when `allow_overwrite_source == true` and `source_path == output_path`.
    let stage_path = req.output_path.with_extension("fstore_stage.xlsx");
    if let Err(e) = umya_spreadsheet::writer::xlsx::write(&book, &stage_path) {
        let _ = std::fs::remove_file(&stage_path);
        return Err(map_umya_write_error(&req.output_path, e));
    }

    // MANDATORY: preserve xl/externalLinks/* omitted by umya-spreadsheet on round-trip
    if let Err(e) = preserve_external_links(&req.source_path, &stage_path) {
        let _ = std::fs::remove_file(&stage_path);
        return Err(e);
    }

    if let Err(e) = std::fs::rename(&stage_path, &req.output_path) {
        let _ = std::fs::remove_file(&stage_path);
        return Err(map_write_io_error(&req.output_path, &e));
    }

    Ok(ExportResult {
        session_id: None,
        output_path: req.output_path.to_string_lossy().to_string(),
        sheet_name: req.sheet_name.clone(),
        written_col_range,
        note_rows_written,
        new_master_rows_added,
        kitchen_loss_sheet_name,
        kitchen_loss_rows_written,
        kitchen_loss_new_rows_added,
        system_tasks_written,
        monthly_summary_rows_updated,
        warnings: Vec::new(),
    })
}

// =============================================================================
// Phase 1, 2, 3 & 4 Helpers
// =============================================================================

fn fold_upper_ascii(s: &str) -> String {
    strip_vi_diacritics(&s.trim().to_lowercase()).to_uppercase()
}

fn round6_w(val: f64) -> f64 {
    let r = (val * 1e6).round() / 1e6;
    if r == 0.0 {
        0.0
    } else {
        r
    }
}

fn extract_trailing_month_num(folded: &str) -> Option<u32> {
    let bytes = folded.as_bytes();
    let mut i = bytes.len();
    while i > 0 && !bytes[i - 1].is_ascii_digit() {
        i -= 1;
    }
    let end = i;
    while i > 0 && bytes[i - 1].is_ascii_digit() {
        i -= 1;
    }
    if i == end {
        return None;
    }
    let m = folded[i..end].parse::<u32>().ok()?;
    (1..=12).contains(&m).then_some(m)
}

fn sheet_names_of(book: &umya_spreadsheet::Workbook) -> Vec<String> {
    (0..book.sheet_count())
        .filter_map(|i| book.sheet(i).ok().map(|s| s.name().to_string()))
        .collect()
}

pub fn find_kitchen_loss_sheet_name(
    book: &umya_spreadsheet::Workbook,
    month: u32,
) -> Option<String> {
    for name in sheet_names_of(book) {
        let folded = fold_upper_ascii(&name);
        if folded.contains("HUY") && folded.contains("BEP") {
            if extract_trailing_month_num(&folded) == Some(month) {
                return Some(name);
            }
        }
    }
    None
}

pub fn find_note_lech_sheet_name(
    book: &umya_spreadsheet::Workbook,
    month: u32,
) -> Option<String> {
    for name in sheet_names_of(book) {
        let folded = fold_upper_ascii(&name);
        if folded.contains("NOTE") && folded.contains("LECH") {
            if extract_trailing_month_num(&folded) == Some(month) {
                return Some(name);
            }
        }
    }
    None
}

fn resolve_kitchen_canonical(
    code: &str,
    aliases: &[SkuAlias],
    existing_rows: &std::collections::HashMap<String, u32>,
) -> String {
    let norm = normalize_code(code);
    if existing_rows.contains_key(&norm) {
        return norm;
    }
    for a in aliases {
        if normalize_code(&a.source_code) == norm {
            let scope = a.applies_to.trim().to_uppercase();
            if scope == "ALL" || scope == "XUAT" || scope == "KITCHEN_LOSS" {
                let target = normalize_code(&a.target_item_id);
                if target != norm {
                    return target;
                }
            }
        }
    }
    norm
}

fn parse_cell_num(ws: &Worksheet, coord: (u32, u32)) -> f64 {
    let raw = ws.value(coord);
    let trimmed = raw.trim().replace(',', ".");
    trimmed.parse::<f64>().unwrap_or(0.0)
}

/// Phase 1: Sync daily kitchen-loss quantities into `HỦY BÁNH BẾP T{m}`.
/// Returns `(sheet_name_opt, rows_written, new_rows_added, monthly_totals_by_sku)`.
pub fn sync_kitchen_loss_matrix(
    book: &mut umya_spreadsheet::Workbook,
    rec_date: NaiveDate,
    rows: &[ReconciliationRow],
    aliases: &[SkuAlias],
) -> (Option<String>, usize, usize, std::collections::HashMap<String, f64>) {
    let Some(sheet_name) = find_kitchen_loss_sheet_name(book, rec_date.month()) else {
        return (None, 0, 0, std::collections::HashMap::new());
    };
    let day_num = rec_date.day();
    let day_col = 2 + day_num; // day 1 -> C (3), day 23 -> Y (25), day 25 -> AA (27), day 31 -> AG (33)

    let ws = book.sheet_by_name_mut(&sheet_name).unwrap();
    let mut existing_rows: std::collections::HashMap<String, u32> =
        std::collections::HashMap::new();
    let mut last_sku_row: u32 = 1;
    let highest_row = ws.highest_row();
    for r in 2..=highest_row {
        let code = normalize_code(&ws.value((1, r)));
        if !code.is_empty() && code != "-" {
            existing_rows.entry(code).or_insert(r);
            last_sku_row = r;
        }
    }

    // 1. Overwrite idempotency: clear all existing SKU values in day `d`'s column first.
    if last_sku_row >= 2 {
        for r in 2..=last_sku_row {
            if existing_rows.values().any(|&er| er == r) {
                ws.cell_mut((day_col, r)).set_value("");
            }
        }
    }

    // 2. Aggregate kitchen-loss quantities by canonical SKU (alias resolution first).
    let mut aggregated: std::collections::BTreeMap<String, (String, f64)> =
        std::collections::BTreeMap::new();
    for row in rows {
        if row.xuat_huy_kitchen_raw > 1e-6 {
            let canonical = resolve_kitchen_canonical(&row.item_id, aliases, &existing_rows);
            let entry = aggregated
                .entry(canonical.clone())
                .or_insert_with(|| (row.item_name.clone(), 0.0));
            entry.1 = round6_w(entry.1 + row.xuat_huy_kitchen_raw);
        }
    }

    // 3. Write day quantities & append unseen kitchen-loss SKUs cleanly at bottom.
    let mut rows_written = 0usize;
    let mut new_rows_added = 0usize;
    for (code, (name, qty)) in &aggregated {
        if *qty <= 1e-6 {
            continue;
        }
        let target_row = if let Some(&r) = existing_rows.get(code) {
            r
        } else {
            let prev_row = last_sku_row;
            last_sku_row += 1;
            let r = last_sku_row;
            if prev_row >= 2 {
                for col in 1..=34u32 {
                    if let Some(style) = ws.cell((col, prev_row)).map(|c| c.style().clone()) {
                        ws.cell_mut((col, r)).set_style(style);
                    }
                }
                if let Some(h) = ws.row_dimension(prev_row).map(|d| d.height()) {
                    if h > 0.0 {
                        ws.row_dimension_mut(r).set_height(h);
                    }
                }
            }
            ws.cell_mut((1, r)).set_value(code);
            ws.cell_mut((2, r)).set_value(name);
            existing_rows.insert(code.clone(), r);
            new_rows_added += 1;
            r
        };
        ws.cell_mut((day_col, target_row)).set_value_number(*qty);
        rows_written += 1;
    }

    // 4. Formula hygiene on column AH (34) for every SKU row: =SUM(C{r}:AG{r}) + exact cached sum.
    let mut monthly_totals = std::collections::HashMap::new();
    for (code, &r) in existing_rows.iter() {
        let mut sum = 0.0;
        for c in 3..=33u32 {
            sum += parse_cell_num(ws, (c, r));
        }
        let clean_sum = round6_w(sum);
        ws.cell_mut((34, r))
            .set_formula(format!("SUM(C{r}:AG{r})"))
            .set_formula_result_number(clean_sum);
        monthly_totals.insert(code.clone(), clean_sum);
    }

    (Some(sheet_name), rows_written, new_rows_added, monthly_totals)
}

/// Phase 2: Build deduplicated `NHIỆM VỤ HỆ THỐNG` tasks from confirmed `+k / -k` miskey pairs.
/// Direction rule (verified from real 22/12 & 23/12 store workbooks):
/// `-k` (surplus/yellow) -> `BÁN`, `+k` (missing/red) -> `BẤM`, `k` -> `SỐ LƯỢNG`.
pub fn extract_system_tasks_from_logs(
    rows: &[ReconciliationRow],
    logs: &[DiscrepancyLogInput],
) -> Vec<SystemTaskEntry> {
    let row_map: std::collections::HashMap<String, &ReconciliationRow> = rows
        .iter()
        .map(|r| (normalize_code(&r.item_id), r))
        .collect();
    let log_map: std::collections::HashMap<String, &DiscrepancyLogInput> = logs
        .iter()
        .map(|l| (normalize_code(&l.item_id), l))
        .collect();

    let mut seen_pairs = std::collections::HashSet::new();
    let mut tasks = Vec::new();
    for log in logs {
        if !log.push_to_system_tasks {
            continue;
        }
        let Some(ref paired_raw) = log.paired_item_id else {
            continue;
        };
        let a = normalize_code(&log.item_id);
        let b = normalize_code(paired_raw);
        if a.is_empty() || b.is_empty() || a == b {
            continue;
        }
        let key = if a < b { (a.clone(), b.clone()) } else { (b.clone(), a.clone()) };
        if !seen_pairs.insert(key) {
            continue;
        }
        // Respect opt-out on either side of the confirmed pair.
        if let Some(other_log) = log_map.get(&b) {
            if !other_log.push_to_system_tasks {
                continue;
            }
        }
        let diff_a = row_map.get(&a).map(|r| r.diff).unwrap_or(log.diff_qty);
        let diff_b = row_map
            .get(&b)
            .map(|r| r.diff)
            .or_else(|| log_map.get(&b).map(|l| l.diff_qty))
            .unwrap_or(-diff_a);
        let name_a = row_map
            .get(&a)
            .map(|r| r.item_name.clone())
            .unwrap_or_else(|| log.item_name.clone());
        let name_b = row_map
            .get(&b)
            .map(|r| r.item_name.clone())
            .or_else(|| log_map.get(&b).map(|l| l.item_name.clone()))
            .unwrap_or_else(|| b.clone());

        let (sell_sku, sell_name, press_sku, press_name, qty) = if diff_a < -1e-6 && diff_b > 1e-6 {
            (a, name_a, b, name_b, diff_a.abs().min(diff_b.abs()))
        } else if diff_b < -1e-6 && diff_a > 1e-6 {
            (b, name_b, a, name_a, diff_a.abs().min(diff_b.abs()))
        } else {
            continue;
        };
        let clean_qty = round6_w(qty);
        if clean_qty <= 1e-6 {
            continue;
        }
        tasks.push(SystemTaskEntry {
            sell_sku,
            sell_name,
            press_sku,
            press_name,
            qty: clean_qty,
        });
    }
    tasks
}

fn ensure_system_tasks_headers(ws: &mut Worksheet) {
    let has_header = !ws.value((8, 1)).trim().is_empty() || !ws.value((8, 3)).trim().is_empty();
    if has_header {
        return;
    }
    ws.cell_mut((8, 1)).set_value("NHIỆM VỤ HỆ THỐNG");
    ws.style_mut((8, 1)).font_mut().set_bold(true);
    set_solid_fill(ws, (8, 1), ARGB_HEADER_COL_DAY);
    set_center(ws, (8, 1));
    ws.cell_mut((16, 1)).set_value("SỐ LƯỢNG");
    ws.style_mut((16, 1)).font_mut().set_bold(true);
    set_solid_fill(ws, (16, 1), ARGB_HEADER_COL_DAY);
    set_center(ws, (16, 1));
    ws.cell_mut((8, 3)).set_value("BÁN");
    ws.style_mut((8, 3)).font_mut().set_bold(true);
    set_solid_fill(ws, (8, 3), ARGB_HEADER_SUB);
    set_center(ws, (8, 3));
    ws.cell_mut((12, 3)).set_value("BẤM");
    ws.style_mut((12, 3)).font_mut().set_bold(true);
    set_solid_fill(ws, (12, 3), ARGB_HEADER_SUB);
    set_center(ws, (12, 3));
    ws.add_merge_cells("H1:O2");
    ws.add_merge_cells("P1:P3");
    ws.add_merge_cells("H3:K3");
    ws.add_merge_cells("L3:O3");
}

fn task_matches_row(existing: &(String, String, f64), task: &SystemTaskEntry) -> bool {
    existing.0.trim().eq_ignore_ascii_case(task.sell_name.trim())
        && existing.1.trim().eq_ignore_ascii_case(task.press_name.trim())
        && (existing.2 - task.qty).abs() < 1e-6
}

/// Phase 2: Sync `NHIỆM VỤ HỆ THỐNG` (`H:P`) idempotently without disturbing `A:E` or other days' tasks.
pub fn sync_system_tasks_hp(
    book: &mut umya_spreadsheet::Workbook,
    note_sheet_name: &str,
    prev_tasks: &[SystemTaskEntry],
    current_tasks: &[SystemTaskEntry],
) -> usize {
    if book.sheet_by_name(note_sheet_name).is_err() {
        return 0;
    }
    let ws = book.sheet_by_name_mut(note_sheet_name).unwrap();
    let has_hp_header = !ws.value((8, 1)).trim().is_empty() || !ws.value((8, 3)).trim().is_empty();
    if !has_hp_header && current_tasks.is_empty() && prev_tasks.is_empty() {
        return 0;
    }
    if !has_hp_header && !current_tasks.is_empty() {
        ensure_system_tasks_headers(ws);
    }

    // Snapshot row 4 H..P cell styles as template before clearing
    let template_styles: Vec<Option<umya_spreadsheet::Style>> = (8..=16u32)
        .map(|c| ws.cell((c, 4)).map(|cell| cell.style().clone()))
        .collect();
    let highest_row = ws.highest_row().max(4);

    // 1. Read existing H:P rows (starting at row 4)
    let mut existing_rows: Vec<(String, String, f64)> = Vec::new();
    for r in 4..=highest_row {
        let sell = ws.value((8, r)).trim().to_string();
        let press = ws.value((12, r)).trim().to_string();
        let qty_raw = ws.value((16, r)).trim().to_string();
        if !sell.is_empty() || !press.is_empty() || !qty_raw.is_empty() {
            let qty = qty_raw.replace(',', ".").parse::<f64>().unwrap_or(0.0);
            existing_rows.push((sell, press, round6_w(qty)));
        }
    }

    // 2. Remove at most 1 matching row per previously exported task for this date
    for pt in prev_tasks {
        if let Some(pos) = existing_rows.iter().position(|row| task_matches_row(row, pt)) {
            existing_rows.remove(pos);
        }
    }

    // 3. Append current day's confirmed tasks
    let mut written = 0usize;
    for ct in current_tasks {
        existing_rows.push((ct.sell_name.clone(), ct.press_name.clone(), round6_w(ct.qty)));
        written += 1;
    }

    // 4. Prune ONLY H{r}:K{r} / L{r}:O{r} merges for data rows r >= 4 (keep ALL header & A:E merges intact!)
    let keep_merges: Vec<String> = ws
        .merge_cells()
        .iter()
        .filter_map(|m| {
            let rng = m.range();
            let keep = match parse_merge_bounds(&rng) {
                Some((c1, r1, c2, _r2)) => !(c1 >= 8 && c2 <= 16 && r1 >= 4),
                None => true,
            };
            keep.then_some(rng)
        })
        .collect();
    ws.merge_cells_mut().clear();
    for rng in keep_merges {
        ws.add_merge_cells(rng);
    }

    // 5. Clear old H:P data cells
    for r in 4..=highest_row {
        for col in 8..=16u32 {
            ws.cell_mut((col, r)).set_value("");
            clear_fill(ws, (col, r));
        }
    }

    // 6. Write compacted rows starting at row 4 with H{r}:K{r} & L{r}:O{r} merges
    for (idx, (sell, press, qty)) in existing_rows.iter().enumerate() {
        let r = 4 + idx as u32;
        for (offset, style_opt) in template_styles.iter().enumerate() {
            if let Some(st) = style_opt {
                ws.cell_mut((8 + offset as u32, r)).set_style(st.clone());
            }
        }
        ws.cell_mut((8, r)).set_value(sell);
        ws.cell_mut((12, r)).set_value(press);
        ws.cell_mut((16, r)).set_value_number(*qty);
        ws.add_merge_cells(format!("H{r}:K{r}"));
        ws.add_merge_cells(format!("L{r}:O{r}"));
    }

    written
}

/// Phase 3: Refresh monthly summary block `D:I` and repair `D1` / `D3` headers on `THÁNG {m}`.
pub fn refresh_monthly_summary_di(
    book: &mut umya_spreadsheet::Workbook,
    sheet_name: &str,
    rec_date: NaiveDate,
    include_kitchen_loss: bool,
    monthly_kitchen_totals: &std::collections::HashMap<String, f64>,
) -> usize {
    let Ok(ws) = book.sheet_by_name_mut(sheet_name) else {
        return 0;
    };

    // Header hygiene: D1 = THÁNG {m}/{yyyy}, D3 = TỒN {last_day_prev_month}
    let prev_last = NaiveDate::from_ymd_opt(rec_date.year(), rec_date.month(), 1)
        .unwrap()
        - Duration::days(1);
    ws.cell_mut((4, 1))
        .set_value(format!("THÁNG {}/{}", rec_date.month(), rec_date.year()));
    ws.cell_mut((4, 3))
        .set_value(format!("TỒN {:02}/{:02}", prev_last.day(), prev_last.month()));

    let highest_row = ws.highest_row();
    let max_col = ws.highest_column();

    // Find all SKU rows
    let mut sku_rows: Vec<(u32, String)> = Vec::new();
    for r in 5..=highest_row {
        let code = normalize_code(&ws.value((1, r)));
        if !code.is_empty() && code != "-" {
            sku_rows.push((r, code));
        }
    }
    if sku_rows.is_empty() {
        return 0;
    }

    // Collect all populated 6-column day blocks (J..)
    let mut blocks: Vec<(NaiveDate, u32)> = Vec::new();
    let mut c: u32 = 10;
    while c + 5 <= max_col {
        let h1 = ws.value((c, 3)).to_uppercase();
        let h6 = ws.value((c + 5, 3)).to_uppercase();
        if (h1.contains("TỒN") || h1.contains("TON"))
            && (h6.contains("CHÊNH") || h6.contains("CHENH") || h6.contains("LỆCH"))
        {
            let has_activity = sku_rows
                .iter()
                .any(|(r, _)| (1..=4u32).any(|off| !ws.value((c + off, *r)).trim().is_empty()));
            if has_activity {
                let d = ws_parse_date(ws, c + 1, 2, rec_date.year())
                    .or_else(|| ws_parse_date(ws, c, 1, rec_date.year()))
                    .unwrap_or(rec_date);
                blocks.push((d, c));
            }
            c += 6;
        } else {
            break;
        }
    }
    if blocks.is_empty() {
        return 0;
    }
    // Sort chronologically so out-of-order exports still pick earliest opening & latest closing!
    blocks.sort_by_key(|(d, col)| (*d, *col));
    let first_col = blocks.first().unwrap().1;
    let last_col = blocks.last().unwrap().1;

    let mut updated = 0usize;
    for (r, code) in sku_rows {
        let has_any = blocks
            .iter()
            .any(|(_, bc)| (0..=4u32).any(|off| !ws.value((bc + off, r)).trim().is_empty()));
        if !has_any {
            continue;
        }
        let open_d = round6_w(parse_cell_num(ws, (first_col, r)));
        let sum_e = round6_w(blocks.iter().map(|(_, bc)| parse_cell_num(ws, (bc + 1, r))).sum());
        let sum_f = round6_w(blocks.iter().map(|(_, bc)| parse_cell_num(ws, (bc + 2, r))).sum());
        let sum_xuat_net: f64 = blocks.iter().map(|(_, bc)| parse_cell_num(ws, (bc + 3, r))).sum();
        let kitchen_add = if include_kitchen_loss {
            *monthly_kitchen_totals.get(&code).unwrap_or(&0.0)
        } else {
            0.0
        };
        let sum_g = round6_w(sum_xuat_net + kitchen_add);
        let close_h = round6_w(parse_cell_num(ws, (last_col + 4, r)));
        let diff_i = round6_w(open_d + sum_e - sum_f - sum_g - close_h);

        ws.cell_mut((4, r)).set_value_number(open_d);
        ws.cell_mut((5, r)).set_value_number(sum_e);
        ws.cell_mut((6, r)).set_value_number(sum_f);
        ws.cell_mut((7, r)).set_value_number(sum_g);
        ws.cell_mut((8, r)).set_value_number(close_h);
        ws.cell_mut((9, r))
            .set_formula(format!("D{r}+E{r}-F{r}-G{r}-H{r}"))
            .set_formula_result_number(diff_i);
        updated += 1;
    }

    updated
}

fn infer_sheet_year_month(ws: &Worksheet, fallback_name: &str) -> (i32, u32) {
    let month = pick_month_number(fallback_name).unwrap_or_else(|| chrono::Local::now().month());
    let d1 = ws.value((4, 1));
    let mut year = d1
        .split(|c: char| !c.is_ascii_digit())
        .filter_map(|tok| (tok.len() == 4).then(|| tok.parse::<i32>().ok()).flatten())
        .find(|&y| (2000..=2100).contains(&y))
        .unwrap_or(0);
    if year == 0 {
        // Scan row 2 day block headers
        let mut c: u32 = 10;
        while c + 1 <= ws.highest_column() {
            if let Some(d) = ws_parse_date(ws, c + 1, 2, chrono::Local::now().year()) {
                year = d.year();
                break;
            }
            c += 6;
        }
    }
    if year == 0 {
        year = chrono::Local::now().year();
    }
    (year, month)
}

fn find_latest_day_closing_col(ws: &Worksheet, fallback_year: i32) -> (Option<u32>, Option<String>) {
    let max_col = ws.highest_column();
    let mut last_start: Option<u32> = None;
    let mut last_date: Option<NaiveDate> = None;
    let mut c: u32 = 10;
    while c + 5 <= max_col {
        let h1 = ws.value((c, 3)).to_uppercase();
        let h6 = ws.value((c + 5, 3)).to_uppercase();
        if (h1.contains("TỒN") || h1.contains("TON"))
            && (h6.contains("CHÊNH") || h6.contains("CHENH") || h6.contains("LỆCH"))
        {
            let has_data = (5..=ws.highest_row()).any(|r| {
                (0..=4u32).any(|off| !ws.value((c + off, r)).trim().is_empty())
            });
            if has_data {
                last_start = Some(c);
                last_date = ws_parse_date(ws, c + 1, 2, fallback_year)
                    .or_else(|| ws_parse_date(ws, c, 1, fallback_year));
            }
            c += 6;
        } else {
            break;
        }
    }
    (
        last_start.map(|sc| sc + 4),
        last_date.map(|d| d.format("%Y-%m-%d").to_string()),
    )
}

fn find_source_month_sheet(book: &umya_spreadsheet::Workbook, requested: Option<&str>) -> Result<String, ExcelWriteError> {
    if let Some(name) = requested.filter(|s| !s.trim().is_empty()) {
        if book.sheet_by_name(name).is_ok() {
            return Ok(name.to_string());
        }
        return Err(ExcelWriteError::MonthSheetMissing {
            sheet: name.to_string(),
        });
    }
    let mut candidates: Vec<(i32, u32, usize, String)> = sheet_names_of(book)
        .into_iter()
        .enumerate()
        .filter_map(|(idx, name)| {
            let m = pick_month_number(&name)?;
            let sh = book.sheet_by_name(&name).ok()?;
            let (y, _) = infer_sheet_year_month(sh, &name);
            Some((y, m, idx, name))
        })
        .collect();
    candidates.sort_by_key(|(y, m, idx, _)| (*y, *m, *idx));
    candidates
        .last()
        .map(|(_, _, _, n)| n.clone())
        .ok_or_else(|| ExcelWriteError::RolloverFailed(
            "Không tìm thấy sheet tháng nào (ví dụ: THÁNG 12) trong file Excel.".to_string(),
        ))
}

/// Phase 4: Preview next-month rollover without modifying any file.
pub fn preview_rollover_month_wb(
    source_path: &Path,
    source_sheet_name: Option<&str>,
    target_month_override: Option<u32>,
    target_year_override: Option<i32>,
) -> Result<RolloverMonthPreview, ExcelWriteError> {
    let book = umya_spreadsheet::reader::xlsx::read(source_path)
        .map_err(|e| ExcelWriteError::ReadFailed(e.to_string()))?;
    let src_name = find_source_month_sheet(&book, source_sheet_name)?;
    let src_ws = book.sheet_by_name(&src_name).unwrap();
    let (source_year, source_month) = infer_sheet_year_month(src_ws, &src_name);

    let (default_target_m, default_target_y) = if source_month == 12 {
        (1, source_year + 1)
    } else {
        (source_month + 1, source_year)
    };
    let target_month = target_month_override.unwrap_or(default_target_m);
    let target_year = target_year_override.unwrap_or(default_target_y);

    let target_sheet_name = format!("THÁNG {target_month}");
    let target_note_sheet_name = format!("NOTE LỆCH THÁNG {target_month}");
    let target_kitchen_sheet_name = format!("HỦY BÁNH BẾP T{target_month}");

    let mut existing_sheets = Vec::new();
    for sn in sheet_names_of(&book) {
        let folded = fold_upper_ascii(&sn);
        if folded == fold_upper_ascii(&target_sheet_name)
            || (folded.contains("NOTE") && folded.contains("LECH") && extract_trailing_month_num(&folded) == Some(target_month))
            || (folded.contains("HUY") && folded.contains("BEP") && extract_trailing_month_num(&folded) == Some(target_month))
        {
            existing_sheets.push(sn);
        }
    }

    let (_, closing_source_date) = find_latest_day_closing_col(src_ws, source_year);
    let sku_count = (5..=src_ws.highest_row())
        .filter(|&r| {
            let code = normalize_code(&src_ws.value((1, r)));
            !code.is_empty() && code != "-"
        })
        .count();

    Ok(RolloverMonthPreview {
        source_sheet_name: src_name,
        source_month,
        source_year,
        target_month,
        target_year,
        target_sheet_name,
        target_note_sheet_name,
        target_kitchen_sheet_name,
        closing_source_date,
        sku_count,
        already_exists: !existing_sheets.is_empty(),
        existing_sheets,
    })
}

/// Phase 4: Safely initialize `THÁNG {m+1}`, `NOTE LỆCH THÁNG {m+1}`, and `HỦY BÁNH BẾP T{m+1}`
/// carrying forward closing stocks atomically without altering any previous month's sheets.
#[allow(clippy::too_many_arguments)]
pub fn rollover_month_wb(
    source_path: &Path,
    output_path: &Path,
    source_sheet_name: Option<&str>,
    target_month: u32,
    target_year: i32,
    allow_overwrite_source: bool,
    sqlite_closing_override: Option<(&std::collections::HashMap<String, f64>, Option<&str>)>,
) -> Result<RolloverMonthResult, ExcelWriteError> {
    if !(1..=12).contains(&target_month) {
        return Err(ExcelWriteError::RolloverFailed(format!(
            "Tháng đích không hợp lệ: {target_month}"
        )));
    }
    if !allow_overwrite_source && same_path_ci(source_path, output_path) {
        return Err(ExcelWriteError::RefuseOverwriteSource(
            source_path.display().to_string(),
        ));
    }
    if let Err(err) = File::open(source_path) {
        return Err(map_write_io_error(source_path, &err));
    }
    if let Some(parent) = output_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| map_write_io_error(output_path, &e))?;
    }
    if output_path.exists() {
        if let Err(err) = std::fs::OpenOptions::new().write(true).open(output_path) {
            return Err(map_write_io_error(output_path, &err));
        }
    }

    let mut book = umya_spreadsheet::reader::xlsx::read(source_path)
        .map_err(|e| ExcelWriteError::ReadFailed(e.to_string()))?;
    let src_name = find_source_month_sheet(&book, source_sheet_name)?;
    let (source_year, source_month) = {
        let src_ws = book.sheet_by_name(&src_name).unwrap();
        infer_sheet_year_month(src_ws, &src_name)
    };

    let target_sheet_name = format!("THÁNG {target_month}");
    let target_note_sheet_name = format!("NOTE LỆCH THÁNG {target_month}");
    let target_kitchen_sheet_name = format!("HỦY BÁNH BẾP T{target_month}");

    let mut existing = Vec::new();
    for sn in sheet_names_of(&book) {
        let folded = fold_upper_ascii(&sn);
        if folded == fold_upper_ascii(&target_sheet_name)
            || (folded.contains("NOTE") && folded.contains("LECH") && extract_trailing_month_num(&folded) == Some(target_month))
            || (folded.contains("HUY") && folded.contains("BEP") && extract_trailing_month_num(&folded) == Some(target_month))
        {
            existing.push(sn);
        }
    }
    if !existing.is_empty() {
        return Err(ExcelWriteError::RolloverFailed(format!(
            "Tháng {target_month}/{target_year} đã tồn tại trong file ({}). Không ghi đè để tránh mất dữ liệu.",
            existing.join(", ")
        )));
    }

    let first_of_target = NaiveDate::from_ymd_opt(target_year, target_month, 1).ok_or_else(|| {
        ExcelWriteError::InvalidDate(format!("{target_year}-{target_month:02}-01"))
    })?;
    let prev_last_day = first_of_target - Duration::days(1);

    // 1. Read SKU rows & closing stocks from source THÁNG sheet (or SQLite override)
    let (closing_source_date, sku_closing_rows) = {
        let src_ws = book.sheet_by_name(&src_name).unwrap();
        let (closing_col_opt, src_date) = find_latest_day_closing_col(src_ws, source_year);
        let mut rows_out: Vec<(u32, String, String, String, f64)> = Vec::new();
        for r in 5..=src_ws.highest_row() {
            let code = normalize_code(&src_ws.value((1, r)));
            if code.is_empty() || code == "-" {
                continue;
            }
            let name = src_ws.value((2, r));
            let unit = src_ws.value((3, r));
            let close_val = if let Some((map, _)) = sqlite_closing_override {
                *map.get(&code).unwrap_or(&0.0)
            } else if let Some(cc) = closing_col_opt {
                parse_cell_num(src_ws, (cc, r))
            } else {
                0.0
            };
            rows_out.push((r, code, name, unit, round6_w(close_val)));
        }
        let final_date = if let Some((_, d)) = sqlite_closing_override {
            d.map(|s| s.to_string()).or(src_date)
        } else {
            src_date
        };
        (final_date, rows_out)
    };
    let sku_count = sku_closing_rows.len();

    // 2. Clone THÁNG sheet -> THÁNG {target_month}
    let mut new_month_ws = book.sheet_by_name(&src_name).unwrap().clone();
    new_month_ws.set_name(&target_sheet_name);
    {
        let max_col = new_month_ws.highest_column();
        let max_row = new_month_ws.highest_row();

        // Update D1 / D3 headers
        new_month_ws
            .cell_mut((4, 1))
            .set_value(format!("THÁNG {target_month}/{target_year}"));
        new_month_ws
            .cell_mut((4, 3))
            .set_value(format!("TỒN {:02}/{:02}", prev_last_day.day(), prev_last_day.month()));

        // Drop all merges starting at col >= 10 (old day blocks)
        let keep_merges: Vec<String> = new_month_ws
            .merge_cells()
            .iter()
            .filter_map(|m| {
                let rng = m.range();
                let keep = match parse_merge_bounds(&rng) {
                    Some((c1, _, _, _)) => c1 < 10,
                    None => true,
                };
                keep.then_some(rng)
            })
            .collect();
        new_month_ws.merge_cells_mut().clear();
        for rng in keep_merges {
            new_month_ws.add_merge_cells(rng);
        }

        // Clear all old daily columns J..max_col
        for c in 10..=max_col {
            for r in 1..=max_row {
                if cell_has_content(&new_month_ws, c, r) {
                    new_month_ws.cell_mut((c, r)).set_value("");
                }
                clear_fill(&mut new_month_ws, (c, r));
            }
        }

        // Clear E..I monthly summary & stale fills on D..I
        for (r, _code, _name, _unit, close_val) in &sku_closing_rows {
            new_month_ws.cell_mut((4, *r)).set_value_number(*close_val);
            clear_fill(&mut new_month_ws, (4, *r));
            for col in 5..=9u32 {
                new_month_ws.cell_mut((col, *r)).set_value("");
                clear_fill(&mut new_month_ws, (col, *r));
            }
        }

        // Set up Day 1 opening block headers in J:O and carry forward closing stock into J{r}
        write_day_block_headers(&mut new_month_ws, 10, first_of_target, prev_last_day, true);
        for (r, _code, _name, _unit, close_val) in &sku_closing_rows {
            new_month_ws.cell_mut((10, *r)).set_value_number(*close_val);
            clear_fill(&mut new_month_ws, (10, *r));
        }
    }
    // Clear tabSelected on all cloned sheets to avoid grouped-sheet selection in Excel
    for sv in new_month_ws.sheet_views_mut().sheet_view_list_mut() {
        sv.set_tab_selected(false);
    }
    book.add_sheet(new_month_ws)
        .map_err(|e| ExcelWriteError::RolloverFailed(format!("{e:?}")))?;

    // 3. Clone NOTE LỆCH sheet -> NOTE LỆCH THÁNG {target_month} (or build clean dual-table template)
    let src_note_name = find_note_lech_sheet_name(&book, source_month);
    if let Some(sn) = src_note_name {
        let mut new_note_ws = book.sheet_by_name(&sn).unwrap().clone();
        new_note_ws.set_name(&target_note_sheet_name);
        let max_row = new_note_ws.highest_row();
        let max_col = new_note_ws.highest_column().max(16);

        // Keep only header merges (A:E rows 1..7, H:P rows 1..3)
        let keep_merges: Vec<String> = new_note_ws
            .merge_cells()
            .iter()
            .filter_map(|m| {
                let rng = m.range();
                let keep = match parse_merge_bounds(&rng) {
                    Some((c1, r1, c2, _r2)) => {
                        if c2 <= 5 {
                            r1 <= 7
                        } else if c1 >= 8 && c2 <= 16 {
                            r1 <= 3
                        } else {
                            true
                        }
                    }
                    None => true,
                };
                keep.then_some(rng)
            })
            .collect();
        new_note_ws.merge_cells_mut().clear();
        for rng in keep_merges {
            new_note_ws.add_merge_cells(rng);
        }

        // Clear left table data rows (A:E, row >= 8)
        for r in 8..=max_row {
            for col in 1..=5u32 {
                new_note_ws.cell_mut((col, r)).set_value("");
                clear_fill(&mut new_note_ws, (col, r));
            }
        }
        // Clear right table data rows (H:P, row >= 4)
        for r in 4..=max_row {
            for col in 8..=max_col.min(16) {
                new_note_ws.cell_mut((col, r)).set_value("");
                clear_fill(&mut new_note_ws, (col, r));
            }
        }
        for sv in new_note_ws.sheet_views_mut().sheet_view_list_mut() {
            sv.set_tab_selected(false);
        }
        book.add_sheet(new_note_ws)
            .map_err(|e| ExcelWriteError::RolloverFailed(format!("{e:?}")))?;
    } else {
        let ws = book
            .new_sheet(&target_note_sheet_name)
            .map_err(|e| ExcelWriteError::RolloverFailed(format!("{e:?}")))?;
        ws.cell_mut((1, 1)).set_value("BẢNG LỆCH SỐ DAILY");
        ws.add_merge_cells("A1:E2");
        for (col, title, width) in [
            (1, "NGÀY", 14.0),
            (2, "TÊN", 36.0),
            (3, "SỐ LƯỢNG", 13.0),
            (4, "NOTE", 42.0),
            (5, "TRẠNG THÁI", 16.0),
        ] {
            ws.cell_mut((col, 3)).set_value(title);
            ws.style_mut((col, 3)).font_mut().set_bold(true);
            set_solid_fill(ws, (col, 3), ARGB_SURPLUS_YELLOW);
            ws.column_dimension_mut(&string_from_column_index(col))
                .set_width(width);
        }
        ensure_system_tasks_headers(ws);
    }

    // 4. Clone HỦY BÁNH BẾP sheet -> HỦY BÁNH BẾP T{target_month} (or build empty matrix)
    let src_kitchen_name = find_kitchen_loss_sheet_name(&book, source_month);
    if let Some(sk) = src_kitchen_name {
        let mut new_kitchen_ws = book.sheet_by_name(&sk).unwrap().clone();
        new_kitchen_ws.set_name(&target_kitchen_sheet_name);
        new_kitchen_ws
            .cell_mut((1, 1))
            .set_value(format!("SỐ LƯỢNG HỦY BẾP THÁNG {target_month}"));
        for r in 2..=new_kitchen_ws.highest_row() {
            let code = normalize_code(&new_kitchen_ws.value((1, r)));
            if code.is_empty() || code == "-" {
                continue;
            }
            for c in 3..=33u32 {
                new_kitchen_ws.cell_mut((c, r)).set_value("");
            }
            new_kitchen_ws
                .cell_mut((34, r))
                .set_formula(format!("SUM(C{r}:AG{r})"))
                .set_formula_result_number(0.0);
        }
        for sv in new_kitchen_ws.sheet_views_mut().sheet_view_list_mut() {
            sv.set_tab_selected(false);
        }
        book.add_sheet(new_kitchen_ws)
            .map_err(|e| ExcelWriteError::RolloverFailed(format!("{e:?}")))?;
    } else {
        let ws = book
            .new_sheet(&target_kitchen_sheet_name)
            .map_err(|e| ExcelWriteError::RolloverFailed(format!("{e:?}")))?;
        ws.cell_mut((1, 1))
            .set_value(format!("SỐ LƯỢNG HỦY BẾP THÁNG {target_month}"));
        ws.add_merge_cells("A1:B1");
        ws.style_mut((1, 1)).font_mut().set_bold(true);
        for d in 1..=31u32 {
            ws.cell_mut((2 + d, 1)).set_value_number(d as f64);
        }
        ws.cell_mut((34, 1)).set_value("TỔNG CỘNG");
        ws.style_mut((34, 1)).font_mut().set_bold(true);
    }

    // Atomic save via staging file + preserve externalLinks
    let stage_path = output_path.with_extension("fstore_stage.xlsx");
    if let Err(e) = umya_spreadsheet::writer::xlsx::write(&book, &stage_path) {
        let _ = std::fs::remove_file(&stage_path);
        return Err(map_umya_write_error(output_path, e));
    }
    if let Err(e) = preserve_external_links(source_path, &stage_path) {
        let _ = std::fs::remove_file(&stage_path);
        return Err(e);
    }
    if let Err(e) = std::fs::rename(&stage_path, output_path) {
        let _ = std::fs::remove_file(&stage_path);
        return Err(map_write_io_error(output_path, &e));
    }

    Ok(RolloverMonthResult {
        output_path: output_path.to_string_lossy().to_string(),
        target_sheet_name,
        target_note_sheet_name,
        target_kitchen_sheet_name,
        sku_count,
        closing_source_date,
    })
}

pub fn export_mode_b_clean(req: &ModeBExportRequest) -> Result<ExportResult, ExcelWriteError> {
    let rec_date = NaiveDate::parse_from_str(&req.reconcile_date, "%Y-%m-%d")
        .map_err(|_| ExcelWriteError::InvalidDate(req.reconcile_date.clone()))?;
    let prev_date = req
        .prev_date_label
        .as_deref()
        .and_then(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok())
        .unwrap_or_else(|| rec_date - Duration::days(1));

    if let Some(parent) = req.output_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| map_write_io_error(&req.output_path, &e))?;
    }
    if req.output_path.exists() {
        if let Err(err) = std::fs::OpenOptions::new().write(true).open(&req.output_path) {
            return Err(map_write_io_error(&req.output_path, &err));
        }
    }

    let mut book = umya_spreadsheet::new_file();
    let sheet_name = format!("ĐỐI CHIẾU {}", rec_date.format("%d-%m-%Y"));
    {
        let ws = book.sheet_by_name_mut("Sheet1").unwrap();
        ws.set_name(&sheet_name);

        ws.cell_mut((1, 1)).set_value(&req.store_name);
        ws.style_mut((1, 1)).font_mut().set_bold(true);
        ws.add_merge_cells("A1:C2");

        ws.cell_mut((1, 3)).set_value("Mã hàng hóa (*)");
        ws.cell_mut((2, 3)).set_value("Tên hàng hoá");
        ws.cell_mut((3, 3)).set_value("Mã đơn vị tính (*)");
        ws.cell_mut((1, 4)).set_value("item_id");
        ws.cell_mut((2, 4)).set_value("item_name");
        ws.cell_mut((3, 4)).set_value("unit_id");
        for col in 1..=3 {
            ws.style_mut((col, 3)).font_mut().set_bold(true);
            set_solid_fill(ws, (col, 3), ARGB_HEADER_SUB);
            set_solid_fill(ws, (col, 4), ARGB_HEADER_SUB);
            set_center(ws, (col, 3));
        }

        // Set readable column widths & wrapped header row height for direct management emails
        for (col_letter, width) in [
            ("A", 14.0),
            ("B", 38.0),
            ("C", 10.0),
            ("D", 14.0),
            ("E", 13.0),
            ("F", 13.0),
            ("G", 13.0),
            ("H", 14.0),
            ("I", 13.0),
            ("J", 44.0),
        ] {
            ws.column_dimension_mut(col_letter).set_width(width);
        }
        ws.row_dimension_mut(3).set_height(36.0);

        // Write 6-column day block starting at col D (4)
        let start_col = 4u32;
        write_day_block_headers(ws, start_col, rec_date, prev_date, true);

        // Column J: audit trail for manual overrides & kitchen-loss deductions
        ws.cell_mut((10, 3)).set_value("SỬA TAY / GHI CHÚ");
        ws.style_mut((10, 3)).font_mut().set_bold(true);
        set_solid_fill(ws, (10, 3), ARGB_HEADER_SUB);
        set_center(ws, (10, 3));
        ws.cell_mut((10, 4)).set_value("audit_note");
        set_solid_fill(ws, (10, 4), ARGB_HEADER_SUB);
        set_center(ws, (10, 4));

        let mut sum_prev = 0.0;
        let mut sum_nhap = 0.0;
        let mut sum_ban = 0.0;
        let mut sum_xuat = 0.0;
        let mut sum_close = 0.0;
        let mut sum_diff = 0.0;

        for (i, row) in req.rows.iter().enumerate() {
            let r = 5 + i as u32;
            ws.cell_mut((1, r)).set_value(&row.item_id);
            ws.cell_mut((2, r)).set_value(&row.item_name);
            ws.cell_mut((3, r)).set_value(&row.unit_id);
            write_row_values(ws, start_col, r, row);
            if let Some(audit_note) = format_mode_b_audit_note(row) {
                ws.cell_mut((10, r)).set_value(audit_note);
                ws.style_mut((10, r)).alignment_mut().set_wrap_text(true);
            }
            sum_prev += row.prev_stock_final;
            sum_nhap += row.nhap_final;
            sum_ban += row.ban_final;
            sum_xuat += row.xuat_huy_final;
            sum_close += row.closing_final;
            sum_diff += row.diff;
        }

        // Bold totals row with real SUM formulas and cached results
        if !req.rows.is_empty() {
            let last_data_row = 4 + req.rows.len() as u32;
            let total_row = last_data_row + 1;
            ws.cell_mut((2, total_row)).set_value("TỔNG CỘNG");
            for col in 1..=10 {
                ws.style_mut((col, total_row)).font_mut().set_bold(true);
                set_solid_fill(ws, (col, total_row), ARGB_HEADER_SUB);
            }
            for (col, letter, cached) in [
                (4u32, "D", sum_prev),
                (5u32, "E", sum_nhap),
                (6u32, "F", sum_ban),
                (7u32, "G", sum_xuat),
                (8u32, "H", sum_close),
                (9u32, "I", sum_diff),
            ] {
                let clean = if cached.abs() < 1e-9 {
                    0.0
                } else {
                    (cached * 1e6).round() / 1e6
                };
                ws.cell_mut((col, total_row))
                    .set_formula(format!("SUM({letter}5:{letter}{last_data_row})"))
                    .set_formula_result_number(clean);
            }
        }
    }

    let note_rows_written = if req.write_note_lech {
        write_note_lech_flat(&mut book, "NOTE LỆCH", rec_date, &req.rows, &req.discrepancy_logs)
    } else {
        0
    };

    let stage_path = req.output_path.with_extension("fstore_stage.xlsx");
    if let Err(e) = umya_spreadsheet::writer::xlsx::write(&book, &stage_path) {
        let _ = std::fs::remove_file(&stage_path);
        return Err(map_umya_write_error(&req.output_path, e));
    }
    if let Err(e) = std::fs::rename(&stage_path, &req.output_path) {
        let _ = std::fs::remove_file(&stage_path);
        return Err(map_write_io_error(&req.output_path, &e));
    }

    Ok(ExportResult {
        session_id: None,
        output_path: req.output_path.to_string_lossy().to_string(),
        sheet_name,
        written_col_range: "D:I".to_string(),
        note_rows_written,
        new_master_rows_added: 0,
        kitchen_loss_sheet_name: None,
        kitchen_loss_rows_written: 0,
        kitchen_loss_new_rows_added: 0,
        system_tasks_written: 0,
        monthly_summary_rows_updated: 0,
        warnings: Vec::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_write_note_lech_clears_excel_serial_date_no_duplicate() {
        let mut book = umya_spreadsheet::new_file();
        let ws = book.new_sheet("NOTE LỆCH").unwrap();
        let d = NaiveDate::from_ymd_opt(2026, 12, 28).unwrap();
        ws.cell_mut((1, 2)).set_value("NGÀY");
        // Simulate Excel having saved col A as numeric serial date (46384 = 2026-12-28)
        ws.cell_mut((1, 3)).set_value_number(date_to_excel_serial(d));
        ws.cell_mut((2, 3)).set_value("OLD ITEM");
        ws.cell_mut((3, 3)).set_value_number(1.0);
        ws.cell_mut((4, 3)).set_value("old note");
        ws.cell_mut((5, 3)).set_value("chưa xử lý");

        let rows = vec![ReconciliationRow {
            item_id: "VN100036".to_string(),
            item_name: "MEAT FLOSS BREAD".to_string(),
            unit_id: "CAI".to_string(),
            product_group: "BREAD".to_string(),
            excel_row_index: Some(5),
            is_new_master_item: false,
            prev_stock_raw: 0.0,
            prev_stock_final: 0.0,
            nhap_raw: 2.0,
            nhap_final: 2.0,
            ban_raw: 1.0,
            ban_final: 1.0,
            xuat_huy_raw: 0.0,
            xuat_huy_final: 0.0,
            xuat_huy_total_raw: 0.0,
            xuat_huy_kitchen_raw: 0.0,
            kitchen_loss_breakdown: Vec::new(),
            closing_raw: 0.0,
            closing_final: 0.0,
            diff: 1.00000000001,
            has_zero_price_rows: false,
            sales_line_count: 1,
            unit_price: None,
            alias_breakdown: Vec::new(),
            overridden_fields: Vec::new(),
            override_reason: None,
        }];
        let written = write_note_lech_flat(&mut book, "NOTE LỆCH", d, &rows, &[]);
        assert_eq!(written, 1);

        let ws = book.sheet_by_name("NOTE LỆCH").unwrap();
        let non_empty_dates: Vec<String> = (3..=ws.highest_row())
            .filter_map(|r| {
                let v = ws.value((2, r));
                (!v.trim().is_empty()).then_some(v)
            })
            .collect();
        assert_eq!(non_empty_dates, vec!["MEAT FLOSS BREAD".to_string()]);
        assert_eq!(ws.value((3, 3)).trim(), "1");
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn test_mode_b_atomic_staging_leaves_no_stage_file_when_locked() {
        use std::os::windows::fs::OpenOptionsExt;
        let out = std::env::temp_dir().join("fstore_test_mode_b_locked.xlsx");
        let stage = out.with_extension("fstore_stage.xlsx");
        std::fs::write(&out, b"dummy").unwrap();
        let _guard = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .share_mode(0)
            .open(&out)
            .unwrap();
        let err = export_mode_b_clean(&ModeBExportRequest {
            output_path: out.clone(),
            store_name: "fstore".to_string(),
            reconcile_date: "2026-12-29".to_string(),
            prev_date_label: Some("2026-12-28".to_string()),
            write_note_lech: false,
            rows: Vec::new(),
            discrepancy_logs: Vec::new(),
        })
        .unwrap_err()
        .to_string();
        assert!(err.contains("đang được mở bởi Excel"), "unexpected err: {err}");
        assert!(!stage.exists(), "stage file must not remain after locked error");
        drop(_guard);
        let _ = std::fs::remove_file(&out);
    }

    fn make_test_row(item_id: &str, item_name: &str, diff: f64) -> ReconciliationRow {
        ReconciliationRow {
            item_id: item_id.to_string(),
            item_name: item_name.to_string(),
            unit_id: "CAI".to_string(),
            product_group: "BREAD".to_string(),
            excel_row_index: Some(5),
            is_new_master_item: false,
            prev_stock_raw: 0.0,
            prev_stock_final: 0.0,
            nhap_raw: 2.0,
            nhap_final: 2.0,
            ban_raw: 1.0,
            ban_final: 1.0,
            xuat_huy_raw: 0.0,
            xuat_huy_final: 0.0,
            xuat_huy_total_raw: 0.0,
            xuat_huy_kitchen_raw: 0.0,
            kitchen_loss_breakdown: Vec::new(),
            closing_raw: 1.0 - diff,
            closing_final: 1.0 - diff,
            diff,
            has_zero_price_rows: false,
            sales_line_count: 1,
            unit_price: None,
            alias_breakdown: Vec::new(),
            overridden_fields: Vec::new(),
            override_reason: None,
        }
    }

    #[test]
    fn test_write_note_lech_overwrite_compacts_without_blank_holes_and_preserves_reason_and_pair() {
        let mut book = umya_spreadsheet::new_file();
        let d28 = NaiveDate::from_ymd_opt(2026, 12, 28).unwrap();
        let d29 = NaiveDate::from_ymd_opt(2026, 12, 29).unwrap();

        let r28 = vec![make_test_row("VN101346", "FRESH CREAM CASTELLA CAKE", 1.0)];
        let logs28 = vec![DiscrepancyLogInput {
            item_id: "VN101346".to_string(),
            item_name: "FRESH CREAM CASTELLA CAKE".to_string(),
            diff_qty: 1.0,
            reason_type: "Bán nhầm mã".to_string(),
            paired_item_id: Some("VN100026".to_string()),
            note: "Ca tối bấm nhầm".to_string(),
            resolution_status: Some("chưa xử lý".to_string()),
            push_to_system_tasks: true,
        }];
        let r29 = vec![make_test_row("VN100026", "CHOUX CREAM BREAD", -1.0)];
        let logs29 = vec![DiscrepancyLogInput {
            item_id: "VN100026".to_string(),
            item_name: "CHOUX CREAM BREAD".to_string(),
            diff_qty: -1.0,
            reason_type: "Kiểm kê nhầm".to_string(),
            paired_item_id: None,
            note: "Chờ kiểm lại".to_string(),
            resolution_status: Some("chưa xử lý".to_string()),
            push_to_system_tasks: true,
        }];

        write_note_lech_flat(&mut book, "NOTE LỆCH", d28, &r28, &logs28);
        write_note_lech_flat(&mut book, "NOTE LỆCH", d29, &r29, &logs29);

        let ws_before = book.sheet_by_name("NOTE LỆCH").unwrap();
        assert_eq!(ws_before.value((4, 3)), "Bán nhầm mã: Ca tối bấm nhầm (↔ VN100026)");

        // Resolve 28/12 to 0 discrepancies -> row 3 must NOT stay blank; 29/12 compacts up to row 3
        let r28_resolved = vec![make_test_row("VN101346", "FRESH CREAM CASTELLA CAKE", 0.0)];
        write_note_lech_flat(&mut book, "NOTE LỆCH", d28, &r28_resolved, &[]);

        let ws_after = book.sheet_by_name("NOTE LỆCH").unwrap();
        assert_eq!(ws_after.value((1, 3)), "29/12/2026");
        assert_eq!(ws_after.value((2, 3)), "CHOUX CREAM BREAD");
        assert_eq!(ws_after.value((3, 3)), "-1");
        assert_eq!(ws_after.value((4, 3)), "Kiểm kê nhầm: Chờ kiểm lại");
        assert_eq!(ws_after.value((1, 4)).trim(), "");
    }

    #[test]
    fn test_mode_b_writes_widths_totals_and_override_audit_column() {
        let out = std::env::temp_dir().join("fstore_test_mode_b_audit.xlsx");
        let mut r1 = make_test_row("VN102416", "RED BEAN MOCHI MATCHA", 0.0);
        r1.nhap_raw = 0.0;
        r1.nhap_final = 4.0;
        r1.closing_raw = 0.0;
        r1.closing_final = 3.0;
        r1.overridden_fields = vec!["nhap".to_string(), "closingStock".to_string()];
        r1.override_reason = Some("Lỗi BOM xuất kho 48,000".to_string());

        let r2 = make_test_row("VN100026", "CHOUX CREAM BREAD", 1.0);
        export_mode_b_clean(&ModeBExportRequest {
            output_path: out.clone(),
            store_name: "fstore".to_string(),
            reconcile_date: "2026-12-28".to_string(),
            prev_date_label: Some("2026-12-27".to_string()),
            write_note_lech: true,
            rows: vec![r1, r2],
            discrepancy_logs: Vec::new(),
        })
        .unwrap();

        let book = umya_spreadsheet::reader::xlsx::read(&out).unwrap();
        let ws = book.sheet_by_name("ĐỐI CHIẾU 28-12-2026").unwrap();
        assert_eq!(ws.value((10, 3)), "SỬA TAY / GHI CHÚ");
        let note_j5 = ws.value((10, 5));
        assert!(note_j5.contains("Nhập 0 → 4"), "got: {note_j5}");
        assert!(note_j5.contains("Tồn cuối 0 → 3"), "got: {note_j5}");
        assert!(note_j5.contains("Lỗi BOM xuất kho 48,000"), "got: {note_j5}");
        assert_eq!(ws.value((2, 7)), "TỔNG CỘNG");
        assert_eq!(ws.cell((5, 7)).unwrap().formula(), "SUM(E5:E6)");
        assert_eq!(ws.cell((9, 7)).unwrap().formula(), "SUM(I5:I6)");
        assert_eq!(ws.value((9, 7)), "1");
        let _ = std::fs::remove_file(&out);
    }
}
