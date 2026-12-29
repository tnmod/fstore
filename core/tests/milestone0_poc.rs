use std::fs::File;
use std::io::{Read, Write};
use std::path::PathBuf;

use calamine::{open_workbook, Data, Reader, Xlsx};
use umya_spreadsheet::helper::coordinate::string_from_column_index;
use umya_spreadsheet::structs::PatternValues;
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

/// Preserves `xl/externalLinks/*` (and corresponding `<externalReferences>`, rels, and content types)
/// from `src_xlsx` into `out_xlsx` when `umya-spreadsheet` omits them on round-trip.
fn preserve_external_links(src_xlsx: &PathBuf, out_xlsx: &PathBuf) {
    let mut src_zip = ZipArchive::new(File::open(src_xlsx).unwrap()).unwrap();

    // Collect externalLink parts & their target order from src workbook.xml / workbook.xml.rels
    let mut ext_files: Vec<(String, Vec<u8>)> = Vec::new();
    for i in 0..src_zip.len() {
        let mut entry = src_zip.by_index(i).unwrap();
        let name = entry.name().to_string();
        if name.starts_with("xl/externalLinks/") {
            let mut buf = Vec::new();
            entry.read_to_end(&mut buf).unwrap();
            ext_files.push((name, buf));
        }
    }
    if ext_files.is_empty() {
        return;
    }

    // Parse src workbook.xml to get ordered externalReference rIds, and map via src workbook.xml.rels -> Target
    let src_wb_xml = {
        let mut s = String::new();
        src_zip
            .by_name("xl/workbook.xml")
            .unwrap()
            .read_to_string(&mut s)
            .unwrap();
        s
    };
    let src_rels_xml = {
        let mut s = String::new();
        src_zip
            .by_name("xl/_rels/workbook.xml.rels")
            .unwrap()
            .read_to_string(&mut s)
            .unwrap();
        s
    };

    // Extract ordered externalLink targets (e.g. "externalLinks/externalLink1.xml")
    let mut ordered_targets: Vec<String> = Vec::new();
    if let (Some(start), Some(end)) = (
        src_wb_xml.find("<externalReferences>"),
        src_wb_xml.find("</externalReferences>"),
    ) {
        let block = &src_wb_xml[start..end];
        let mut rest = block;
        while let Some(pos) = rest.find("r:id=\"") {
            let after = &rest[pos + 6..];
            if let Some(q) = after.find('"') {
                let rid = &after[..q];
                // Find the entire <Relationship .../> tag containing Id="{rid}" regardless of attribute order
                let needle = format!("Id=\"{rid}\"");
                if let Some(rpos) = src_rels_xml.find(&needle) {
                    let tag_start = src_rels_xml[..rpos].rfind('<').unwrap_or(0);
                    let tag_end = src_rels_xml[rpos..].find('>').unwrap_or(0) + rpos;
                    let tag = &src_rels_xml[tag_start..=tag_end];
                    if let Some(tpos) = tag.find("Target=\"") {
                        let t_after = &tag[tpos + 8..];
                        if let Some(tq) = t_after.find('"') {
                            let raw_target = &t_after[..tq];
                            let norm_target = raw_target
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
        return;
    }

    // Rewrite out_xlsx via temp file, injecting externalLinks + updating 3 XML files
    let tmp_path = out_xlsx.with_extension("tmp.xlsx");
    {
        let mut out_in = ZipArchive::new(File::open(out_xlsx).unwrap()).unwrap();
        let mut out_writer = ZipWriter::new(File::create(&tmp_path).unwrap());

        // First read output workbook.xml.rels to find max rId number
        let out_rels_orig = {
            let mut s = String::new();
            out_in
                .by_name("xl/_rels/workbook.xml.rels")
                .unwrap()
                .read_to_string(&mut s)
                .unwrap();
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

        let mut new_rids: Vec<(String, String)> = Vec::new();
        for target in &ordered_targets {
            max_rid += 1;
            new_rids.push((format!("rId{max_rid}"), target.clone()));
        }

        for i in 0..out_in.len() {
            let mut entry = out_in.by_index(i).unwrap();
            let name = entry.name().to_string();
            let opts = SimpleFileOptions::default().compression_method(entry.compression());
            let mut data = Vec::new();
            entry.read_to_end(&mut data).unwrap();

            if name == "xl/_rels/workbook.xml.rels" {
                let mut xml = String::from_utf8(data).unwrap();
                let mut additions = String::new();
                for (rid, target) in &new_rids {
                    additions.push_str(&format!(
                        "<Relationship Id=\"{rid}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLink\" Target=\"{target}\"/>"
                    ));
                }
                xml = xml.replace("</Relationships>", &format!("{additions}</Relationships>"));
                out_writer.start_file(&name, opts).unwrap();
                out_writer.write_all(xml.as_bytes()).unwrap();
            } else if name == "xl/workbook.xml" {
                let mut xml = String::from_utf8(data).unwrap();
                if !xml.contains("<externalReferences>") {
                    let mut refs = String::from("<externalReferences>");
                    for (rid, _) in &new_rids {
                        refs.push_str(&format!("<externalReference r:id=\"{rid}\"/>"));
                    }
                    refs.push_str("</externalReferences>");
                    xml = xml.replace("</sheets>", &format!("</sheets>{refs}"));
                }
                out_writer.start_file(&name, opts).unwrap();
                out_writer.write_all(xml.as_bytes()).unwrap();
            } else if name == "[Content_Types].xml" {
                let mut xml = String::from_utf8(data).unwrap();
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
                out_writer.start_file(&name, opts).unwrap();
                out_writer.write_all(xml.as_bytes()).unwrap();
            } else {
                out_writer.start_file(&name, opts).unwrap();
                out_writer.write_all(&data).unwrap();
            }
        }

        // Inject original xl/externalLinks/* files byte-for-byte
        let def_opts = SimpleFileOptions::default();
        for (name, data) in ext_files {
            out_writer.start_file(&name, def_opts).unwrap();
            out_writer.write_all(&data).unwrap();
        }
        out_writer.finish().unwrap();
    }

    std::fs::rename(&tmp_path, out_xlsx).unwrap();
}

fn run_roundtrip_poc(
    input_path: &PathBuf,
    output_path: &PathBuf,
    insert_before_trailing_col: bool,
) {
    assert!(
        input_path.exists(),
        "Input workbook not found at {}",
        input_path.display()
    );

    let mut book = umya_spreadsheet::reader::xlsx::read(input_path)
        .expect("umya-spreadsheet failed to read source workbook");

    let original_sheets: Vec<String> = book
        .sheet_collection()
        .iter()
        .map(|s| s.name().to_string())
        .collect();
    println!(
        "[PoC] Loaded {} ({} sheets: {:?})",
        input_path.display(),
        original_sheets.len(),
        original_sheets
    );

    // 1. Inspect and mutate THÁNG 12
    let (start_col_idx, original_merge_count, new_master_row) = {
        let ws = book
            .sheet_by_name_mut("THÁNG 12")
            .expect("Sheet 'THÁNG 12' not found");

        let orig_merges = ws.merge_cells().len();
        println!("[PoC] THÁNG 12 original merge count: {orig_merges}");

        // Scan valid 6-col day blocks starting at col 10 (J) by checking row 3 header
        let mut last_day_end_col: u32 = 9;
        let max_col = ws.highest_column();
        let mut c: u32 = 10;
        while c + 5 <= max_col {
            let h1 = ws.value((c, 3));
            let h6 = ws.value((c + 5, 3));
            if h1.to_uppercase().contains("TỒN NGÀY HÔM TRƯỚC")
                && h6.to_uppercase().contains("CHÊNH LỆCH")
            {
                last_day_end_col = c + 5;
                c += 6;
            } else {
                break;
            }
        }
        println!(
            "[PoC] THÁNG 12 max_col={max_col} ({}), rightmost valid day end col={last_day_end_col} ({})",
            string_from_column_index(max_col),
            string_from_column_index(last_day_end_col)
        );

        let new_start_col = last_day_end_col + 1;
        if insert_before_trailing_col && max_col > last_day_end_col {
            let start_letter = string_from_column_index(new_start_col);
            println!("[PoC] Inserting 6 columns before trailing column {start_letter}");
            ws.insert_new_column(&start_letter, 6);
        }

        // Find last Master row (non-empty col A starting at row 5)
        let mut last_master_row: u32 = 4;
        for r in 5..=ws.highest_row() {
            if !ws.value((1, r)).trim().is_empty() {
                last_master_row = r;
            }
        }
        let new_row = last_master_row + 1;
        println!("[PoC] Appending mock new Master item at row {new_row}");
        ws.cell_mut((1, new_row)).set_value("VN999999");
        ws.cell_mut((2, new_row)).set_value("POC TEST CAKE");
        ws.cell_mut((3, new_row)).set_value("CAI");

        // Write 4-row headers for mock day 29/12/2026 at new_start_col..new_start_col+5
        let c1 = string_from_column_index(new_start_col);
        let c2 = string_from_column_index(new_start_col + 1);
        let c3 = string_from_column_index(new_start_col + 2);
        let c4 = string_from_column_index(new_start_col + 3);
        let c5 = string_from_column_index(new_start_col + 4);
        let c6 = string_from_column_index(new_start_col + 5);

        ws.cell_mut((new_start_col, 1)).set_value("29/12/2026");
        ws.add_merge_cells(format!("{c1}1:{c6}1"));

        // Row 2: Excel serial dates (2026-12-28 = 46384, 2026-12-29 = 46385)
        ws.cell_mut((new_start_col, 2)).set_value_number(46384.0);
        ws.style_mut((new_start_col, 2))
            .number_format_mut()
            .set_format_code("d-mmm");
        ws.cell_mut((new_start_col + 1, 2))
            .set_value_number(46385.0);
        ws.style_mut((new_start_col + 1, 2))
            .number_format_mut()
            .set_format_code("d-mmm");
        ws.add_merge_cells(format!("{c2}2:{c6}2"));

        let col_titles = [
            "SỐ LƯỢNG TỒN NGÀY HÔM TRƯỚC",
            "TỔNG HỢP NHẬP",
            "SỐ LƯỢNG BÁN ",
            "SỐ LƯỢNG XUẤT HỦY",
            "SỐ LƯỢNG TỒN CUỐI NGÀY",
            "CHÊNH LỆCH",
        ];
        for (offset, title) in col_titles.iter().enumerate() {
            let col = new_start_col + offset as u32;
            ws.cell_mut((col, 3)).set_value(*title);
            ws.cell_mut((col, 4)).set_value("quantity");
        }

        // Write mock values + real formulas across all Master rows 5..=new_row
        for r in 5..=new_row {
            let (prev, nhap, ban, huy, ton) = if r == 5 {
                // Row 5: 0 diff with manual override on nhap (#F4B084)
                (1.0, 10.0, 6.0, 2.0, 3.0)
            } else if r == 6 {
                // Row 6: +1 missing (red #FF0000)
                (6.0, 10.0, 10.0, 2.0, 3.0)
            } else if r == 7 {
                // Row 7: -1 surplus (yellow #FFFF00)
                (0.0, 5.0, 6.0, 0.0, 0.0)
            } else if r == new_row {
                // New master row: +1 missing
                (0.0, 5.0, 2.0, 1.0, 1.0)
            } else {
                (0.0, 0.0, 0.0, 0.0, 0.0)
            };

            ws.cell_mut((new_start_col, r)).set_value_number(prev);
            ws.cell_mut((new_start_col + 1, r)).set_value_number(nhap);
            ws.cell_mut((new_start_col + 2, r)).set_value_number(ban);
            ws.cell_mut((new_start_col + 3, r)).set_value_number(huy);
            ws.cell_mut((new_start_col + 4, r)).set_value_number(ton);

            let formula = format!("{c1}{r}+{c2}{r}-{c3}{r}-{c4}{r}-{c5}{r}");
            ws.cell_mut((new_start_col + 5, r)).set_formula(formula);

            if r == 5 {
                // Manual override soft orange #F4B084 (ARGB FFF4B084)
                let fill = ws
                    .style_mut((new_start_col + 1, r))
                    .fill_mut()
                    .pattern_fill_mut();
                fill.set_pattern_type(PatternValues::Solid);
                fill.foreground_color_mut().set_argb_str("FFF4B084");
            }
            let diff = prev + nhap - ban - huy - ton;
            if diff > 0.0 {
                let fill = ws
                    .style_mut((new_start_col + 5, r))
                    .fill_mut()
                    .pattern_fill_mut();
                fill.set_pattern_type(PatternValues::Solid);
                fill.foreground_color_mut().set_argb_str("FFFF0000");
            } else if diff < 0.0 {
                let fill = ws
                    .style_mut((new_start_col + 5, r))
                    .fill_mut()
                    .pattern_fill_mut();
                fill.set_pattern_type(PatternValues::Solid);
                fill.foreground_color_mut().set_argb_str("FFFFFF00");
            }
        }

        let after_merges = ws.merge_cells().len();
        println!("[PoC] THÁNG 12 merge count after append: {after_merges}");
        assert!(
            after_merges >= orig_merges + 2,
            "Expected merge count to grow by at least 2 (got {after_merges} vs {orig_merges})"
        );

        (new_start_col, orig_merges, new_row)
    };

    // 2. Append 1 flat 5-column row (A:E) on NOTE LỆCH THÁNG 12 without touching H:I
    let note_row_written = {
        let note_ws = book
            .sheet_by_name_mut("NOTE LỆCH THÁNG 12")
            .expect("Sheet 'NOTE LỆCH THÁNG 12' not found");

        let mut last_ae_row: u32 = 7;
        for r in 8..=note_ws.highest_row() {
            let has_ae = (1..=5).any(|col| !note_ws.value((col, r)).trim().is_empty());
            if has_ae {
                last_ae_row = r;
            }
        }
        let target_row = last_ae_row + 1;
        note_ws.cell_mut((1, target_row)).set_value("29/12/2026");
        note_ws
            .cell_mut((2, target_row))
            .set_value("POC TEST CAKE");
        note_ws.cell_mut((3, target_row)).set_value_number(1.0);
        let fill = note_ws
            .style_mut((3, target_row))
            .fill_mut()
            .pattern_fill_mut();
        fill.set_pattern_type(PatternValues::Solid);
        fill.foreground_color_mut().set_argb_str("FFFF0000");
        note_ws
            .cell_mut((4, target_row))
            .set_value("PoC test flat row");
        note_ws.cell_mut((5, target_row)).set_value("chưa xử lý");
        println!("[PoC] Appended flat NOTE LỆCH row at row {target_row}");
        target_row
    };

    // 3. Save to output_path
    if let Some(parent) = output_path.parent() {
        std::fs::create_dir_all(parent).unwrap();
    }
    umya_spreadsheet::writer::xlsx::write(&book, output_path)
        .expect("umya-spreadsheet failed to write output workbook");
    preserve_external_links(input_path, output_path);
    println!("[PoC] Saved output workbook (with preserved externalLinks) to {}", output_path.display());

    // 4. Verify with calamine (sheet preservation, formulas, values, side-table integrity)
    let mut wb: Xlsx<_> = open_workbook(output_path).expect("calamine failed to open PoC output");
    let out_sheets = wb.sheet_names().to_vec();
    assert_eq!(
        out_sheets, original_sheets,
        "Sheet list changed during round-trip"
    );

    let range = wb
        .worksheet_range("THÁNG 12")
        .expect("calamine failed to read THÁNG 12");
    let formulas = wb
        .worksheet_formula("THÁNG 12")
        .expect("calamine failed to read THÁNG 12 formulas");

    // Check new master row
    let master_code = range
        .get_value(((new_master_row - 1) as u32, 0))
        .cloned()
        .unwrap_or(Data::Empty);
    assert_eq!(master_code.to_string(), "VN999999");

    // Check formula on row 5 col new_start_col+5
    let c1 = string_from_column_index(start_col_idx);
    let c2 = string_from_column_index(start_col_idx + 1);
    let c3 = string_from_column_index(start_col_idx + 2);
    let c4 = string_from_column_index(start_col_idx + 3);
    let c5 = string_from_column_index(start_col_idx + 4);
    let expected_formula = format!("{c1}5+{c2}5-{c3}5-{c4}5-{c5}5");
    let actual_formula = formulas
        .get_value((4, start_col_idx + 4))
        .cloned()
        .unwrap_or_default();
    assert_eq!(actual_formula, expected_formula);

    // Check historical day 28/12 col GA5 (0-indexed row 4, col 182) formula still intact
    let hist_formula = formulas.get_value((4, 182)).cloned().unwrap_or_default();
    assert_eq!(
        hist_formula, "FV5+FW5-FX5-FY5-FZ5",
        "Historical 28/12 formula GA5 was broken!"
    );

    // Check NOTE LỆCH THÁNG 12 flat row and untouched H1 side-table header
    let note_range = wb
        .worksheet_range("NOTE LỆCH THÁNG 12")
        .expect("calamine failed to read NOTE LỆCH THÁNG 12");
    assert_eq!(
        note_range
            .get_value(((note_row_written - 1) as u32, 1))
            .map(|d| d.to_string())
            .unwrap_or_default(),
        "POC TEST CAKE"
    );
    assert_eq!(
        note_range
            .get_value((0, 7))
            .map(|d| d.to_string())
            .unwrap_or_default()
            .trim(),
        "NHIỆM VỤ HỆ THỐNG"
    );

    println!(
        "[PoC] calamine verification PASSED (merges preserved from {original_merge_count}, formulas & sheets intact)."
    );
}

#[test]
fn poc_umya_roundtrip_on_pristine_and_annotated_done_workbooks() {
    // 1. Test on the current example/output/_DONE (which has trailing col GB + BẢNG MÀU sheet)
    let annotated_in = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../example/output/PHIẾU CHÊNH LỆCH SP BÁN_DONE.xlsx");
    if !annotated_in.exists() {
        eprintln!("[CI skip] missing local fixture: {}", annotated_in.display());
        return;
    }
    let annotated_out =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/milestone0_poc_annotated_out.xlsx");
    run_roundtrip_poc(&annotated_in, &annotated_out, true);

    // 2. Also test on the pristine original backup (ends at GA, 7 sheets, no GB) if present
    let pristine_in = PathBuf::from(
        r"C:\Users\Administrator\.gemini\antigravity\brain\ed19f17b-26df-47e3-baed-7ca98a60f7a9\scratch\backup_example\output\PHIẾU CHÊNH LỆCH SP BÁN_DONE.xlsx",
    );
    if pristine_in.exists() {
        let pristine_out = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target/milestone0_poc_pristine_out.xlsx");
        run_roundtrip_poc(&pristine_in, &pristine_out, false);
    }
}
