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
use crate::excel::reader::parse_date_str;
use crate::models::{
    DiscrepancyLogInput, ExistingDatePolicy, ExportResult, ReconciliationRow,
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

    // Find last non-empty row in A:E only
    let mut last_ae_row: u32 = 2;
    for r in 3..=ws.highest_row() {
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
        warnings: Vec::new(),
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
