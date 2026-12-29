# fstore Phase 1.0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng hoàn chỉnh **Milestone 0 (PoC Gate)** và **Phase 1.0 (MVP)** cho ứng dụng desktop `fstore` — tự động hóa đối chiếu chênh lệch hàng bán trong ngày (`Tồn trước + Nhập - Bán - Xuất hủy - Tồn cuối`), bộ 4 cơ chế cảnh báo V1–V4, chỉnh sửa ngoại lệ, quản lý Master/Alias/Exclusion, lưu lịch sử SQLite cục bộ và xuất Excel nối tiếp giữ nguyên file gốc.

**Architecture:** Kiến trúc Hybrid (Hướng 3): toàn bộ logic đọc/ghi Excel (`calamine` + `umya-spreadsheet`), engine chuẩn hóa/đối chiếu/validation và cơ sở dữ liệu SQLite (`rusqlite` bundled) nằm trọn trong Rust `core/` (Tauri v2); giao diện đa module Sidebar dùng React 19 + TypeScript + Tailwind CSS v4 + shadcn/ui + Zustand trong `ui/` giao tiếp với Rust qua typed Tauri IPC commands.

**Tech Stack:** Rust 1.101+, Tauri v2 (`tauri`, `tauri-plugin-dialog`), `calamine`, `umya-spreadsheet`, `rusqlite` (bundled), `chrono`, `thiserror`, `serde`/`serde_json`; React 19, TypeScript 5.8, Vite 6, Tailwind CSS v4, shadcn/ui (Radix UI), Lucide icons, Zustand 5.

**Spec:** [2026-12-29-fstore-daily-reconciliation-design.md](file:///c:/Games/fstore/docs/superpowers/specs/2026-12-29-fstore-daily-reconciliation-design.md)

## Global Constraints

- Thư mục mã nguồn: Rust backend ở `core/`, React frontend ở `ui/` (KHÔNG dùng `src-tauri/` hay `src/`).
- PowerShell trên máy chặn `npm.ps1`: luôn dùng `npm.cmd` / `npx.cmd` khi chạy lệnh Node trong terminal; đảm bảo `$env:USERPROFILE\.cargo\bin` nằm trong PATH khi gọi `cargo`.
- Khóa chính `item_id`: luôn chuẩn hóa `trim().to_uppercase()` trước mọi thao tác khớp, gom tổng hoặc lưu DB.
- Thứ tự pipeline bắt buộc: `TRIM + UPPER` → **Master List Left Join (chạy TRƯỚC mọi luật loại trừ)** → `SKU Alias Mapping` → `GROUP BY item_id -> SUM(quantity)` cho cả 4 nguồn → tính `diff = prev_stock + nhap - ban - xuat_huy - closing_stock` → chạy `exclusion_rules` chỉ lên các mã *chưa khớp Master* để phát cảnh báo V3.
- Định vị cột Excel: **ưu tiên dò theo tên header chuẩn hóa** (`Mã hàng`, `Tên hàng`, `Số lượng`, `Giá bán`, `Hàng hoá / Mã`, `Đơn vị tính chính / Số lượng`, `item_id`, `quantity`), vị trí cột (`A, B, F, K...`) chỉ dùng làm fallback.
- Đọc ngày trên sheet tháng (`THÁNG <MM>`): **luôn ưu tiên Dòng 2, cột thứ 2 của block 6 cột (`K2, Q2, ..., FW2`)**, chỉ fallback sang Dòng 1 khi Dòng 2 trống hoặc không parse được.
- Màu sắc Excel chuẩn: `CHÊNH LỆCH > 0` (thiếu/mất) tô `#FF0000`; `CHÊNH LỆCH < 0` (dư) tô `#FFFF00`; ô sửa tay tô cam dịu `#F4B084` (ARGB `FFF4B084`). Tuyệt đối không ghi đè file gốc trừ khi người dùng chủ động xác nhận.
- SQLite `reconciliation_sessions`: KHÔNG dùng `UNIQUE(reconcile_date)` mức bảng; bắt buộc dùng 2 partial unique index (`WHERE status = 'FINALIZED'` và `WHERE status = 'DRAFT'`).
- Giao diện người dùng 100% tiếng Việt rõ ràng, thân thiện ca đêm; không crash khi gặp file `.xlsx` đang mở khóa bởi Excel.
- Phạm vi Phase 1.0: ghi nối tiếp vào sheet `THÁNG <MM>` đã tồn tại (tự tạo sheet tháng mới thuộc Phase 1.1).

## Review Focus

1. **File `.xlsx` đang mở khóa bởi Microsoft Excel trên Windows (OS error 32 / sharing violation)**: Trả lỗi tiếng Việt rõ tên file thay vì crash hay in raw error → test ở **Task 3** & **Task 6**.
2. **File `accounting_general_item` chọn Sheet 2 `Tất cả cửa hàng` (cột dịch +1 do thêm `Cửa hàng`) hoặc header có dấu cách thừa**: Header-name resolver phải định vị đúng `Mã hàng`, `Số lượng`, `Giá bán` (`K` ở Sheet 1, `L` ở Sheet 2) → test ở **Task 3**.
3. **Workbook tháng có block trùng ngày (`20/12`), ngày lỗi Dòng 1 (`14/13/2026`, đảo `MM/DD`), và cột ghi chú phụ cuối bảng (`GB`)**: Reader phải đọc ngày từ Dòng 2, hiển thị rõ cả 2 block `20/12` cho người dùng chọn, và writer chèn block mới trước cột phụ mà không làm hỏng `GB` → test ở **Task 3** & **Task 6**.
4. **Bán thành phẩm `(CK)` tiền tố `VN201` (`VN201070`, `VN201115`) song song với thành phẩm `(CK)` trong Master (`VN201074`, `VN201075`)**: Left Join phải giữ `VN201074`/`VN201075` còn `NAME_CONTAINS = "(CK)"` phải chặn cảnh báo giả V3 cho `VN201070`/`VN201115` kể cả trong file không có cột nhóm → test ở **Task 4** & **Task 5**.
5. **Mở lại ngày đã `FINALIZED` thành `DRAFT`, sửa số lượng, chốt lại lần 2 và xuất đè block ngày + `NOTE LỆCH`**: Partial unique indexes phải cho phép song song `FINALIZED` + `DRAFT`, thay thế nguyên tử `lines` + `discrepancy_logs` không trùng lặp, và thay thế đúng các hàng phẳng ngày đó trong `NOTE LỆCH` (`A:E`) mà không đụng bảng `G:I` → test ở **Task 1**, **Task 6**, & **Task 7**.

---

## File Structure

### Rust Core (`core/`)
- `core/Cargo.toml` — Dependencies (`calamine`, `umya-spreadsheet`, `rusqlite`, `chrono`, `thiserror`, `tauri-plugin-dialog`)
- `core/capabilities/default.json` — Thêm quyền `dialog:default`
- `core/src/lib.rs` — Bootstrap SQLite, `AppState`, đăng ký plugins & toàn bộ IPC commands
- `core/src/db/schema.sql` — DDL 6 bảng + 2 partial unique index + seed dữ liệu mặc định
- `core/src/db/mod.rs` — `Database` wrapper (`Mutex<Connection>`), migrations, CRUD cho Master/Alias/Exclusion/Session/Draft/History
- `core/src/models/mod.rs`, `master.rs`, `reconciliation.rs`, `session.rs` — Toàn bộ struct `Serialize`/`Deserialize` dùng chung giữa Engine, DB và IPC
- `core/src/engine/mod.rs`, `normalize.rs`, `reconcile.rs`, `validate.rs` — Chuẩn hóa khóa/tên, pipeline đối chiếu thuần (pure functions dễ test), 4 bộ kiểm tra V1–V4
- `core/src/excel/mod.rs`, `reader.rs`, `writer.rs` — Parser 5 loại file (`calamine`) và Exporter Chế độ A/B (`umya-spreadsheet`)
- `core/src/commands/mod.rs`, `import_cmd.rs`, `reconcile_cmd.rs`, `config_cmd.rs`, `history_cmd.rs` — Thin Tauri command handlers
- `core/tests/milestone0_poc.rs` — Integration test PoC Gate cho `umya-spreadsheet` trên file `_DONE` thực
- `core/tests/dec28_integration.rs` — Integration test nghiệm thu đầy đủ 142 mặt hàng ngày 28/12/2026 + synthetic edge cases

### React Frontend (`ui/`)
- `ui/types/fstore.ts` — TypeScript interfaces khớp 1-1 với Rust serde structs
- `ui/lib/tauri.ts` — Typed wrappers cho `invoke()` + native file open/save dialogs
- `ui/store/useNavigationStore.ts`, `useReconcileStore.ts`, `useConfigStore.ts` — Zustand stores
- `ui/components/ui/*.tsx` — shadcn/ui components (`button`, `card`, `badge`, `tabs`, `table`, `input`, `select`, `dialog`, `checkbox`, `tooltip`, `separator`, `scroll-area`, `alert`)
- `ui/components/layout/{AppShell,Sidebar,Header}.tsx` — Khung đa module Sidebar + Top bar
- `ui/features/reconcile/{ReconcilePage,Step1Import,Step2Workspace,ReconcileTable,DiscrepancyTab,WarningsTab,Step3Export}.tsx`
- `ui/features/config/{ConfigPage,MasterListTab,AliasMappingTab,ExclusionRulesTab}.tsx`
- `ui/features/history/{SessionHistoryPage,SessionDetailDrawer}.tsx`
- `ui/App.tsx` — Root entry gắn `AppShell` và routing giữa các module

---

## Task 0: Milestone 0 — `umya-spreadsheet` Round-Trip PoC Gate

**Files:**
- Modify: `core/Cargo.toml`
- Create: `core/tests/milestone0_poc.rs`

**Interfaces:**
- Consumes: File mẫu thực tế `example/output/PHIẾU CHÊNH LỆCH SP BÁN_DONE.xlsx` (và bản gốc lưu trước khi tô màu nếu cần đối chiếu).
- Produces: Kết quả kiểm chứng Go/No-Go cho `umya-spreadsheet` (nếu FAIL → kích hoạt Plan B1/B2 trước khi tiếp tục Task 6).

- [ ] **Step 1: Thêm `umya-spreadsheet` và `calamine` vào `core/Cargo.toml` để chạy PoC**

Thêm vào `[dependencies]` của `core/Cargo.toml`: `umya-spreadsheet = "2"` và `calamine = "0.26"`.

- [ ] **Step 2: Viết integration test `core/tests/milestone0_poc.rs`**

Test `poc_umya_roundtrip_on_real_done_workbook` thực hiện:
1. Mở file `_DONE` thực bằng `umya_spreadsheet::reader::xlsx::read`.
2. Trên sheet `THÁNG 12`: xác định cột cuối của block ngày `28/12` (`FV:GA`), chèn 1 dòng Master mới ở cuối (`row 147`: `VN999999`, `POC TEST CAKE`, `CAI`) và chèn 1 block 6 cột mới cho `29/12/2026` (header dòng 1 merge 6 cột, dòng 2 cột 1 = `28-Dec`, merge 5 cột = `29-Dec`, dòng 3–4 tiêu đề chuẩn, ghi số tĩnh cột 1–5 và công thức `=<C1>5+<C2>5-<C3>5-<C4>5-<C5>5` ở cột 6, tô `#F4B084` cho 1 ô sửa tay và `#FF0000`/`#FFFF00` cho 2 ô lệch).
3. Trên sheet `NOTE LỆCH THÁNG 12`: tìm dòng trống đầu tiên trong phạm vi `A:E` (không đụng `H:I`), ghi 1 hàng phẳng 5 cột (`29/12/2026`, `POC TEST CAKE`, `1`, `PoC test`, `chưa xử lý`).
4. Lưu ra file tạm `core/target/milestone0_poc_out.xlsx`.
5. Đọc lại bằng `calamine`: assert đủ toàn bộ sheet cũ (`NOTE LỆCH THÁNG 11`, `HỦY BÁNH BẾP THÁNG 11`, `THÁNG 11`, `THÁNG 12`, `Sheet2`, `NOTE LỆCH THÁNG 12`, `HỦY BÁNH BẾP T12`), assert công thức và giá trị block mới + `NOTE LỆCH` + số lượng merge cell trên `THÁNG 12` không bị giảm.

- [ ] **Step 3: Chạy `cargo test --test milestone0_poc -- --nocapture`**

Run (trong `core/`): `cargo test --test milestone0_poc -- --nocapture`
Expected: PASS, in ra đường dẫn `core/target/milestone0_poc_out.xlsx` cùng thống kê sheet/merge/formula.

- [ ] **Step 4: Kiểm chứng mở thực tế bằng Microsoft Excel COM trên Windows (không cảnh báo Repair)**

Chạy PowerShell mở `core/target/milestone0_poc_out.xlsx` bằng `Excel.Application` với `DisplayAlerts = $false`, kiểm tra `Workbook.Worksheets.Count`, đọc giá trị đã tính của công thức chênh lệch mới trên `THÁNG 12`, kiểm tra không phát sinh exception/repair, rồi đóng sạch process Excel.

- [ ] **Step 5: Chốt quyết định PoC & Commit**

Nếu cả `calamine` + Microsoft Excel đều PASS sạch → commit `core/Cargo.toml` và `core/tests/milestone0_poc.rs` với message `"test(core): pass milestone 0 umya-spreadsheet round-trip PoC"`. Nếu phát hiện lỗi repair → dừng lại báo cáo và chuyển sang Plan B1 (`zip` + `quick-xml`).

---

## Task 1: Core Dependencies, Domain Models & SQLite Layer

**Files:**
- Modify: `core/Cargo.toml`, `core/capabilities/default.json`, `core/src/lib.rs`
- Create: `core/src/models/mod.rs`, `core/src/models/master.rs`, `core/src/models/reconciliation.rs`, `core/src/models/session.rs`
- Create: `core/src/db/schema.sql`, `core/src/db/mod.rs`

**Interfaces:**
- Consumes: `rusqlite`, `chrono`, `serde`, `thiserror`.
- Produces:
  - Models: `MasterItem`, `SkuAlias`, `ExclusionRule`, `ExclusionRuleType` (`Group | Category | NameContains | CodePrefix | CodeExact`), `InputFileType`, `FileInspectResult`, `MasterWorkbookPreview`, `DayBlockInfo`, `ReconciliationRequest`, `ReconciliationResult`, `ReconciliationRow`, `ValidationWarning`, `WarningKind`, `MiskeyPairSuggestion`, `OverrideInput`, `DiscrepancyLogInput`, `SessionSummary`, `SessionDetail`, `ExportOptions`, `ExportMode`, `ExportResult`.
  - DB methods trên `Database`: `open(path) -> Result<Self>`, `open_in_memory() -> Result<Self>`, `list_master_items`, `upsert_master_item`, `bulk_upsert_master_items`, `delete_master_item`, `list_sku_aliases`, `upsert_sku_alias`, `delete_sku_alias`, `list_exclusion_rules`, `upsert_exclusion_rule`, `delete_exclusion_rule`, `save_draft_session`, `load_draft_session`, `finalize_session_atomic`, `get_latest_finalized_before(date)`, `list_finalized_sessions`, `get_session_detail`, `reopen_finalized_as_draft`.

- [ ] **Step 1: Cập nhật `core/Cargo.toml` và `core/capabilities/default.json`**

Thêm `rusqlite = { version = "0.32", features = ["bundled"] }`, `chrono = { version = "0.4", features = ["serde"] }`, `thiserror = "2"`, `tauri-plugin-dialog = "2"` vào `core/Cargo.toml`; thêm `"dialog:default"` vào `permissions` trong `core/capabilities/default.json`.

- [ ] **Step 2: Viết unit tests trong `core/src/db/mod.rs` (failing tests trước)**

Viết 4 tests:
1. `test_schema_seeds_default_alias_and_exclusions`: assert `VN102159 -> VN201074` tồn tại; assert `exclusion_rules` chứa `NAME_CONTAINS = "(CK)"`, `NAME_CONTAINS = "(B2B)"`, và `CODE_PREFIX` (`MY5`, `VN200`, `VN6`, `VN7`, `VN8`, `P0`).
2. `test_partial_unique_index_allows_finalized_and_draft_same_date` *(Review Focus #5)*: finalize `2026-12-28` → gọi `reopen_finalized_as_draft("2026-12-28")` → assert thành công, tồn tại đồng thời 1 `FINALIZED` và 1 `DRAFT`; gọi `finalize_session_atomic` lần 2 → assert chỉ còn 1 `FINALIZED`, 0 `DRAFT`, và `discrepancy_logs` không bị nhân đôi.
3. `test_get_latest_finalized_before_handles_date_gap`: finalize `2026-12-26`, truy vấn `get_latest_finalized_before("2026-12-28")` → trả về phiên `2026-12-26`.
4. `test_upsert_master_normalizes_item_id_upper_trim`: lưu `" vn102378 "` → đọc ra `"VN102378"`.

- [ ] **Step 3: Chạy `cargo test db::` xác nhận FAIL**

Run (trong `core/`): `cargo test db::`
Expected: FAIL vì chưa tạo `models/` và `db/`.

- [ ] **Step 4: Cài đặt `core/src/models/*.rs`, `core/src/db/schema.sql`, và `core/src/db/mod.rs`**

Định nghĩa đúng 6 bảng SQLite theo Spec §7.3 kèm 2 partial unique index (`idx_sessions_finalized_date`, `idx_sessions_draft_date`), `PRAGMA foreign_keys = ON;`, seed mặc định idempotent (`INSERT OR IGNORE`), và `finalize_session_atomic` chạy trong `conn.transaction()`.

- [ ] **Step 5: Chạy `cargo test db::` xác nhận PASS và commit**

Run: `cargo test db::`
Expected: 4/4 tests PASS.
Commit: `git add core/Cargo.toml core/capabilities/default.json core/src/models core/src/db core/src/lib.rs && git commit -m "feat(core): add domain models and SQLite persistence layer"`

---

## Task 2: Normalization, Name Similarity & Product Grouping Engine

**Files:**
- Create: `core/src/engine/mod.rs`, `core/src/engine/normalize.rs`

**Interfaces:**
- Consumes: Rust std.
- Produces:
  - `normalize_code(raw: &str) -> String` (`trim().to_uppercase()`)
  - `normalize_name(raw: &str) -> String` (strip `(15)`, `(18)`, `(CK)`, `SEMI`, `(B2B)`, `(HC)`, `_122617`, dấu câu; fix lỗi chính tả phổ biến như `PITASCHIO->PISTACHIO`, `CRANBERY->CRANBERRY`, `FUGDE->FUDGE`, `STAWBERRY->STRAWBERRY`, `VSILKY->SILKY`, `MADELIENE->MADELEINE`, `B EAR->BEAR`)
  - `token_similarity(a: &str, b: &str) -> f64` (Dice coefficient trên tập token chuẩn hóa)
  - `infer_product_group(name: &str, raw_group: Option<&str>) -> String`

- [ ] **Step 1: Viết failing tests trong `core/src/engine/normalize.rs`**

Tests bắt buộc:
- `test_normalize_code_trim_upper`: `" vn102378 "` → `"VN102378"`.
- `test_name_similarity_alias_caramel_walnut`: `token_similarity("CARAMEL WALNUT POUND CAKE", "(CK) SEMI CARAMEL WALNUT POUND CAKE") >= 0.99`.
- `test_name_similarity_swapped_matcha_below_threshold`: `token_similarity("RED BEAN MOCHI MATCHA CREAM PASTRY", "PISTACHIO MATCHA CREAM TART") < 0.45`.
- `test_name_similarity_size_prefix_ignored`: `token_similarity("(18) BLACK FOREST CAKE", "BLACK FOREST CAKE (2)") >= 0.8`.
- `test_infer_product_group_separates_cookie_box_and_single`: `"COOKIE PECAN CHOCO"` → `"COOKIE"`, `"COOKIE PECAN CHOCO (BOX)"` → `"COOKIE_BOX"`, `"RAISIN LOAF BREAD (6PCS)"` → `"LOAF"`.

- [ ] **Step 2: Chạy `cargo test engine::normalize` xác nhận FAIL**

- [ ] **Step 3: Cài đặt `core/src/engine/normalize.rs` và export qua `core/src/engine/mod.rs`**

- [ ] **Step 4: Chạy `cargo test engine::normalize` xác nhận PASS và commit**

Commit: `git add core/src/engine && git commit -m "feat(core): add SKU normalization and name similarity engine"`

---

## Task 3: Excel Reader — 5 Input Formats & Auto-Classification

**Files:**
- Create: `core/src/excel/mod.rs`, `core/src/excel/reader.rs`

**Interfaces:**
- Consumes: `calamine`, `chrono`, `crate::models::*`, `crate::engine::normalize::normalize_code`.
- Produces:
  - `inspect_input_file(path: &Path) -> Result<FileInspectResult, ExcelReadError>` (tự phân loại `MasterWorkbook | NhapKho | SalesPos | XuatHuy | KiemKe | Unknown`, trả sheet list, ngày phát hiện, số dòng; dịch OS error 32 / permission denied sang thông báo tiếng Việt thân thiện)
  - `preview_master_workbook(path: &Path, sheet_name: Option<&str>) -> Result<MasterWorkbookPreview, ExcelReadError>` (quét block 6 cột từ `J`, đọc ngày ưu tiên Dòng 2 cột 2 `K2..FW2` rồi mới fallback Dòng 1, bỏ qua cột ghi chú phụ cuối bảng như `GB`, trả danh sách `DayBlockInfo` gồm cả block trùng `20/12`)
  - `read_master_sheet(path: &Path, sheet_name: &str, prev_block_col: usize) -> Result<Vec<MasterSheetRow>, ExcelReadError>`
  - `read_nhap_file(path: &Path, sheet_name: Option<&str>) -> Result<Vec<RawMovementRow>, ExcelReadError>`
  - `read_sales_file(path: &Path, sheet_name: Option<&str>) -> Result<Vec<RawSalesRow>, ExcelReadError>` (header-name primary: cột `Giá bán` = `K` Sheet 1, `L` Sheet 2 `Tất cả cửa hàng`)
  - `read_xuat_file(path: &Path, sheet_name: Option<&str>) -> Result<XuatFileData, ExcelReadError>` (trả cả `goods_rows` cột `G`/`O` và `bom_product_rows` cột `B`/`F`)
  - `read_kiemke_file(path: &Path, sheet_name: Option<&str>) -> Result<Vec<RawInventoryRow>, ExcelReadError>`

- [ ] **Step 1: Viết failing tests trong `core/src/excel/reader.rs`**

Tests bắt buộc (dùng file thật trong `../example/input/` & `../example/output/` + synthetic `.xlsx` tạm):
1. `test_inspect_auto_classifies_all_5_example_files`: kiểm chứng nhận diện đúng cả 5 loại file để phục vụ Unified Multi-File Drop Zone.
2. `test_sales_reader_header_resolution_sheet1_and_sheet2` *(Review Focus #2)*: đọc Sheet 1 (`Giá bán` = col `K`, 125 dòng, nhận đúng các dòng `price == 0`) VÀ Sheet 2 `Tất cả cửa hàng` (`Giá bán` = col `L`) cho tổng số lượng y hệt nhau (`VN100036` = 9 với 1 dòng 0₫).
3. `test_master_workbook_reads_row2_dates_and_ignores_trailing_col` *(Review Focus #3)*: trên synthetic workbook có Dòng 1 sai `14/13/2026`, Dòng 2 chuẩn `2026-12-14`, 2 block `20/12` trùng, và 1 cột ghi chú phụ `GB` cuối bảng → assert đọc đúng `2026-12-14`, liệt kê đủ 2 block `20/12` phân biệt bằng chữ cột (`DT:DY`, `DZ:EE`), và `rightmost_day_end_col` dừng trước cột `GB`.
4. `test_xuat_reader_captures_bom_anomaly_vn102416`: đọc `BAO_CAO_TONG_HOP_XUAT_KHO...xlsx` → bắt được `VN102416` với `product_qty = 48000.0` trong `bom_product_rows`.
5. `test_locked_file_returns_vietnamese_error` *(Review Focus #1)*: hàm map `std::io::Error` mã `32` (sharing violation) → trả thông báo chứa `"đang được mở bởi Excel"`.

- [ ] **Step 2: Chạy `cargo test excel::reader` xác nhận FAIL**

- [ ] **Step 3: Cài đặt `core/src/excel/reader.rs` và `core/src/excel/mod.rs`**

Đọc header theo tên chuẩn hóa (trim + lowercase + collapse spaces, gộp 2 tầng header dòng 3+4 cho Nhập/Xuất), fallback sang vị trí cột chuẩn nếu header bị đổi tên; loại bỏ dòng tổng cộng cuối file (`item_id` rỗng hoặc `"-"`).

- [ ] **Step 4: Chạy `cargo test excel::reader` xác nhận PASS và commit**

Commit: `git add core/src/excel && git commit -m "feat(core): implement header-aware Excel reader for all 5 input sources"`

---

## Task 4: Core Reconciliation Engine (Alias, GROUP BY SUM, Left Join, Exclusion)

**Files:**
- Create: `core/src/engine/reconcile.rs`
- Modify: `core/src/engine/mod.rs`

**Interfaces:**
- Consumes: `crate::models::*`, `crate::excel::reader::*`, `crate::engine::normalize::*`.
- Produces:
  - `pub struct ReconcileInputs { pub master_rows: Vec<MasterInputRow>, pub nhap: Vec<RawMovementRow>, pub sales: Vec<RawSalesRow>, pub xuat: XuatFileData, pub kiemke: Vec<RawInventoryRow>, pub aliases: Vec<SkuAlias>, pub exclusions: Vec<ExclusionRule>, pub overrides: HashMap<String, OverrideInput> }`
  - `pub fn run_reconcile_core(inputs: &ReconcileInputs) -> ReconcileCoreOutput` (trả `rows: Vec<ReconciliationRow>`, `unmapped_candidates: Vec<UnmappedItem>`, `excluded_items: Vec<ExcludedItem>`, `sales_price_map: HashMap<String, f64>`, `duplicate_kiemke_codes: Vec<String>`)

- [ ] **Step 1: Viết failing tests trong `core/src/engine/reconcile.rs`**

Tests bắt buộc:
1. `test_group_by_sum_multiple_files_and_zero_price_sales`: 2 dòng `VN100036` (7 giá 35k + 2 giá 0đ) → `ban = 9.0`, `has_zero_price_rows = true`; 2 file Nhập cùng có `VN101694` (3 + 3) → `nhap = 6.0`.
2. `test_alias_mapping_rolls_up_pos_to_warehouse`: `VN102159` (`qty = 1` trong Sales) + alias `VN102159 -> VN201074` → `VN201074.ban = 1.0`, `alias_breakdown` ghi nhận `("VN102159", 1.0)`, `diff = 0.0`.
3. `test_left_join_runs_before_exclusion_ck_vn201` *(Review Focus #4)*: `VN201074` (`(CK) SEMI CARAMEL WALNUT POUND CAKE`) nằm trong Master và `VN201070` (`(CK) CHILLI MUSTARD SAUCE`) không nằm trong Master, luật `NAME_CONTAINS = "(CK)"` đang bật → `VN201074` khớp bình thường trong `rows`, còn `VN201070` rơi vào `excluded_items` (KHÔNG nằm trong `unmapped_candidates`).
4. `test_lowercase_master_code_matches_uppercase_inputs`: Master có `"vn102378"`, Nhập/Bán/Xuất có `"VN102378"` → khớp 100%, `diff = 0.0`.
5. `test_manual_override_recomputes_diff_and_preserves_raw`: override `nhap = 4`, `closing = 3` → `nhap_raw = 0`, `nhap_final = 4`, `diff = 0`.

- [ ] **Step 2: Chạy `cargo test engine::reconcile` xác nhận FAIL**

- [ ] **Step 3: Cài đặt `core/src/engine/reconcile.rs`**

Đảm bảo thứ tự bất biến: `normalize_code` → xây `HashSet` mã Master → resolve alias cho từng dòng đầu vào (giữ nguyên breakdown) → `GROUP BY item_id -> SUM(quantity)` cho cả 4 nguồn → Left Join giữ đúng thứ tự `master_rows` → lọc tập mã còn dư (`qty > 0`, chưa khớp Master) qua `exclusion_rules` (`Group`, `Category`, `NameContains`, `CodePrefix`, `CodeExact`) để tách `excluded_items` vs `unmapped_candidates`.

- [ ] **Step 4: Chạy `cargo test engine::reconcile` xác nhận PASS và commit**

Commit: `git add core/src/engine && git commit -m "feat(core): implement reconciliation pipeline with alias, group-by sum, and exclusions"`

---

## Task 5: Validation & Exception Engine (V1–V4)

**Files:**
- Create: `core/src/engine/validate.rs`
- Modify: `core/src/engine/mod.rs`

**Interfaces:**
- Consumes: `ReconcileCoreOutput`, `ReconcileInputs`, `crate::engine::normalize::{normalize_name, token_similarity}`.
- Produces:
  - `pub fn run_validations(inputs: &ReconcileInputs, core: &ReconcileCoreOutput) -> ValidationOutput` (`warnings: Vec<ValidationWarning>`, `pair_suggestions: Vec<MiskeyPairSuggestion>`)

- [ ] **Step 1: Viết failing tests trong `core/src/engine/validate.rs`**

Tests bắt buộc:
1. `test_v1_detects_decimal_and_bom_anomaly_and_dup_kiemke`: mã khớp Master có `nhap = 12.5` → `WarningKind::DecimalQuantity`; `VN102416` có `bom_product_qty = 48000` ở file Xuất → `WarningKind::BomAnomaly`; mã trùng dòng ở Kiểm kê → `WarningKind::DuplicateInventoryRow`.
2. `test_v2_detects_swapped_name_code_matcha`: Master `VN102416` = `RED BEAN MOCHI MATCHA CREAM PASTRY`, file nguồn `VN102416` = `PISTACHIO MATCHA CREAM TART` → phát `WarningKind::NameCodeMismatch` kèm gợi ý mã khớp tên `VN102417`.
3. `test_v3_splits_alias_suggestion_vs_new_sku_including_kiemke` *(Review Focus #4)*:
   - Khi chưa có alias `VN102159`: `VN102159` (`CARAMEL WALNUT POUND CAKE`) phát `WarningKind::AliasSuggestion` trỏ tới `VN201074` (`similarity >= 0.65`).
   - Mã `VN102476` (`MINI CHOCO BANANA ROLL CAKE`, `qty = 5`) chỉ có trong Kiểm kê và chưa có trong Master → phát `WarningKind::NewProductSku`.
   - `VN201070` (`(CK) ...`) đã bị lọc khỏi `unmapped_candidates` → KHÔNG phát cảnh báo V3.
4. `test_v4_suggests_symmetric_miskey_pairs_ranked_by_group_name_price`: `COOKIE CHOCOCHIP` (`diff = -1`) & `COOKIE DOUBLE CHOCO` (`diff = +1`) cùng nhóm `COOKIE` + cùng giá `28,000` được xếp hạng top 1 trong `pair_suggestions`; cặp khác nhóm có điểm thấp hơn.

- [ ] **Step 2: Chạy `cargo test engine::validate` xác nhận FAIL**

- [ ] **Step 3: Cài đặt `core/src/engine/validate.rs`**

- [ ] **Step 4: Chạy `cargo test engine::validate` xác nhận PASS và commit**

Commit: `git add core/src/engine && git commit -m "feat(core): add V1-V4 validation and miskey pair suggestion engine"`

---

## Task 6: Excel Writer (Mode A Append & Mode B Clean Export) + Dec 28 Integration Test

**Files:**
- Create: `core/src/excel/writer.rs`
- Modify: `core/src/excel/mod.rs`
- Create: `core/tests/dec28_integration.rs`

**Interfaces:**
- Consumes: `umya_spreadsheet` (hoặc Plan B1 nếu Milestone 0 quyết định), `crate::models::*`, `crate::excel::reader::*`, `crate::engine::*`.
- Produces:
  - `pub fn export_mode_a_append(req: &ModeAExportRequest) -> Result<ExportResult, ExcelWriteError>`
  - `pub fn export_mode_b_clean(req: &ModeBExportRequest) -> Result<ExportResult, ExcelWriteError>`

- [ ] **Step 1: Viết failing tests trong `core/tests/dec28_integration.rs`**

Tests bắt buộc (tạo fixture `27/12` sạch từ `_DONE` bằng cách cắt block `FV:GA` và cột phụ nếu có):
1. `test_dec28_full_reconciliation_parity_142_items`: chạy 4 file `example/input/` ngày 28/12 + alias `VN102159 -> VN201074` + lọc bỏ toàn bộ 25 NVL Nhập / 17 NVL Xuất / 32 Drinks-B2B-Merch Bán (0 cảnh báo V3 giả) + bắt BOM `VN102416` → áp override `VN102416` (`nhap=4, closing=3`) & `VN101346` (`xuat_huy=1`) → **142/142 mã đạt `diff == 0`**.
2. `test_mode_a_export_appends_block_preserves_trailing_col_and_formulas` *(Review Focus #3 & #5)*:
   - Export Chế độ A ra file mới: assert không chạm file gốc; assert cột `CHÊNH LỆCH` có công thức thật `=FV5+FW5-FX5-FY5-FZ5`; assert ô sửa tay có fill `FFF4B084`; assert giữ nguyên 100% các sheet cũ; nếu nguồn có cột ghi chú phụ `GB` thì block mới chèn trước `GB` và `GB` còn nguyên dữ liệu.
   - Export kèm `write_note_lech = true` khi có 2 mã lệch `+1` / `-1`: assert ghi 2 hàng phẳng `A:E` (trạng thái `"chưa xử lý"`), không đụng cột `H:I`; xuất lại lần 2 cùng ngày → thay thế đúng 2 hàng đó, không bị nhân 4 hàng.
3. `test_mode_b_clean_export_creates_reconcile_and_note_sheets`: kiểm chứng file xuất sạch có 2 sheet + công thức + màu sắc chuẩn.

- [ ] **Step 2: Chạy `cargo test --test dec28_integration` xác nhận FAIL**

- [ ] **Step 3: Cài đặt `core/src/excel/writer.rs`**

Đảm bảo:
- Chế độ A luôn copy file gốc sang `output_path` (báo lỗi tiếng Việt rõ nếu `output_path` đang bị mở khóa — *Review Focus #1*).
- Nếu `reconcile_date` đã có trên sheet tháng: tuân thủ cờ `on_existing_date` (`Overwrite` | `AppendNew`).
- Nếu sheet `THÁNG <MM>` chưa tồn tại (Phase 1.0): trả về lỗi nghiệp vụ rõ ràng hướng dẫn nhân bản sheet trong Excel hoặc chọn xuất Chế độ B.
- Khi ghi mới các mã V3 vừa thêm vào Master: chèn dòng mới ở cuối Master trước khi ghi dữ liệu block ngày.
- Màu tô chuẩn: `#FF0000` (`diff > 0`), `#FFFF00` (`diff < 0`), `#F4B084` (`FFF4B084` cho ô sửa tay).

- [ ] **Step 4: Chạy `cargo test` toàn bộ Rust core xác nhận PASS và commit**

Run: `cargo test`
Expected: toàn bộ unit & integration tests PASS.
Commit: `git add core/src/excel core/tests/dec28_integration.rs && git commit -m "feat(core): implement Mode A/B Excel exporter and Dec 28 integration tests"`

---

## Task 7: Tauri IPC Commands & AppState Wiring

**Files:**
- Create: `core/src/commands/mod.rs`, `core/src/commands/import_cmd.rs`, `core/src/commands/reconcile_cmd.rs`, `core/src/commands/config_cmd.rs`, `core/src/commands/history_cmd.rs`
- Modify: `core/src/lib.rs`

**Interfaces:**
- Consumes: `Database`, `excel::{reader, writer}`, `engine::{reconcile, validate}`.
- Produces Tauri commands:
  - Import: `inspect_input_files(paths: Vec<String>) -> Result<Vec<FileInspectResult>, String>`, `preview_master_workbook(path: String, sheet_name: Option<String>) -> Result<MasterWorkbookPreview, String>`
  - Reconcile: `run_reconciliation(req: ReconciliationRequest) -> Result<ReconciliationResult, String>`, `save_draft(draft: DraftPayload) -> Result<(), String>`, `load_latest_draft() -> Result<Option<DraftPayload>, String>`, `finalize_and_export(req: FinalizeExportRequest) -> Result<ExportResult, String>`
  - Config: `list_master_items`, `upsert_master_item`, `delete_master_item`, `sync_master_from_workbook`, `list_sku_aliases`, `upsert_sku_alias`, `delete_sku_alias`, `list_exclusion_rules`, `upsert_exclusion_rule`, `delete_exclusion_rule`
  - History: `list_sessions`, `get_session_detail`, `reopen_session_as_draft`, `reexport_session`, `reveal_in_explorer(path: String)`

- [ ] **Step 1: Viết tests tích hợp tầng service của command (`finalize_and_export` đồng bộ Master List từ Mode A sang SQLite + thay thế nguyên tử log)**

Test `test_finalize_mode_a_auto_upserts_master_to_sqlite` và `test_reopen_and_refinalize_replaces_logs_atomically` *(Review Focus #5)*.

- [ ] **Step 2: Cài đặt `core/src/commands/*.rs` và nối vào `core/src/lib.rs`**

Khởi tạo SQLite tại `app.path().app_data_dir()/fstore.db`, đăng ký `tauri_plugin_dialog::init()`, quản lý `Database` qua `app.manage(AppState { db })`, đăng ký toàn bộ command handler trong `tauri::generate_handler![...]`.

- [ ] **Step 3: Chạy `cargo test` và `cargo check` xác nhận 0 lỗi, 0 warning và commit**

Commit: `git add core/src/commands core/src/lib.rs && git commit -m "feat(core): wire Tauri IPC commands and AppData SQLite state"`

---

## Task 8: Frontend Foundation — Dialog Plugin, shadcn/ui Primitives, Types & Zustand Stores

**Files:**
- Modify: `package.json`, `ui/index.css`
- Create: `ui/components/ui/{tabs,table,input,select,dialog,checkbox,tooltip,separator,scroll-area,alert}.tsx`
- Create: `ui/types/fstore.ts`, `ui/lib/tauri.ts`
- Create: `ui/store/useNavigationStore.ts`, `ui/store/useReconcileStore.ts`, `ui/store/useConfigStore.ts`
- Delete: `ui/store/useAppStore.ts` (thay bằng 3 store theo domain)

**Interfaces:**
- Consumes: `@tauri-apps/api/core`, `@tauri-apps/plugin-dialog`, `zustand`, `radix-ui`, `lucide-react`.
- Produces: Typed `api.*` wrappers trong `ui/lib/tauri.ts` khớp 1-1 với Task 7; 3 Zustand stores quản lý trạng thái điều hướng, quy trình 3 bước đối chiếu (files, result, overrides, discrepancy notes, auto-draft sync, search/filter), và cấu hình SKU.

- [ ] **Step 1: Cài `@tauri-apps/plugin-dialog` và thêm các component shadcn/ui cần thiết**

Run: `npm.cmd install @tauri-apps/plugin-dialog` và cài/tạo 10 component chuẩn trong `ui/components/ui/`.

- [ ] **Step 2: Tạo `ui/types/fstore.ts` và `ui/lib/tauri.ts`**

Định nghĩa TypeScript types khớp chính xác từng trường JSON (camelCase / snake_case đồng bộ với `#[serde(rename_all = "camelCase")]` ở Rust!) và wrappers chọn/lưu file native `.xlsx`.

- [ ] **Step 3: Tạo 3 Zustand stores (`useNavigationStore`, `useReconcileStore`, `useConfigStore`)**

Trong `useReconcileStore`: có action `applyOverride(itemId, field, value, reason)` tính lại `diff` tức thì trên client + tự debounce lưu draft qua `api.saveDraft`, và action `confirmMiskeyPair(posItemId, negItemId)` tự điền lý do bấm nhầm cho cả 2 dòng.

- [ ] **Step 4: Chạy `npm.cmd run build` kiểm tra TypeScript strict pass & commit**

Commit: `git add package.json package-lock.json ui/ && git commit -m "feat(ui): add Tauri bridge, shadcn primitives, types, and Zustand stores"`

---

## Task 9: Multi-Module App Shell & Sidebar Layout

**Files:**
- Create: `ui/components/layout/AppShell.tsx`, `ui/components/layout/Sidebar.tsx`, `ui/components/layout/Header.tsx`
- Modify: `ui/App.tsx`

**Interfaces:**
- Consumes: `useNavigationStore`, `useReconcileStore`.
- Produces: Layout desktop đa module với Sidebar gồm 3 module active (*Đối chiếu hàng ngày*, *Danh mục & Quy tắc SKU*, *Lịch sử đối chiếu*) và 3 mục quy hoạch (*Bắt lỗi POS — Phase 2*, *Note lệch — Phase 2*, *Hủy bánh bếp — Phase 3* dạng disabled badge), kèm Header hiển thị tên cửa hàng, ngày đối chiếu hiện tại và chỉ báo nháp chưa chốt.

- [ ] **Step 1: Cài đặt `Sidebar.tsx`, `Header.tsx`, `AppShell.tsx` và nối vào `ui/App.tsx`**

- [ ] **Step 2: Chạy `npm.cmd run build` xác nhận compile sạch và commit**

Commit: `git add ui/components/layout ui/App.tsx && git commit -m "feat(ui): build multi-module desktop AppShell and Sidebar"`

---

## Task 10: Step 1 Import Screen + Unified Multi-File Drag-and-Drop

**Files:**
- Create: `ui/features/reconcile/ReconcilePage.tsx`, `ui/features/reconcile/Step1Import.tsx`

**Interfaces:**
- Consumes: `useReconcileStore`, `api.inspectInputFiles`, `api.previewMasterWorkbook`, `api.runReconciliation`, Tauri native file drop event (`getCurrentWebview().onDragDropEvent`).
- Produces: Màn hình Bước 1 theo đúng Spec §6.2:
  - Chọn `Ngày đối chiếu`.
  - **Unified Multi-File Drop Zone** trên cùng: kéo thả nhiều file `.xlsx` cùng lúc (hoặc bấm "Chọn nhiều file") → gọi `inspectInputFiles` → tự phân loại vào đúng 5 ô; file không nhận diện được hiển thị chip cảnh báo cho gán thủ công.
  - Chọn nguồn Master & Tồn trước: Chế độ A (Excel tổng tháng + dropdown chọn Sheet + dropdown chọn Block ngày nguồn, hiển thị rõ nếu có block trùng như `20/12`) vs Chế độ B (SQLite phiên chốt gần nhất + banner cảnh báo vàng nếu hở ngày).
  - 4 ô báo cáo ngày có thể thêm/xóa/thay file độc lập (hỗ trợ nhiều file Nhập kho & Xuất hủy, badge cảnh báo lệch ngày nếu ngày trong file khác `Ngày đối chiếu`).

- [ ] **Step 1: Cài đặt `ReconcilePage.tsx` (stepper 3 bước) và `Step1Import.tsx`**

- [ ] **Step 2: Chạy `npm.cmd run build` kiểm tra compile sạch và commit**

Commit: `git add ui/features/reconcile && git commit -m "feat(ui): implement Step 1 import with unified multi-file drop zone"`

---

## Task 11: Step 2 Reconcile Workspace (Table, Overrides, Discrepancy `+k/-k` & Warnings V1–V3)

**Files:**
- Create: `ui/features/reconcile/Step2Workspace.tsx`, `ui/features/reconcile/ReconcileTable.tsx`, `ui/features/reconcile/DiscrepancyTab.tsx`, `ui/features/reconcile/WarningsTab.tsx`

**Interfaces:**
- Consumes: `useReconcileStore`, `useConfigStore`, `api.upsertSkuAlias`, `api.upsertMasterItem`, `api.upsertExclusionRule`, `api.runReconciliation`.
- Produces: Màn hình Bước 2 theo Spec §6.3:
  - KPI strip (`Tổng mã`, `Khớp = 0`, `Lệch ≠ 0`, `Cảnh báo DL`).
  - `ReconcileTable`: tìm nhanh mã/tên, lọc `Tất cả / Chỉ lệch / Đã sửa tay`, badge màu chuẩn (`Đỏ >0`, `Vàng <0`, `Xanh =0`), tooltip breakdown cho ô bán gộp 0₫ hoặc gộp từ Alias (`VN102159`), **inline edit** 5 cột số lượng kèm màu cam dịu `#F4B084`, nhập lý do & nút Hoàn tác số gốc.
  - `DiscrepancyTab` (V4): card gợi ý cặp bấm nhầm `+k / -k` với nút **1-click "Xác nhận bấm nhầm"**, danh sách mã lệch với dropdown lý do nhanh + ô ghi chú.
  - `WarningsTab` (V1–V3): tách 3 khối gọn — V1 Số thập phân/BOM (nút nhảy tới dòng sửa tay), V2 Lệch tên–mã (so sánh 2 bên + nhắc cập nhật file chuẩn), V3 Mã bánh mới (nhánh A nút **1-click "Gắn Alias & Tính lại"**; nhánh B nút "Thêm vào Master" / "Gắn Alias thủ công" / "Loại trừ").

- [ ] **Step 1: Cài đặt `Step2Workspace.tsx`, `ReconcileTable.tsx`, `DiscrepancyTab.tsx`, `WarningsTab.tsx`**

- [ ] **Step 2: Chạy `npm.cmd run build` kiểm tra compile sạch và commit**

Commit: `git add ui/features/reconcile && git commit -m "feat(ui): implement Step 2 reconciliation table, overrides, and V1-V4 tabs"`

---

## Task 12: Step 3 Export, History & SKU Config Screens + Full End-to-End Verification

**Files:**
- Create: `ui/features/reconcile/Step3Export.tsx`
- Create: `ui/features/history/SessionHistoryPage.tsx`, `ui/features/history/SessionDetailDrawer.tsx`
- Create: `ui/features/config/ConfigPage.tsx`, `ui/features/config/MasterListTab.tsx`, `ui/features/config/AliasMappingTab.tsx`, `ui/features/config/ExclusionRulesTab.tsx`
- Modify: `ui/App.tsx`

**Interfaces:**
- Consumes: toàn bộ `api.*` commands từ Task 7, `useReconcileStore`, `useConfigStore`, `useNavigationStore`.
- Produces:
  - `Step3Export`: chọn Chế độ A (nối tiếp bản sao Excel gốc, dialog hỏi Ghi đè hay Tạo block mới nếu ngày đã có, checkbox ghi `NOTE LỆCH THÁNG <MM>`) hoặc Chế độ B (xuất sạch từ SQLite), native Save dialog, nút **Chốt phiên & Xuất Excel**, hiển thị kết quả + nút **Mở thư mục**.
  - `SessionHistoryPage` & `SessionDetailDrawer`: danh sách các ngày đã chốt, xem chi tiết, xuất lại Excel, nút **"Mở lại để sửa"** (hiện cảnh báo khi mở sửa ngày cũ hơn ngày chốt gần nhất).
  - `ConfigPage`: 3 tab đầy đủ CRUD cho Master List (kèm nút Import đồng bộ từ Excel), SKU Alias Mapping (hiển thị sẵn `VN102159 -> VN201074` + ghi chú `VN201075`), và Quy tắc loại trừ (5 loại kèm giải thích Master Left Join chạy trước).

- [ ] **Step 1: Cài đặt `Step3Export.tsx`, `features/history/*`, `features/config/*`, nối toàn bộ route vào `ui/App.tsx`**

- [ ] **Step 2: Chạy kiểm thử toàn bộ (Rust tests + Frontend build + Tauri dev smoke test)**

Run:
1. `cd core; cargo test` → Expected: 100% PASS (bao gồm `milestone0_poc` và `dec28_integration`).
2. `npm.cmd run build` → Expected: 0 TS errors, Vite production bundle sạch.
3. `cd core; cargo check` → Expected: 0 errors.

- [ ] **Step 3: Commit hoàn thiện Phase 1.0**

Commit: `git add ui/ && git commit -m "feat(ui): complete Step 3 export, history, and SKU config screens"`
