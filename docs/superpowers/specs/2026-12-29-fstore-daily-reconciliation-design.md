# fstore — Tài Liệu Phân Tích Nghiệp Vụ & Thiết Kế Sản Phẩm (PRD / Design Spec)

- **Ngày lập**: 29/12/2026
- **Dự án**: `fstore` (Desktop App — Tauri v2 Rust Core + React 19 + TypeScript + shadcn/ui + Zustand)
- **Phạm vi tài liệu**: Kiến trúc nền tảng đa chức năng + Đặc tả chi tiết **Phase 1: Chức năng Báo cáo Đối chiếu Chênh lệch Hàng bán trong ngày**
- **Tình trạng**: Chờ duyệt trước khi lập kế hoạch triển khai chi tiết (`writing-plans`) và viết code.

---

## 1. Tóm tắt bài toán & Mục tiêu sản phẩm (Intent & Why)

### 1.1 Bối cảnh hiện tại
Cuối mỗi ngày tại cửa hàng (**PARIS BAGUETTE - Sky Garden**), nhân viên phải mất nhiều thời gian ghép thủ công 5 file Excel bằng `VLOOKUP` và copy/paste để tính cột `CHÊNH LỆCH` cho ~142 mã sản phẩm bán ra. Quy trình thủ công đang gặp 4 nhóm vấn đề thực tế đã kiểm chứng trên dữ liệu ngày 28/12/2026:
1. **Dữ liệu web POS/ERP không đồng nhất**: File bán hàng (`accounting_general_item`) tách cùng 1 mã hàng thành nhiều dòng theo mức giá (hàng bán thường vs combo/tặng 0₫); file Nhập/Xuất trộn lẫn nguyên vật liệu, bột, đồ uống, hàng B2B; một số mặt hàng lệch mã giữa POS và Kho/CK (vd `VN102159` ↔ `VN201074`); hệ thống xuất kho thỉnh thoảng phát sinh lỗi định lượng BOM gây ra số lẻ thập phân (`139.584`, `48,000`).
2. **Thao tác Excel thủ công dễ sai sót**: Dễ tráo mã–tên (`VN102416`↔`VN102417`), quên cộng dòng 0₫ khi `VLOOKUP`, quên thêm mã bánh mùa vụ mới vào `Sheet2`, gõ sai ngày/tháng (`14/13/2026`, trùng block ngày `20/12`), hoặc mã viết thường (`vn102378`).
3. **Khó rà soát nguyên nhân lệch**: Khi có nhiều dòng `CHÊNH LỆCH ≠ 0`, nhân viên phải dò mắt thủ công để tìm các cặp bấm nhầm đối xứng (`+k` / `-k`, ví dụ cặp Cookie, cặp Loaf bread).
4. **Định hướng mở rộng**: Cửa hàng sẽ cần thêm các chức năng khác trong cùng một app (bắt lỗi nâng cao, theo dõi `NOTE LỆCH` dài ngày, quản lý `HỦY BÁNH BẾP`, báo cáo tổng hợp tháng).

### 1.2 Mục tiêu (Goals — Phase 1)
- Tự động hóa hoàn toàn quy trình đối chiếu tồn–nhập–bán–hủy–tồn cuối cho một ngày làm việc trong **< 2 phút** (từ lúc kéo thả file tới lúc xuất Excel).
- Đảm bảo tính chính xác tuyệt đối theo công thức:
  $$\text{Chênh lệch} = \text{Tồn ngày hôm trước} + \text{Tổng hợp nhập} - \text{Số lượng bán} - \text{Số lượng xuất hủy} - \text{Tồn cuối ngày}$$
- Tự động hóa toàn bộ chuẩn hóa mã (`TRIM + UPPER`), gom tổng (`GROUP BY SUM`), ánh xạ SKU POS↔Kho (`SKU Alias Mapping`), và lọc tự động theo Master List (`Left Join`).
- Phát hiện và cảnh báo sớm 4 loại bất thường ngay trong luồng đối chiếu (số thập phân, sai/tráo tên–mã, mã bánh mới chưa có trong Master, và danh sách lệch kèm gợi ý cặp bấm nhầm `+k / -k`).
- Xuất file Excel **giữ nguyên 100% các sheet và ngày trước đó** của file cửa hàng (`PHIẾU CHÊNH LỆCH SP BÁN.xlsx`) khi nối tiếp ngày mới, đồng thời hỗ trợ xuất báo cáo độc lập từ dữ liệu lưu trong app.
- Xây nền tảng **đa module + SQLite cục bộ** sạch sẽ để mở rộng sang Phase 2+ mà không phải đập đi xây lại.

### 1.3 Ngoài phạm vi Phase 1 (Non-Goals)
- **Không** tự động đăng nhập / cào dữ liệu trực tiếp từ trang web POS/ERP (nhân viên vẫn tải file `.xlsx` như hiện tại rồi kéo thả vào app).
- **Không** làm module "Bắt lỗi nâng cao" ở Phase 1 (vd: đối chiếu từng hóa đơn POS lỗi voucher `MINI CASTELLA`, quy trình duyệt/đóng `NOTE LỆCH` liên nhiều ngày, quản lý chi tiết `HỦY BÁNH BẾP`, đa cửa hàng đồng bộ cloud) — các mục này được quy hoạch cho **Phase 2+**.
- **Không** xóa hay sửa đè trực tiếp lên file Excel gốc của người dùng mà không tạo file output mới (luôn xuất ra file mới hoặc bản sao có hậu tố/đường dẫn người dùng chọn).

### 1.4 Tiêu chí thất bại cần tránh (Anti-Goals)
- **Sai số âm thầm (Silent Data Loss)**: Bỏ sót dòng bán 0₫, bỏ sót mã viết thường (`vn102378`), hoặc âm thầm bỏ qua mã bánh mới không báo cho nhân viên.
- **Hỏng file Excel của cửa hàng**: Xuất file làm mất công thức cũ, mất format/merge của các ngày trước, hoặc mất các sheet `NOTE LỆCH` / `HỦY BÁNH BẾP`.
- **Giao diện phức tạp như phần mềm kế toán**: Nhân viên cửa hàng làm việc lúc ~23h59 cuối ca — thao tác phải trực quan theo từng bước rõ ràng, tiếng Việt dễ hiểu, cảnh báo nổi bật bằng màu sắc đồng nhất với quy ước hiện tại (`Đỏ = Mất/Thiếu (>0)`, `Vàng = Dư (<0)`, `Xanh = Khớp (=0)`).

---

## 2. Lộ trình sản phẩm (Product Roadmap — Đa chức năng)

App sử dụng kiến trúc **Sidebar đa module**, cho phép bật từng chức năng theo giai đoạn:

| Giai đoạn | Module / Chức năng | Trạng thái |
|---|---|---|
| **Milestone 0 (PoC Gate — 1–2 giờ)** | **Kiểm chứng kỹ thuật `umya-spreadsheet` round-trip** trên file Excel thực của cửa hàng (mở file thật → chèn thử block 6 cột + 1 dòng Master mới + 1 dòng `NOTE LỆCH` phẳng → kiểm tra mở sạch trên Microsoft Excel, không lỗi repair/hỏng merge/công thức) | **Bắt buộc trước khi code Phase 1.0** |
| **Phase 1.0 (MVP — Hiện tại)** | **1. Đối chiếu hàng bán trong ngày** (Nạp 4–5 file có kéo thả gộp tự phân loại → Tính toán & Validation V1–V4 → Chỉnh ngoại lệ & Ghi log → Xuất Excel nối tiếp vào sheet `THÁNG <MM>` có sẵn hoặc xuất sạch từ SQLite)<br>**2. Danh mục & Quy tắc SKU** (Master List, SKU Alias Mapping POS↔Kho, Quy tắc loại trừ)<br>**3. Lịch sử đối chiếu** (Xem lại các ngày đã chốt trong SQLite, tải lại / xuất lại Excel) | **Triển khai ngay sau Milestone 0** |
| **Phase 1.1 (Nâng cấp ngắn)** | **Tự động tạo sheet tháng mới (`THÁNG <MM>`) khi sang ngày 01 đầu tháng** (clone tiêu đề `A1:I4`, Master rows `A5:C...`, freeze panes, mang tồn cuối tháng trước sang — phụ thuộc kết quả Milestone 0 PoC) | Ngay sau Phase 1.0 |
| **Phase 2 (Tiếp theo)** | **4. Bắt lỗi nâng cao & Truy vết POS** (Kiểm tra lỗi bill/voucher, kiểm tra lịch sử lệch kéo dài chưa xử lý, phát hiện bất thường tỉ lệ hủy/bán)<br>**5. Sổ Note lệch liên ngày** (Theo dõi trạng thái `Chưa xử lý` / `Đã xử lý` / bù trừ giữa các ngày) | Quy hoạch sẵn vị trí trên Sidebar (chưa code) |
| **Phase 3 (Mở rộng)** | **6. Quản lý Hủy bánh bếp** & **Báo cáo tổng hợp tháng** (Tự động điền bảng `D:I` tổng hợp tháng, biểu đồ tỷ lệ hủy/lệch) | Quy hoạch tương lai |

---

## 3. Lựa chọn Kiến trúc (Approaches & Quyết định)

Đã cân nhắc 3 phương án kiến trúc trên nền tảng sẵn có (`core/` Tauri v2 Rust + `ui/` React/shadcn/Zustand):

1. **Hướng 1 — Excel-First (chỉ lưu JSON cấu hình)**:
   - *Đánh đổi*: Đơn giản nhất nhưng ngày nào cũng bắt buộc nạp file Excel tổng, không có dữ liệu lịch sử để làm nền cho Phase 2 (bắt lỗi nâng cao, theo dõi Note lệch liên ngày).
2. **Hướng 2 — DB-First (SQLite là nguồn duy nhất, xuất file Excel tạo mới từ đầu)**:
   - *Đánh đổi*: Thao tác nhanh nhất nhưng nếu cửa hàng vẫn dùng chung 1 file Excel tổng có các sheet thủ công (`NOTE LỆCH`, `HỦY BÁNH BẾP`) thì file xuất mới sẽ làm mất dữ liệu thủ công ngoài app.
3. **Hướng 3 — Hybrid: SQLite cục bộ + Hỗ trợ đọc/ghi nối tiếp trực tiếp file Excel gốc *(ĐÃ CHỌN)***:
   - *Lý do*: Phù hợp nhất với mục tiêu app đa chức năng (cần SQLite lưu lịch sử & cấu hình SKU lâu dài) đồng thời **không gây đứt gãy quy trình Excel** tại cửa hàng (có thể lấy Tồn hôm trước từ file Excel tháng đang chạy dở VÀ xuất file nối tiếp giữ nguyên 100% các sheet cũ).
   - *Đề xuất kỹ thuật của builder/PM*: Toàn bộ logic đọc Excel (`calamine`), engine đối chiếu/validation, ghi nối tiếp Excel (`umya-spreadsheet`), xuất Excel sạch (`umya-spreadsheet` hoặc `rust_xlsxwriter`), và lưu trữ (`rusqlite` bundled) nằm trọn trong **Rust `core/`** để tốc độ tức thì (< 500ms), không phụ thuộc cài thêm runtime ngoài, và dễ viết unit test kiểm chứng bằng chính bộ dữ liệu mẫu ngày 28/12/2026.
   - **Cổng kiểm chứng bắt buộc (Milestone 0 / Spike — 1–2 giờ trước khi code toàn bộ Phase 1.0)**: File Excel thực tế của cửa hàng chứa ~60 vùng merge cell trên `THÁNG 12`, external link trên `Sheet2`, ô `#REF!` ở các sheet cũ, và pha trộn màu theme/RGB. Vì vậy phải chạy PoC nhỏ mở file `_DONE` thực bằng `umya-spreadsheet`, chèn thử 1 block 6 cột + 1 dòng Master mới + 1 dòng `NOTE LỆCH` phẳng, lưu ra file `.xlsx` mới và **kiểm tra mở trực tiếp trên Microsoft Excel không hiện cảnh báo Repair/Corruption**, đồng thời giữ nguyên toàn bộ sheet/công thức/merge cũ.
     - *Phương án dự phòng (Contingency Plan) nếu `umya-spreadsheet` gặp lỗi round-trip*:
       - **Plan B1**: Dùng `zip` + `quick-xml` trong Rust để vá trực tiếp (surgical OOXML patch) chỉ riêng XML của sheet đích (`THÁNG <MM>` & `NOTE LỆCH`), giữ nguyên byte-for-byte toàn bộ các sheet và relationship khác.
       - **Plan B2**: Phát hành Phase 1.0 với Chế độ B xuất Excel sạch (`rust_xlsxwriter`) kèm sheet 6 cột chuẩn để nhân viên copy-paste 1 lần vào file tổng, trong khi hoàn thiện OOXML surgical patch ở Phase 1.1.

---

## 4. Luồng Nghiệp Vụ & Trải Nghiệm Người Dùng (User Flow)

### 4.1 Sơ đồ luồng tổng thể (End-to-End Flow)

```mermaid
flowchart TD
    Start["Mở App fstore - Đối chiếu hàng ngày"] --> Step1["BƯỚC 1: Nạp dữ liệu ngày đối chiếu"]

    subgraph InputSources["1. Nguồn dữ liệu đầu vào"]
        S0["Master List và Tồn hôm trước: File Excel tổng tháng hoặc SQLite"]
        S1["File Nhập kho .xlsx (1 hoặc nhiều file)"]
        S2["File Bán hàng POS accounting_general_item .xlsx"]
        S3["File Xuất hủy .xlsx (1 hoặc nhiều file)"]
        S4["File Kiểm kê cuối ngày .xlsx"]
    end

    Step1 --> InputSources
    InputSources --> Run["Bấm Chạy đối chiếu"]
    Run --> Engine["RUST CORE ENGINE: Parse - TRIM UPPER - Alias - GROUP BY SUM - Left Join - 4 Validators"]

    Engine --> Step2["BƯỚC 2: Kết quả và Xử lý cảnh báo"]

    subgraph ReviewScreen["2. Rà soát và Xử lý ngoại lệ"]
        V1["Tab Cảnh báo V1-V3: Số thập phân, Lệch tên-mã, Mã bánh mới / Alias"]
        V2["Tab Lệch khác 0 (V4): Đỏ thiếu / Vàng dư, Gợi ý cặp bấm nhầm +k/-k, Ghi log"]
        V3["Bảng đối chiếu 142 dòng: Lọc nhanh, Sửa tay trực tiếp và tự tính lại"]
    end

    Step2 --> ReviewScreen
    ReviewScreen -->|"Thêm Alias hoặc Master -> Tính lại"| Engine
    ReviewScreen --> Step3["BƯỚC 3: Chốt phiên và Xuất Excel"]

    subgraph ExportStage["3. Lưu và Xuất báo cáo"]
        SaveDB["Lưu phiên đối chiếu và Log chênh lệch vào SQLite"]
        Ex1["Xuất A Mặc định: Nối 6 cột ngày mới vào bản sao Excel gốc và tùy chọn NOTE LỆCH"]
        Ex2["Xuất B: Xuất báo cáo sạch theo ngày hoặc tháng từ SQLite"]
    end

    Step3 --> SaveDB --> Ex1
    SaveDB --> Ex2
```

### 4.2 Luồng tương tác giữa UI và Rust Core (Sequence)

```mermaid
sequenceDiagram
    actor User as Nhân viên cửa hàng
    participant UI as React + Zustand (ui/)
    participant Core as Tauri Rust Core (core/)
    participant DB as SQLite (AppData)

    User->>UI: Chọn ngày đối chiếu & thả các file .xlsx
    UI->>Core: inspect_input_file(file_type, path)
    Core-->>UI: Trả về danh sách sheet, ngày phát hiện trong file, số dòng, cảnh báo định dạng
    User->>UI: Bấm "Chạy đối chiếu"
    UI->>Core: run_reconciliation(request)
    Core->>DB: Đọc SKU Alias Mapping, Exclusion Rules, Master List (nếu dùng chế độ SQLite)
    Core->>Core: Parse -> TRIM/UPPER -> Alias -> GROUP BY SUM -> Left Join -> 4 Validators
    Core-->>UI: ReconciliationResult (rows, summary, warnings[], pair_suggestions[])
    User->>UI: Xử lý cảnh báo (1-click lưu Alias / thêm Master / sửa tay số lượng / ghi Note)
    alt Có thay đổi Alias hoặc Master List
        UI->>Core: save_sku_alias / upsert_master_item -> run_reconciliation lại
    end
    User->>UI: Bấm "Chốt phiên & Xuất Excel"
    UI->>Core: finalize_and_export(session, export_options)
    Core->>DB: Lưu session, items, overrides, discrepancy_logs
    Core->>Core: Ghi file Excel output (.xlsx) với công thức & màu sắc chuẩn
    Core-->>UI: Trả về đường dẫn file output + nút "Mở thư mục"
```

---

## 5. Đặc tả Chi tiết Quy tắc Nghiệp vụ & Dữ liệu (Business Rules)

### 5.1 Đặc tả nhận diện cấu trúc 5 nguồn file Excel

| # | Loại file | Sheet mục tiêu (mặc định, cho phép chọn lại) | Dòng bắt đầu dữ liệu | Cột Mã hàng *(fallback)* | Cột Tên hàng *(fallback)* | Cột Số lượng *(fallback)* | Cột bổ sung phục vụ lọc/kiểm tra |
|---|---|---|---|---|---|---|---|
| 1 | **File Tổng tháng** (`PHIẾU CHÊNH LỆCH SP BÁN.xlsx`) | Tự chọn sheet tên `THÁNG <MM>` gần nhất | Dòng `5` (header ở dòng 1–4) | Cột `A` (`item_id`) | Cột `B` (`item_name`) | Cột `TỒN CUỐI NGÀY` của block ngày nguồn (cột thứ 5 trong mỗi block 6 cột bắt đầu từ `J`) | Cột `C` (`unit_id`). **Quy tắc đọc ngày của từng block**: **luôn ưu tiên đọc ngày từ Dòng 2, cột thứ 2 của block 6 cột** (`K2, Q2, ..., FW2`, luôn chứa Excel `datetime` hợp lệ); chỉ fallback sang Dòng 1 (`J1, P1, ..., FV1`) khi Dòng 2 trống hoặc không parse được *(tránh lỗi đảo tháng/ngày kiểu Mỹ và lỗi gõ nhầm `14/13/2026`–`17/13/2026` ở Dòng 1)* |
| 2 | **Báo cáo Nhập kho** (`BAO_CAO_TONG_HOP_NHAP_KHO...`) — *nhiều file* | `Dữ liệu` (hoặc sheet đầu) | Dòng `5` (header dòng 3–4, bỏ dòng tổng cuối khi cột `G` rỗng) | Cột `G` (`Hàng hoá -> Mã`) | Cột `H` (`Hàng hoá -> Tên`) | Cột `O` (`ĐVT chính -> Số lượng`) | Cột `I`/`J` (`Nhóm hàng hoá`), Cột `M` (`Mã ĐVT`), dòng `2` (`Từ ngày - Đến ngày`) |
| 3 | **Báo cáo Bán hàng POS** (`accounting_general_item...`) | Sheet đầu tiên (`180424-PARIS BAGUETTE - Sky Ga`; *bỏ qua sheet `Tất cả cửa hàng` trừ khi user chọn*) | Dòng `3` (header dòng 2, bỏ dòng tổng cuối khi cột `A` là `-` hoặc rỗng) | Cột `A` (`Mã hàng`) | Cột `B` (`Tên hàng`) | Cột `F` (`Số lượng`) | Cột `C`/`D` (`Nhóm món` / `Loại món`), **Cột `K` (`Giá bán`)** để nhận biết dòng 0₫ *(lưu ý: Cột `L` là `Thành tiền`; trên Sheet 2 `Tất cả cửa hàng` các cột dịch sang phải +1 do có thêm cột `A = Cửa hàng`)*, dòng `1` (ngày báo cáo) |
| 4 | **Báo cáo Xuất hủy** (`BAO_CAO_TONG_HOP_XUAT_KHO...`) — *nhiều file* | `Dữ liệu` (hoặc sheet đầu) | Dòng `5` (header dòng 3–4, bỏ dòng tổng cuối khi cột `G` rỗng) | Cột `G` (`Hàng hoá -> Mã`) | Cột `H` (`Hàng hoá -> Tên`) | Cột `O` (`ĐVT chính -> Số lượng`) | Cột `B` (`Sản phẩm -> Mã`) & Cột `F` (`Số lượng sản phẩm`) để phát hiện dòng bung NVL lỗi BOM như `VN102416` = 48,000; Cột `I`/`J` (`Nhóm hàng hoá`) |
| 5 | **Kiểm kê cuối ngày** (`FILE_NHAP_MAU_KIEM_KE_DAILY.xlsx`) | `Dữ liệu dùng để import` (hoặc sheet có dòng 2 chứa `item_id`) | Dòng `3` | Cột `A` (`item_id`) | Cột `B` (`item_name`) | Cột `D` (`quantity`) | Cột `C` (`unit_id`) |

> **Quy tắc định vị cột bắt buộc (Header-Name Primary + Positional Fallback)**: Parser **bắt buộc ưu tiên dò cột theo tên header chuẩn hóa** (khớp tên cột như `"Mã hàng"`, `"Tên hàng"`, `"Số lượng"`, `"Giá bán"`, `"Thành tiền"`, `"item_id"`, `"quantity"`, và header 2 tầng như `"Hàng hoá" + "Mã"`, `"Đơn vị tính chính" + "Số lượng"`), chỉ dùng vị trí cột (`A, B, F, K...`) trong bảng trên làm fallback khi header bị đổi tên/rỗng. Nhờ đó parser chịu được cả trường hợp chọn Sheet 2 `Tất cả cửa hàng` (bị dịch +1 cột) và báo lỗi rõ ràng ngay khi nhân viên tải nhầm file (ví dụ thả file Bán hàng vào ô Nhập kho). Nếu phát hiện ngày trong tiêu đề file khác với `Ngày đối chiếu` đã chọn, hiện banner cảnh báo màu vàng (vẫn cho phép tiếp tục nếu nhân viên xác nhận).

### 5.2 Quy tắc chuẩn hóa, đồng bộ Master List & tính toán cốt lõi (Core Pipeline)

0. **Quy tắc nguồn chuẩn Master List & đồng bộ Chế độ A (Excel) ↔ SQLite *(Quyết định PM/BA)***:
   - **Chế độ A (Nạp file Excel tổng tháng)**: Sheet `THÁNG <MM>` được chọn là **nguồn gốc về danh sách dòng và thứ tự dòng** (`excel_row_index`) để đảm bảo ghi nối tiếp Excel không bao giờ xê dịch dòng lịch sử. Metadata bổ sung như `product_group` sẽ đọc bổ trợ từ SQLite nếu đã có. Các mã đang bị tắt (`is_active = false`) trong SQLite nếu vẫn tồn tại trên sheet Excel tháng hiện tại sẽ vẫn được giữ dòng (số liệu `0`) để không gãy cấu trúc Excel.
   - **Tự động đồng bộ khi Chốt phiên**: Khi bấm **Chốt phiên**, toàn bộ Master items từ phiên Chế độ A (bao gồm cả mã mới thêm qua V3) sẽ được tự động `UPSERT` vào bảng `master_items` trong SQLite để Chế độ B luôn có dữ liệu mới nhất mà không cần thao tác import lại.
   - **Chế độ B (Lấy từ SQLite)**: Lấy toàn bộ dòng `is_active = true` trong `master_items` sắp xếp theo `sort_order`, lấy `prev_stock` từ `closing_final` của phiên `FINALIZED` gần nhất trước `reconcile_date`. Nếu bị hở ngày (ví dụ chốt ngày 28/12 nhưng phiên gần nhất là 26/12), app **hiển thị banner cảnh báo vàng rõ ràng nhưng vẫn cho phép chạy** (không chặn nhân viên làm việc cuối ca).

1. **Chuẩn hóa khóa chính (`normalize_code`)**:
   - Mọi `item_id` ở Master List và cả 4 file báo cáo đều chạy `trim().to_uppercase()` (xử lý triệt để các lỗi như `vn102378` → `VN102378`, hoặc mã có khoảng trắng đầu/cuối).
   - Loại bỏ dòng rỗng và dòng tổng cộng (`item_id` rỗng hoặc bằng `"-"`).
2. **Áp dụng SKU Alias Mapping (`resolve_alias`)**:
   - Trước khi gom tổng, tra bảng `sku_aliases(source_code -> target_master_code)`:
     - Cấu hình mặc định cài sẵn từ dữ liệu thực tế: `VN102159` (`CARAMEL WALNUT POUND CAKE`) → `VN201074` (`(CK) SEMI CARAMEL WALNUT POUND CAKE`).
     - *Lưu ý xác minh bổ sung*: Kiểm tra mã bán POS tương ứng của **`VN201075` (`(CK) SEMI CHOCOLATE POUND CAKE`)** từ báo cáo bán hàng các ngày có phát sinh bán để cân nhắc cài sẵn (pre-seed) thêm cặp alias này vào `sku_aliases` cùng với `VN201074` (nếu chưa có sẵn, bộ gợi ý V3 theo tên bánh vẫn sẽ tự động phát hiện và cho gắn 1-click ngay lần đầu gặp).
     - Hỗ trợ đánh dấu nguồn áp dụng (`ALL` hoặc riêng `SALES` / `NHAP` / `XUAT` / `KIEMKE`) — mặc định `ALL`.
     - Ghi nhận lại chi tiết đóng góp (breakdown) để khi di chuột/click vào ô `Số lượng bán` của `VN201074`, nhân viên thấy rõ: `1 (từ mã POS VN102159)`.
3. **Gom tổng `GROUP BY item_id -> SUM(quantity)`**:
   - Áp dụng cho **tất cả 4 nguồn đầu vào** (kể cả khi nhân viên nạp 2–3 file Nhập kho hoặc 2–3 file Xuất hủy cùng lúc).
   - Với file Bán hàng (`accounting_general_item`), các dòng trùng mã khác giá (vd `VN100036`: 7 cái giá 35,000₫ + 2 cái giá 0₫) tự động cộng dồn thành `9`, đồng thời lưu metadata `has_zero_price_rows` / `line_count` để hiển thị tooltip kiểm tra.
   - Riêng file Kiểm kê cuối ngày: nếu 1 `item_id` bị lặp dòng bất thường trong file kiểm kê, **cộng tổng nhưng phát cảnh báo trùng mã** để nhân viên kiểm tra xem có ghi đúp không.
4. **Lọc tự động theo Master List (`Left Join`)**:
   - Tập kết quả lấy **Master List làm gốc** (giữ nguyên đúng thứ tự dòng của sheet tháng để khớp với bảng cửa hàng quen nhìn).
   - Mỗi dòng Master gắn 5 giá trị:
     - `prev_stock`: Tồn cuối ngày hôm trước (mặc định `0` nếu sản phẩm mới).
     - `nhap`: Tổng nhập khớp mã (mặc định `0`).
     - `ban`: Tổng bán khớp mã (mặc định `0`).
     - `xuat_huy`: Tổng xuất hủy khớp mã (mặc định `0`).
     - `closing_stock`: Tồn cuối ngày từ file Kiểm kê (mặc định `0` đối với bánh bán trong ngày không có trong file kiểm kê).
   - Tính:
     $$\text{diff} = \text{prev\_stock} + \text{nhap} - \text{ban} - \text{xuat\_huy} - \text{closing\_stock}$$
   - Toàn bộ mã không thuộc Master thuộc nhóm **Loại trừ tự động** sẽ tự động bị lọc bỏ sạch (vẫn có tab phụ *Đã lọc bỏ* dạng thu gọn để đối chiếu nếu cần). Lưu ý quan trọng: **Master List Left Join luôn thực thi trước mọi luật loại trừ**, vì vậy các mã đã nằm trong Master có tên chứa `(CK)` hoặc tiền tố `VN201` (như `VN201074`, `VN201075`) **không bao giờ** bị lọc bỏ; `exclusion_rules` chỉ áp dụng lên tập mã *chưa khớp Master* để tách hàng không liên quan khỏi cảnh báo V3 "mã bánh mới".
   - **Bộ quy tắc loại trừ mặc định (5 loại: `GROUP`, `CATEGORY`, `NAME_CONTAINS`, `CODE_PREFIX`, `CODE_EXACT`) *(đã kiểm chứng trên dữ liệu thực 28/12)***:
     - `GROUP` / `CATEGORY`: `RAWMATERIAL`, `MATERIAL`, `DOUGH`, `CKHCM`, `CK HCM`, `Drinks`, `COFFEE`, `TEA`, `OTHERS DRINK`, `Merchandise`, `NON FOOD (MERCH)`.
     - `NAME_CONTAINS`: `(B2B)`, **`(CK)`** *(bịt lỗ hổng các bán thành phẩm CK dùng tiền tố `VN201` như `VN201070`, `VN201115` khi thiếu cột nhóm hoặc đối chiếu với file không có cột nhóm như Kiểm kê)*.
     - `CODE_PREFIX` *(bắt các mã NVL/bột bị ERP gắn nhầm nhóm `Pastry`/`Breads` như `MY500014P`, `MY500025B` hoặc để trống nhóm như `VN601869`–`VN601872`)*: `MY5` (bột đông lạnh/dough), `VN200` (bán thành phẩm CK), `VN6` (nguyên vật liệu), `VN7`, `VN8` (bao bì/tem nhãn), `P0` (nước/NVL).

### 5.3 Đặc tả 4 Cơ chế Cảnh báo & Gợi ý (Validation & Exception Handling)

#### (V1) Cảnh báo Số thập phân & Lỗi BOM (`DECIMAL_QUANTITY` / `BOM_ANOMALY`)
- **Điều kiện 1**: Bất kỳ mã thành phẩm nào đã khớp vào Master List có `nhap`, `ban`, `xuat_huy`, hoặc `closing_stock` không phải số nguyên (`|q - round(q)| > 1e-6`).
- **Điều kiện 2 (Bắt sớm lỗi xuất kho kiểu `VN102416`)**: Trong file Xuất kho, nếu có mã Master xuất hiện ở cột `B` (`Sản phẩm -> Mã`) với `Số lượng sản phẩm` bất thường (ví dụ `> 500` hoặc kéo theo nhiều dòng nguyên liệu `RAWMATERIAL`/`MATERIAL` có số lẻ) dù không xuất hiện ở cột `G`, app cũng phát cảnh báo riêng cho mã đó (như trường hợp `VN102416` ngày 28/12 bị lỗi ERP 48,000!).
- **Hành động trên UI**: Hiển thị badge cảnh báo đỏ/cam ngay dòng đó + nút nhảy nhanh đến ô cần sửa tay.

#### (V2) Cảnh báo Lệch Tên – Mã hàng (`NAME_CODE_MISMATCH`)
- **Mục tiêu**: Phát hiện tình huống file nhân viên đưa vào bị sai mã / tráo tên (giống vụ `VN102416` ↔ `VN102417` trước khi sửa).
- **Thuật toán**: Với mỗi mã khớp giữa Master List và 4 file đầu vào, chuẩn hóa tên cả hai phía (`normalize_name`: bỏ tiền tố kích cỡ/kho như `(15)`, `(18)`, `(CK)`, `SEMI`, bỏ dấu câu/khoảng trắng thừa, chuẩn hóa chữ hoa, xử lý vài lỗi gõ phổ biến). Tính độ tương đồng từ khóa (Token Jaccard / Dice similarity):
  - Nếu độ tương đồng **< 0.45** (ví dụ `RED BEAN MOCHI MATCHA CREAM PASTRY` vs `PISTACHIO MATCHA CREAM TART` chỉ trùng 2/7 từ): phát cảnh báo **`Sai/Tráo tên so với mã`** kèm tên ở Master vs tên ở file nào, nhắc nhân viên kiểm tra cập nhật lại file chuẩn!
- **Hành động trên UI**: Hiển thị bảng so sánh 2 bên (Mã | Tên trên Master | Tên trong File nguồn | Gợi ý mã đúng nếu tên đó trùng với 1 mã khác trong Master).

#### (V3) Cảnh báo Mã bánh mới & Gợi ý ghép Alias theo Tên (`UNMAPPED_PRODUCT` & `ALIAS_SUGGESTION`)
- **Điều kiện**: Xét các mã có `quantity > 0` xuất hiện trong **bất kỳ nguồn nào trong 4 file** — **Nhập kho**, **Bán hàng**, **Xuất hủy** *(cột `G`)*, và **Kiểm kê cuối ngày** *(bắt được các mã mới chỉ xuất hiện ở Kiểm kê như 3 mã Mini Roll `VN102476`–`VN102478` ngày 28/12)* — mà **KHÔNG có trong Master List** và **KHÔNG khớp `exclusion_rules`** (không phải Drinks, Merchandise, B2B, hoặc prefix/nhóm NVL `MY5`/`VN200`/`VN6`/`VN7`/`VN8`/`P0`). Riêng file Kiểm kê không có cột nhóm hàng nên áp dụng `CODE_PREFIX` + `NAME_CONTAINS` + `CODE_EXACT`.
- **Phân nhánh thông minh theo tên bánh (như bạn đã chỉ rõ ở mục 2.3)**:
  1. **Nhánh A — Gợi ý SKU Alias (cùng loại bánh, khác mã POS/Kho)**:
     - So sánh `normalize_name(tên mã chưa khớp)` với `normalize_name(tên tất cả mã trong Master List)`.
     - Nếu độ tương đồng **≥ 0.65** (ví dụ `CARAMEL WALNUT POUND CAKE` ở `VN102159` khớp 100% sau khi bỏ `(CK) SEMI` với `VN201074` `(CK) SEMI CARAMEL WALNUT POUND CAKE`):
     - Đề xuất ngay: *"Có phải mã `VN102159` là mã bán của `VN201074` không?"* kèm nút **1-click "Gắn Alias & Tính lại"** (lưu vĩnh viễn vào bảng `sku_aliases` trong SQLite!).
  2. **Nhánh B — Mã bánh mới thật sự**:
     - Nếu không trùng tên bánh nào trong Master: cảnh báo *"Phát hiện mã bánh mới chưa có trong Master List"* kèm 3 nút lựa chọn:
       - **Thêm vào Master List** (thêm dòng mới ở cuối Master, tính lại ngay).
       - **Gắn vào 1 mã Master có sẵn (Alias)** (chọn thủ công từ dropdown tìm kiếm).
       - **Bỏ qua / Thêm vào danh sách loại trừ** (bỏ qua hôm nay hoặc bỏ qua vĩnh viễn).

#### (V4) Bảng Chênh lệch (`CHÊNH LỆCH ≠ 0`) & Gợi ý Ghép cặp Bấm nhầm (`+k / -k`)
- **Danh sách lệch**: Lọc toàn bộ mặt hàng có `diff ≠ 0`, phân loại rõ:
  - `diff > 0`: **Thiếu / Mất hàng** — badge **Đỏ** (`#FEE2E2` / chữ `#B91C1C`, xuất Excel tô `#FF0000`).
  - `diff < 0`: **Dư hàng** — badge **Vàng** (`#FEF9C3` / chữ `#854D0E`, xuất Excel tô `#FFFF00`).
- **Thuật toán Gợi ý Ghép cặp bấm nhầm (`suggest_miskey_pairs`)**:
  - Tìm các cặp `(item_A, item_B)` mà `item_A.diff > 0`, `item_B.diff < 0` và `item_A.diff == -item_B.diff` (khớp chính xác `+k` và `-k`), xếp hạng ưu tiên theo:
    1. **Cùng nhóm sản phẩm** (`product_group`: Cookie lẻ, Cookie Box, Loaf Bread, Donut, Sandwich, Salad, Short Cake, Whole Cake, Roll Cake, Pudding, Madeleine, Matcha...) — điểm cao nhất.
    2. **Độ tương đồng tên** (vd `MS. BEAR MADELEINE` ↔ `MR. BEAR MADELEINE`, `MEAT FLOSS BREAD` ↔ `MEAT FLOSS VEGETABLE BREAD ROLL`, `HOT DOG BREAD` ↔ `MAYO SAUSAGE BREAD`).
    3. **Cùng khoảng giá bán** (nếu có thông tin giá trong file `accounting_general_item` — thu ngân cực hay bấm nhầm 2 bánh đồng giá!).
  - Nếu có cặp tổng lệch gần triệt tiêu (`+a`, `-b` trong cùng nhóm), hiển thị ở mục *Gợi ý liên quan* (độ ưu tiên thấp hơn).
- **Ghi chú & Lưu log trực tiếp**:
  - Với mỗi cặp gợi ý: nút **1-click "Xác nhận bấm nhầm"** → tự động điền lý do `"Bấm nhầm với <tên món kia>"` cho cả 2 dòng và lưu vào `discrepancy_logs`.
  - Với các dòng lệch đơn lẻ: chọn nhanh lý do mẫu (*Bấm nhầm*, *Khách đặt trước*, *CK giao thiếu*, *Bếp SW lấy*, *Hủy sót*, *Lỗi POS*, *Chưa rõ lý do*) + ô ghi chú tự do.

### 5.4 Chỉnh sửa ngoại lệ trực tiếp trên bảng (Manual Override)
- Nhân viên có thể click trực tiếp vào các ô số lượng (`Tồn trước`, `Nhập`, `Bán`, `Xuất hủy`, `Tồn cuối`) của bất kỳ dòng nào để chỉnh tay (ví dụ ca `VN102416` ngày 28/12 bị lỗi ERP phải nhập tay `Nhập = 4`, `Tồn cuối = 3`).
- Hệ thống lưu song song **`original_value`** (từ file) và **`edited_value`** (giá trị sửa tay) + yêu cầu/gợi ý nhập **lý do ngắn** (vd *"Lỗi ERP xuất kho 48,000, nhập lại theo phiếu giấy"*).
- Ô đã sửa tay được đánh dấu bằng **chấm/viền cam** trên UI (và tô màu cam dịu dễ đọc **`#F4B084`** / ARGB `FFF4B084` khi xuất Excel để giữ chữ đen rõ nét), kèm nút **Hoàn tác về số gốc**.
- Cột `Chênh lệch` và bảng cảnh báo (V4) cập nhật **tức thì (real-time)** khi sửa.

### 5.5 Quy tắc Xuất file Excel & Vòng đời Phiên (Output & Session Lifecycle)

#### A. Vòng đời phiên làm việc (Session Lifecycle) *(Quyết định PM/BA)*
- **Tính duy nhất theo ngày bằng Partial Unique Index (không dùng `UNIQUE(reconcile_date)` mức bảng)**:
  - Cho phép tồn tại song song **tối đa 1 phiên `FINALIZED`** và **tối đa 1 phiên `DRAFT`** trên cùng một `reconcile_date` để nhân viên có thể mở lại một ngày đã chốt sang trạng thái nháp chỉnh sửa mà không bị lỗi xung đột khóa chính:
    ```sql
    CREATE UNIQUE INDEX idx_sessions_finalized_date
      ON reconciliation_sessions(reconcile_date)
      WHERE status = 'FINALIZED';

    CREATE UNIQUE INDEX idx_sessions_draft_date
      ON reconciliation_sessions(reconcile_date)
      WHERE status = 'DRAFT';
    ```
  - Khi bấm **Chốt phiên**, trong cùng một SQLite transaction: xóa phiên `FINALIZED` cũ của ngày đó (nếu có, kèm `reconciliation_lines` & `discrepancy_logs` cũ) và chuyển phiên `DRAFT` hiện tại sang `FINALIZED` (thay thế nguyên tử để Phase 2 không bao giờ bị trùng log).
- **Lưu nháp tạm (Auto-draft)**: Tự động lưu tối đa 1 bản `DRAFT` theo `reconcile_date` (và nhớ `reconcile_date` đang làm dở gần nhất để khôi phục ngay khi mở lại app nếu tắt giữa ca).
- **Lịch sử đối chiếu (`History`)**: Xem đầy đủ chi tiết & xuất lại Excel cho mọi ngày đã chốt. Cho phép bấm **"Mở lại để sửa"** với ngày chốt gần nhất (tạo/mở bản `DRAFT` của ngày đó); nếu mở sửa một ngày cũ hơn đã có ngày sau chốt tiếp, app hiện cảnh báo rõ rằng các ngày kế tiếp không tự động tính lại theo dây chuyền (nhân viên tự kiểm tra lại nếu sửa `Tồn cuối`).

#### B. 2 chế độ Xuất file Excel (Output Spec)

Hỗ trợ **2 chế độ xuất**, người dùng chọn tại Bước 3:

1. **Chế độ A — Ghi nối tiếp vào file Excel tổng tháng *(Mặc định — xác nhận khả thi qua Milestone 0 PoC)***:
   - Chỉ khả dụng khi Bước 1 có nạp file Excel tổng tháng (`PHIẾU CHÊNH LỆCH SP BÁN.xlsx`).
   - Clone file gốc sang đường dẫn output mới (mặc định gợi ý `PHIẾU CHÊNH LỆCH SP BÁN_<DD_MM_YYYY>_DONE.xlsx`, tuyệt đối không ghi đè file gốc trừ khi người dùng chủ động chọn đè).
   - **Quy tắc đọc ngày block & nhận diện vị trí chèn**:
     - Reader quét toàn bộ các block 6 cột hợp lệ (bắt đầu từ cột `J`, nhận diện theo bộ 6 tiêu đề chuẩn ở dòng 3).
     - Ngày của mỗi block **luôn đọc ưu tiên từ Dòng 2, cột thứ 2 của block** (`K2, Q2, ..., FW2`), chỉ fallback sang Dòng 1 (`J1, P1, ..., FV1`) nếu Dòng 2 trống/lỗi.
     - Trên file `_DONE` chuẩn của cửa hàng, dữ liệu kết thúc tại cột **`GA`** (cột 183, cuối ngày `28/12/2026`). Tuy nhiên parser/writer vẫn áp dụng **cơ chế phòng vệ**: tự động nhận diện và **bỏ qua các cột ghi chú phụ ngoài lề ở cuối sheet** nếu cửa hàng có thêm (ví dụ cột `GB`), chèn block 6 cột mới ngay **sau block ngày hợp lệ cuối cùng và trước các cột phụ cuối bảng**.
   - **Chọn nguồn `Tồn ngày hôm trước` khi có ngày trùng/không liên tục**: Mặc định lấy cột `TỒN CUỐI NGÀY` của block khớp `reconcile_date - 1` (theo quy tắc đọc ngày Dòng 2 ở trên; nếu không thấy thì lấy block ngày hợp lệ cuối cùng bên phải, đồng thời hiển thị dropdown cho phép nhân viên chọn lại block ngày nguồn ở Bước 1 nếu workbook có block trùng như ngày `20/12`).
   - **Chuyển sang tháng mới (Ngày 01 đầu tháng) — Phạm vi Phase 1.0 vs Phase 1.1**:
     - **Trong Phase 1.0 (MVP)**: Chế độ A tập trung ghi nối tiếp an toàn vào sheet `THÁNG <MM>` **đã tồn tại** trong workbook. Nếu `reconcile_date` rơi vào tháng mới mà chưa có sheet `THÁNG <MM>`, app thông báo hướng dẫn nhân viên tạo/nhân bản sheet `THÁNG <MM>` trước trong Excel (hoặc xuất ngay bằng **Chế độ B** báo cáo sạch từ SQLite).
     - **Trong Phase 1.1 (sau khi Milestone 0 PoC xác nhận round-trip ổn định)**: Bổ sung tự động tạo mới sheet `THÁNG <MM>` (clone tiêu đề `A1:I4`, danh sách Master `A5:C...`, freeze panes, cập nhật `D1 = THÁNG <MM>/<YYYY>`, `D3 = TỒN <cuối tháng trước>`, mang `prev_stock` từ ngày cuối sheet tháng trước).
   - **Công thức & giá trị từng cột trong block 6 cột mới**:
     - Cột 1 (`TỒN NGÀY HÔM TRƯỚC`): ghi **giá trị số tĩnh** (khớp đúng thao tác thực tế trong ghi âm *"paste số qua thôi"* và định dạng ngày 27–28/12 của `_DONE`, tránh lỗi vỡ công thức tham chiếu chéo sheet khi sang tháng mới).
     - Cột 2–5 (`NHẬP`, `BÁN`, `XUẤT HỦY`, `TỒN CUỐI`): ghi giá trị số (đã qua chỉnh tay nếu có).
     - Cột 6 (`CHÊNH LỆCH`): ghi **công thức Excel thật** `=<Col1><r>+<Col2><r>-<Col3><r>-<Col4><r>-<Col5><r>`.
   - **Nếu ngày đối chiếu đã tồn tại trên sheet**: Hỏi người dùng *Ghi đè block ngày đó* hay *Tạo block mới*.
   - **Nếu có thêm mã bánh mới vào Master List (V3)**: Tự động chèn dòng mới ở cuối bảng Master trước khi ghi dữ liệu ngày.
   - **Màu sắc chuẩn**: `CHÊNH LỆCH > 0` tô đỏ (`#FF0000`), `CHÊNH LỆCH < 0` tô vàng (`#FFFF00`), ô sửa tay tô cam dịu **`#F4B084`** (ARGB `FFF4B084`).
   - **Giữ nguyên 100%** tất cả các ngày trước và các sheet khác (`THÁNG 11`, `NOTE LỆCH`, `HỦY BÁNH BẾP`, `Sheet2`…).
   - **Tùy chọn ghi vào `NOTE LỆCH THÁNG <MM>` *(Quyết định PM/BA)***:
     - Checkbox **"Ghi danh sách lệch vào sheet `NOTE LỆCH THÁNG <MM>`"** (mặc định bật khi có ít nhất 1 dòng `diff ≠ 0`).
     - Ghi **toàn bộ các dòng `diff ≠ 0`** của ngày đó dưới dạng **hàng phẳng không merge ô** (`A`: ngày `DD/MM/YYYY`, `B`: Tên sản phẩm, `C`: Chênh lệch tô đỏ/vàng, `D`: Lý do/Ghi chú đã nhập, `E`: Trạng thái mặc định `"chưa xử lý"` — khớp thực tế các cặp bấm nhầm vẫn chờ xử lý POS), chỉ quét dòng trống trong phạm vi cột `A:E` để không đụng vào bảng phụ bên phải (`G:I`/`H:I`).
     - Nếu sheet `NOTE LỆCH THÁNG <MM>` chưa có thì tự tạo với header 5 cột `A:E`. Nếu xuất lại cùng một ngày thì tự xóa các hàng phẳng cũ của ngày đó trong `A:E` rồi ghi lại bộ mới.
2. **Chế độ B — Xuất báo cáo sạch từ dữ liệu App (SQLite)**:
   - Xuất file `.xlsx` mới sạch sẽ gồm 2 sheet:
     - Sheet `ĐỐI CHIẾU <DD-MM-YYYY>` (hoặc `THÁNG <MM>` với toàn bộ các ngày đã chốt trong tháng) — đúng chuẩn 6 cột/ngày + công thức + màu sắc.
     - Sheet `NOTE LỆCH` — danh sách các mã lệch kèm ghi chú & cặp bấm nhầm đã xác nhận.

---

## 6. Thiết kế Giao diện & Trải nghiệm (UI/UX Wireframes)

### 6.1 Khung ứng dụng đa module (App Shell)

```text
+-----------------------------------------------------------------------------------+
| [Logo] fstore   |  Cửa hàng: PARIS BAGUETTE - Sky Garden    [Ngày: 28/12/2026]    |
+-----------------+-----------------------------------------------------------------+
| SIDEBAR         |  MAIN WORKSPACE                                                 |
|                 |                                                                 |
| • Đối chiếu     |  [1. Nạp dữ liệu]  ──>  [2. Đối chiếu & Cảnh báo]  ──> [3. Xuất]|
|   hàng ngày  ◄  |                                                                 |
| • Danh mục &    |  (Nội dung từng bước hiển thị gọn gàng tại đây)                 |
|   Quy tắc SKU   |                                                                 |
| • Lịch sử       |                                                                 |
|   đối chiếu     |                                                                 |
|                 |                                                                 |
| ── Sắp tới ──   |                                                                 |
| ○ Bắt lỗi POS   |                                                                 |
|   (Phase 2)     |                                                                 |
| ○ Note lệch     |                                                                 |
|   (Phase 2)     |                                                                 |
| ○ Hủy bánh bếp  |                                                                 |
|   (Phase 3)     |                                                                 |
+-----------------+-----------------------------------------------------------------+
```

### 6.2 Màn hình Bước 1 — Nạp dữ liệu (`Step 1: Import`)

- **Vùng kéo thả gộp thông minh (Unified Multi-File Drop Zone)** đặt ngay trên cùng: Nhân viên chỉ cần quét chọn cả 4–5 file `.xlsx` trong thư mục tải về rồi thả một lần vào khung này; Rust parser (`inspect_input_file`) tự đọc header để **tự động phân loại đúng vào từng ô** (File Tổng tháng, Nhập kho, Bán hàng POS, Xuất hủy, Kiểm kê cuối ngày). Nếu có file không nhận diện được, app hiển thị chip cảnh báo cho nhân viên tự chọn gán vào ô tương ứng.
- **5 ô chi tiết bên dưới vẫn giữ nguyên khả năng chỉnh sửa độc lập**: thay file, xóa file, gán lại loại, chọn sheet / block ngày nguồn, hoặc thêm nhiều file cho Nhập kho & Xuất hủy.

```text
+-------------------------------------------------------------------+
| Ngày đối chiếu: [ 28/12/2026 ]                                    |
|                                                                   |
| +---------------------------------------------------------------+ |
| |  📥 Kéo thả TẤT CẢ file .xlsx trong ngày vào đây (tự phân loại)| |
| |     Hoặc bấm [ Chọn nhiều file... ] để nạp nhanh 1 lần        | |
| +---------------------------------------------------------------+ |
|                                                                   |
| Nguồn Master List & Tồn ngày hôm trước:                           |
| (●) Lấy từ File Excel tổng tháng   ( ) Lấy từ phiên chốt gần nhất |
|   [ Đã nhận: PHIẾU CHÊNH LỆCH SP BÁN.xlsx ]         [Đổi / Xóa]   |
|   Sheet: [ THÁNG 12 v ]  Tồn nguồn: [ 27/12/2026 v ] (142 mã) ✓  |
+-------------------------------------------------------------------+
| 4 Báo cáo trong ngày (chỉnh sửa / thêm file độc lập từng ô):      |
| +-------------------------------+-------------------------------+ |
| | 1. Báo cáo Nhập kho (+ nhiều) | 2. Báo cáo Bán hàng (POS)     | |
| | [✓] BAO_CAO_NHAP_28_12.xlsx   | [✓] accounting_general_28.xlsx| |
| |     110 dòng • Ngày 28/12     |     125 dòng • 18 mã gộp tổng | |
| | [+ Thêm file nhập khác]       |                               | |
| +-------------------------------+-------------------------------+ |
| | 3. Báo cáo Xuất hủy (+ nhiều) | 4. Kiểm kê cuối ngày          | |
| | [✓] BAO_CAO_XUAT_28_12.xlsx   | [✓] FILE_NHAP_MAU_KIEM_KE.xlsx  | |
| |     46 dòng • Ngày 28/12      |     88 mã có tồn              | |
| | [+ Thêm file xuất hủy khác]   |                               | |
| +-------------------------------+-------------------------------+ |
|                                          [ Chạy đối chiếu  ──> ]  |
+-------------------------------------------------------------------+
```

### 6.3 Màn hình Bước 2 — Kết quả Đối chiếu & Xử lý Cảnh báo (`Step 2: Reconcile`)

```text
+---------------------------------------------------------------------------+
| [ Tổng: 142 mã ] [ Khớp: 139 ✓ ] [ Lệch: 3 ! ] [ Cảnh báo DL: 2 ]        |
+---------------------------------------------------------------------------+
| Tabs: [ Bảng đối chiếu (142) ] [ Lệch != 0 (3) ] [ Cảnh báo & Gợi ý (2) ]|
+---------------------------------------------------------------------------+
| Tìm mã/tên... [________]  Lọc: [Tất cả|Chỉ lệch|Đã sửa]  [Tính lại]      |
|---------------------------------------------------------------------------|
| Mã       | Tên sản phẩm           |Tồn trc| Nhập | Bán | Hủy |Tồn c| Lệch |
| VN101694 | BRIOCHE BREAD          |     9 |    6 |   7 |   7 |   1 |   0 ✓|
| VN102416 | RED BEAN MOCHI MATCHA..|     0 | [4*] |   1 |   0 | [3*]|   0 ✓|
|          |   ⚠ Xuất kho dính BOM 48,000 -> Đã sửa tay (hover xem gốc)     |
| VN201074 | (CK) SEMI CARAMEL...   |    11 |    5 | 1↗  |   0 |  15 |   0 ✓|
|          |   🔗 Gộp từ mã POS VN102159                                    |
| VN101346 | FRESH CREAM CASTELLA   |     2 |    1 |   1 |   0 |   1 |  +1 !|
+---------------------------------------------------------------------------+
| [ < Quay lại ]                                  [ Chốt & Xuất Excel ──> ] |
+---------------------------------------------------------------------------+
```

- **Tab `Lệch != 0`**:
  - Phần trên: Card **Gợi ý cặp bấm nhầm (`+k / -k`)** — hiển thị từng cặp đối xứng cạnh nhau (vd `COOKIE CHOCOCHIP (-1)` ↔ `COOKIE DOUBLE CHOCO (+1)` cùng nhóm *Cookie*) với nút **"Xác nhận bấm nhầm"** 1 click.
  - Phần dưới: Danh sách toàn bộ mã lệch với dropdown lý do nhanh + ô ghi chú.
- **Tab `Cảnh báo & Gợi ý`**:
  - Chia 3 khối gọn (chỉ hiện khối nào có cảnh báo):
    1. **Số thập phân / Lỗi BOM** (V1)
    2. **Sai / Tráo tên so với mã hàng** (V2 — nhắc cập nhật file chuẩn)
    3. **Mã bánh mới chưa có trong Master** (V3 — tách riêng *Gợi ý gắn Alias theo tên bánh* và *Thêm mã mới*).

### 6.4 Màn hình Danh mục & Quy tắc SKU (`Master & Rules`)
- **Tab 1 — Master List**: Xem/tìm/thêm/sửa/xóa sản phẩm chuẩn (`item_id`, `item_name`, `unit_id`, `product_group`, `is_active`), hỗ trợ import đồng bộ từ file Excel tổng.
- **Tab 2 — SKU Alias Mapping**: Quản lý bảng cặp `Mã nguồn (POS/Kho)` → `Mã Master đích` (cài sẵn cặp `VN102159 → VN201074`, và cân nhắc cài sẵn thêm mã POS cho `VN201075` sau khi xác minh từ file bán hàng; có thể thêm/sửa/xóa bất cứ lúc nào).
- **Tab 3 — Quy tắc loại trừ**: Quản lý danh sách 5 loại quy tắc tự động bỏ qua (`GROUP`, `CATEGORY`, `NAME_CONTAINS`, `CODE_PREFIX`, `CODE_EXACT`) — mặc định gồm nhóm `RAWMATERIAL`, `MATERIAL`, `DOUGH`, `CKHCM`, `Drinks`, `COFFEE`, `TEA`, `OTHERS DRINK`, `Merchandise`, `NON FOOD (MERCH)`, tên chứa `(B2B)` và `(CK)`, cùng tiền tố mã `MY5`, `VN200`, `VN6`, `VN7`, `VN8`, `P0`. *(Ghi chú trên UI nhắc rõ: mã đã có trong Master List luôn được ưu tiên khớp trước, không bị luật loại trừ chặn.)*

---

## 7. Kiến trúc Kỹ thuật & Mô hình Dữ liệu (Technical Architecture)

### 7.1 Cấu trúc thư mục dự kiến

```text
core/src/
├── main.rs
├── lib.rs                      # Khởi tạo Tauri + SQLite + đăng ký commands
├── db/
│   ├── mod.rs                  # Connection pool & migrations
│   └── schema.sql              # DDL các bảng SQLite
├── models/
│   ├── mod.rs
│   ├── master.rs               # MasterItem, SkuAlias, ExclusionRule
│   ├── reconciliation.rs       # ReconciliationRequest, Row, Warning, PairSuggestion
│   └── session.rs              # SavedSession, DiscrepancyLog, ManualOverride
├── excel/
│   ├── mod.rs
│   ├── reader.rs               # Đọc 5 loại file Excel bằng calamine (header detection, date detect)
│   └── writer.rs               # Chế độ A (append 6 cột giữ nguyên file gốc bằng umya-spreadsheet) & Chế độ B (xuất sạch)
├── engine/
│   ├── mod.rs
│   ├── normalize.rs            # TRIM+UPPER code, normalize_name, token similarity
│   ├── reconcile.rs            # Alias resolve, GROUP BY SUM, Left Join, tính diff
│   └── validate.rs             # 4 bộ kiểm tra V1 (Decimal/BOM), V2 (Name mismatch), V3 (New SKU/Alias), V4 (Pair +k/-k)
└── commands/
    ├── mod.rs
    ├── import_cmd.rs           # inspect_input_file, preview_master_workbook
    ├── reconcile_cmd.rs        # run_reconciliation, finalize_and_export
    ├── config_cmd.rs           # CRUD master_items, sku_aliases, exclusion_rules
    └── history_cmd.rs          # list_sessions, get_session_detail, reexport_session

ui/
├── App.tsx                     # AppShell (Sidebar đa module + router state)
├── types/                      # TypeScript types khớp 1-1 với Rust serde structs
├── lib/
│   ├── tauri.ts                # Typed wrappers cho invoke() & dialog plugin
│   └── utils.ts
├── store/
│   ├── useNavigationStore.ts   # Active module tab
│   ├── useReconcileStore.ts    # State 3 bước (files, result, overrides, notes, filters)
│   └── useConfigStore.ts       # Master list, aliases, exclusion rules
├── components/
│   ├── layout/                 # Sidebar, Header
│   └── ui/                     # shadcn/ui (button, card, badge, tabs, table, input, select, dialog, tooltip, alert, checkbox)
└── features/
    ├── reconcile/              # Step1Import, Step2Workspace (Table, DiscrepancyTab, WarningsTab), Step3Export
    ├── config/                 # MasterListTab, AliasMappingTab, ExclusionRulesTab
    └── history/                # SessionHistoryPage, SessionDetailDrawer
```

### 7.2 Thư viện (Crates & Plugins cần bổ sung khi triển khai)
- **Rust (`core/Cargo.toml`)**:
  - `tauri-plugin-dialog = "2"` (mở hộp thoại chọn file / chọn nơi lưu file Excel chuẩn Windows).
  - `calamine = "0.26"` (đọc `.xlsx`/`.xls` siêu nhanh, đáng tin cậy cho 5 file đầu vào).
  - `umya-spreadsheet = "2"` (đọc–chỉnh–ghi nối tiếp `.xlsx` giữ nguyên sheet cũ, style, merge và công thức cho Chế độ A & B).
  - `rusqlite = { version = "0.32", features = ["bundled"] }` (SQLite nhúng sẵn, không cần cài thư viện hệ thống).
  - `chrono = { version = "0.4", features = ["serde"] }` (xử lý ngày tháng chuẩn).
  - `thiserror = "2"` (quản lý lỗi rõ ràng trả về UI).
- **Frontend (`package.json`)**:
  - `@tauri-apps/plugin-dialog` (gọi file picker / save dialog native).
  - Các component shadcn/ui tiêu chuẩn: `tabs`, `table`, `input`, `select`, `dialog`, `checkbox`, `tooltip`, `separator`, `scroll-area`, `alert`.

### 7.3 Lược đồ SQLite cục bộ (`AppData/fstore/fstore.db`)

| Bảng | Các cột chính | Mục đích |
|---|---|---|
| `master_items` | `id`, `item_id` (UNIQUE, UPPER), `item_name`, `unit_id`, `product_group`, `sort_order`, `is_active`, `updated_at` | Danh mục sản phẩm bán chuẩn (~142+ mã) |
| `sku_aliases` | `id`, `source_code` (UNIQUE, UPPER), `target_item_id`, `source_name_hint`, `applies_to`, `note`, `created_at` | Ánh xạ mã POS/Kho tương đương (mặc định có `VN102159 -> VN201074`; xác minh & tùy chọn pre-seed thêm cho `VN201075`) |
| `exclusion_rules` | `id`, `rule_type` (`GROUP` / `CATEGORY` / `NAME_CONTAINS` / `CODE_PREFIX` / `CODE_EXACT`), `pattern`, `is_active` | Bộ lọc loại trừ tự động NVL, Drinks, Merchandise, B2B (gồm cả `NAME_CONTAINS = "(CK)"` và `CODE_PREFIX`: `MY5`, `VN200`, `VN6`, `VN7`, `VN8`, `P0`) |
| `reconciliation_sessions` | `id`, `reconcile_date` (YYYY-MM-DD, **không** đặt `UNIQUE` mức bảng), `store_name`, `source_mode` (`EXCEL`/`SQLITE`), `source_workbook_path`, `source_sheet_name`, `output_excel_path`, `total_items`, `matched_count`, `discrepancy_count`, `status` (`DRAFT`/`FINALIZED`), `created_at` | Lưu lịch sử các phiên đã chốt & nháp tạm. Dùng 2 partial unique index: `idx_sessions_finalized_date` (`WHERE status = 'FINALIZED'`) và `idx_sessions_draft_date` (`WHERE status = 'DRAFT'`) |
| `reconciliation_lines` | `id`, `session_id`, `item_id`, `item_name`, `unit_id`, `prev_stock`, `nhap_raw`, `nhap_final`, `ban_raw`, `ban_final`, `xuat_huy_raw`, `xuat_huy_final`, `closing_raw`, `closing_final`, `diff`, `override_reason`, `sort_order` | Chi tiết từng dòng kết quả (lưu cả số gốc & số sau sửa tay) |
| `discrepancy_logs` | `id`, `session_id`, `reconcile_date`, `item_id`, `item_name`, `diff_qty`, `reason_type`, `paired_item_id`, `note`, `resolution_status` (`OPEN`/`RESOLVED`), `created_at` | Log chênh lệch hàng ngày (nền tảng trực tiếp cho Phase 2: Sổ Note lệch & Bắt lỗi nâng cao) |

---

## 8. Tiêu chí Nghiệm thu (Acceptance Criteria)

### 8.0 Cổng kiểm chứng Milestone 0 (bắt buộc pass trước khi code Phase 1.0)
- PoC `umya-spreadsheet` mở bản file `_DONE` thực tế (có ~60 vùng merge trên `THÁNG 12`, external link trên `Sheet2`, ô `#REF!` ở sheet cũ), chèn thử 1 block 6 cột + 1 dòng Master mới + 1 dòng `NOTE LỆCH` phẳng, lưu ra `.xlsx` mới và **mở sạch trên Microsoft Excel không có cảnh báo Repair/Corruption**, giữ nguyên toàn bộ sheet/công thức/merge cũ. *(Nếu thất bại → kích hoạt Contingency Plan B1/B2 ở Mục 3.)*

### 8.1 Bộ kiểm thử tự động Phase 1.0
Bộ kiểm thử tự động (unit + integration test trong Rust) sử dụng **bộ dữ liệu kiểm thử (test fixtures)** tạo từ `example/`:
- **Fixture chính ngày 28/12/2026**: File `_DONE` chuẩn của cửa hàng kết thúc tại cột **`GA`** (cột 183, không có cột `GB`); bản fixture ngày `27/12/2026` được tạo bằng cách tách bỏ block `28/12` (`FV:GA`, và bỏ thêm cột ghi chú phụ ngoài lề nếu tạo từ bản có cột chú thích đối chiếu) để chạy kiểm chứng với 4 file báo cáo ngày `28/12/2026` trong `example/input/`.
- **Fixture tổng hợp (synthetic fixtures)**: Các file test nhỏ mô phỏng tình huống lỗi cụ thể: mã viết thường `vn102378`, tráo tên `VN102416`↔`VN102417`, cặp lệch `+1/-1` cùng nhóm Cookie/Loaf, số thập phân ở mã thành phẩm, workbook có cột ghi chú ngoài lề (`GB`) & ngày lỗi Dòng 1 (`14/13/2026`) để kiểm chứng ưu tiên đọc ngày Dòng 2, và kịch bản mở lại phiên `FINALIZED` sang `DRAFT` cùng ngày. *(Riêng fixture chuyển tháng mới `01/01/2027` thuộc phạm vi nghiệm thu **Phase 1.1**.)*

Các tiêu chí bắt buộc đạt 100% ở Phase 1.0:
1. **Chuẩn hóa, Nhận diện Header & Gộp tổng**:
   - Đọc đúng cột `Giá bán` (`K` trên Sheet 1, tự dịch đúng trên Sheet 2 `Tất cả cửa hàng`) nhờ cơ chế khớp tên header.
   - Đọc đúng ngày của toàn bộ các block trên `THÁNG 12` từ Dòng 2 (`K2, Q2, ..., FW2`) dù Dòng 1 có lỗi `14/13/2026` hay đảo `MM/DD`.
   - Mã viết thường `vn102378` khớp chính xác với `VN102378` (`Nhập = 2`, `Bán = 1`, `Hủy = 1`, `Chênh lệch = 0`).
   - Toàn bộ **18 mã trùng dòng 0₫** trong `accounting_general_item--28_12_26.xlsx` (vd `VN100036` = 7+2 = 9, `VN100228` = 9+4 = 13) được cộng tổng chính xác 100%.
2. **SKU Alias Mapping & Gợi ý theo tên**:
   - Khi chưa khai báo alias `VN102159`: engine phát cảnh báo (V3) gợi ý ghép `VN102159` (`CARAMEL WALNUT POUND CAKE`) → `VN201074` (`(CK) SEMI CARAMEL WALNUT POUND CAKE`).
   - Khi bật alias `VN102159 -> VN201074`: `VN201074` tự động nhận `Bán = 1` và ra `Chênh lệch = 0`.
3. **Lọc tự động**:
   - Toàn bộ 25 mã NVL/bột/CK trong file Nhập (bao gồm `MY500014P`, `MY500025B`, `VN201070`, `VN201115`), 17 mã NVL trong file Xuất, và 32 mã Đồ uống/B2B/Merchandise trong file Bán bị lọc bỏ sạch — **không phát cảnh báo giả** là "mã bánh mới", trong khi `VN201074` & `VN201075` trong Master vẫn khớp bình thường.
4. **Cảnh báo dữ liệu**:
   - Phát hiện lỗi BOM `VN102416` (`48,000` sản phẩm / NVL số thập phân) trong file Xuất kho.
   - Kiểm thử tình huống file có tráo tên `VN102416`↔`VN102417` → phát cảnh báo (V2) `NAME_CODE_MISMATCH`.
   - Kiểm thử tình huống có 2 mã cùng nhóm lệch `+1` và `-1` → gợi ý ghép cặp bấm nhầm (V4).
5. **Chỉnh tay, SQLite Draft/Finalized & Xuất Excel**:
   - Chỉnh tay `VN102416` (`Nhập = 4`, `Tồn cuối = 3`) và `VN101346` (`Xuất hủy = 1`) → toàn bộ **142/142 mặt hàng đạt `CHÊNH LỆCH = 0`**, khớp 100% từng ô với `PHIẾU CHÊNH LỆCH SP BÁN_DONE.xlsx`, ô sửa tay tô màu cam dịu `#F4B084`.
   - Mở lại phiên `28/12/2026` đã `FINALIZED` thành `DRAFT` rồi chốt lại hoạt động trơn tru không lỗi unique constraint và không tạo trùng `discrepancy_logs`.
   - File Excel xuất theo Chế độ A mở bình thường bằng Microsoft Excel (không cảnh báo Repair), giữ nguyên đủ các sheet cũ (`NOTE LỆCH`, `HỦY BÁNH BẾP`, `THÁNG 11`…), bảo toàn cột ghi chú ngoài lề nếu có, có đúng công thức `=FV5+FW5-FX5-FY5-FZ5` và màu sắc chuẩn.

---

## 9. Các điểm giao cho đội kỹ thuật tự quyết (Left to Builder)
- Chi tiết styling chi tiết trên shadcn/ui (spacing, icon, keyboard shortcut, kích thước cột bảng cuộn ngang/dọc).
- Cách gom nhóm `product_group` mặc định ban đầu cho 142 mã (suy luận từ tên hàng + dữ liệu `Nhóm hàng hoá` trong file Nhập/Bán, người dùng có thể sửa lại trong tab Master List).
- Tối ưu hóa hiệu năng render bảng 150–500 dòng trên React và xử lý lỗi đọc file Excel bị khóa (đang mở bởi Excel trên Windows → báo thông báo tiếng Việt rõ ràng thay vì crash).
