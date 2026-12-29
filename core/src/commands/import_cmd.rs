use std::path::Path;

use crate::excel::{inspect_input_file, preview_master_workbook};
use crate::models::{FileInspectResult, InputFileType, MasterWorkbookPreview};

#[tauri::command]
pub fn inspect_input_files(
    paths: Vec<String>,
    file_type: Option<InputFileType>,
) -> Result<Vec<FileInspectResult>, String> {
    let mut results = Vec::with_capacity(paths.len());
    for p in paths {
        let res = inspect_input_file(Path::new(&p), file_type).map_err(|e| e.to_string())?;
        results.push(res);
    }
    Ok(results)
}

#[tauri::command]
pub fn preview_master_workbook_cmd(
    path: String,
    sheet_name: Option<String>,
) -> Result<MasterWorkbookPreview, String> {
    preview_master_workbook(Path::new(&path), sheet_name.as_deref()).map_err(|e| e.to_string())
}
