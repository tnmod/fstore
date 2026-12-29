# fstore Design System — Vercel Geist × Linear Operational Density

Tài liệu khóa chuẩn thị giác cho ứng dụng desktop `fstore` (Tauri + React 19 + Tailwind CSS v4 + shadcn/ui), thiết kế cho thao tác chốt ca cuối ngày nhanh, sắc nét, không gây mỏi mắt.

## 1. Aesthetic Anchor

- **Chrome (Khung ứng dụng):** Vercel Dashboard / Geist Design System — đơn sắc tối giản, đường viền mảnh `1px`, không đổ bóng nặng (`shadow-none`), nút hành động chính độ tương phản cao (`#09090B` trên nền sáng, `#FAFAFA` trên nền tối).
- **Data Density (Bảng & Workspace):** Linear / Attio — chiều cao dòng nén gọn (`36px–40px`), ưu tiên không gian dọc cho bảng 142+ dòng (`75%+` viewport ở Bước 2), không lồng card-trong-card.
- **Semantic Restraint:** Toàn bộ giao diện giữ trung tính đen/trắng/xám để mắt tự động bắt ngay các ô bất thường (thiếu, dư, sửa tay, cảnh báo).

## 2. Color Tokens

### Monochrome Chrome

| Token | Light Mode | Dark Mode | Vai trò |
|---|---|---|---|
| `--background` / `--sidebar` | `#FAFAFA` | `#0A0A0A` | Nền canvas, sidebar, header bảng |
| `--card` / `--popover` | `#FFFFFF` | `#111111` | Bề mặt panel, bảng dữ liệu, dialog |
| `--border` / `--input` | `#E4E4E7` | `#27272A` | Đường viền hairline `1px` |
| `--primary` | `#09090B` | `#FAFAFA` | Chữ chính & nút CTA chính |
| `--primary-foreground` | `#FFFFFF` | `#09090B` | Chữ trên nút CTA chính |
| `--primary` hover | `#27272A` | `#E4E4E7` | Trạng thái hover CTA chính |
| `--muted-foreground` | `#71717A` | `#A1A1AA` | Nhãn phụ, chú thích, số `0` khớp |
| `--secondary-ink` | `#52525B` | `#D4D4D8` | Text phụ cấp 2, metadata |
| `--muted` | `#F4F4F5` | `#18181B` | Nền chip trung tính, segmented track |
| `--row-hover-solid` | `#F4F4F5` | `#18181B` | Hover dòng (đặc 100% cho cột sticky) |

### Semantic Reconciliation Tokens (chỉ dùng cho ngữ nghĩa đối chiếu)

| Trạng thái | Light (bg / text / border) | Dark (bg / text / border) | Quy tắc hiển thị |
|---|---|---|---|
| **Thiếu (`diff > 0`)** | `#FEF2F2` / `#DC2626` / `#FECACA` | `#2A1215` / `#F87171` / `#7F1D1D` | Badge/pill căn phải `tabular-nums`, dấu `+` |
| **Dư (`diff < 0`)** | `#FFFBEB` / `#B45309` / `#FDE68A` | `#2A1F0B` / `#FBBF24` / `#78350F` | Badge/pill căn phải `tabular-nums`, dấu `−` |
| **Khớp (`diff === 0`)** | transparent / `#059669` check + `#71717A` `0` | transparent / `#34D399` check + `#71717A` `0` | Chìm nhẹ xuống nền để nổi bật mã lệch |
| **Sửa tay (Override)** | `#FFF7ED` / `#9A3412` / `#F4B084` | `#271C14` / `#FDBA74` / `#E29564` | Viền trái `inset 3px #F4B084`, tooltip số gốc, nút hoàn tác 1-click |
| **Highlight nhảy dòng** | `#FFFBEB` (solid) | `#2A1F0B` (solid) | Đặc 100% để không xuyên chữ ở cột sticky |

> **Quan trọng:** Mọi ô `sticky` (`Mã`, `Tên sản phẩm`) bắt buộc dùng màu nền **opaque 100%** (không dùng alpha/blur) để số liệu cuộn ngang không bị nhìn xuyên qua.

## 3. Typography & Iconography

- **Sans (UI & tiếng Việt):** `@fontsource-variable/inter` (`"Inter Variable", "Inter", system-ui, sans-serif`) — offline-safe trong Tauri, hiển thị sắc nét dấu tiếng Việt.
- **Mono (SKU & số liệu):** `@fontsource-variable/jetbrains-mono` (`"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace`) — dùng cho mã SKU (`VN101694`) và các ô số.
- **Tabular Numbers:** Mọi cột số lượng, tiền tệ, chênh lệch, ngày tháng đều bật `font-variant-numeric: tabular-nums` và **căn phải** (`text-right`).
- **Icons:** `lucide-react` nét mảnh đồng nhất `strokeWidth={1.75}`, icon trang trí gắn `aria-hidden="true"`, nút chỉ có icon gắn `aria-label`.
- **Punctuation & Copy:** Dùng dấu ba chấm Unicode `…`, tiếng Việt ngắn gọn, tránh cắt cụt khó hiểu.

## 4. Layout & Density Rules

- **Radius:** `--radius: 0.5rem` (`8px` cho panel/card/dialog, `6px` cho button/input/chip, `rounded-full` cho badge đếm).
- **Elevation:** Phẳng (`shadow-none`) cho toàn bộ card, nút, bảng, thanh tab; chỉ dialog/popover dùng viền rõ kết hợp bóng cực nhẹ.
- **Sidebar:** `228px` (thu gọn `60px`), nền `#FAFAFA` / `#0A0A0A`, viền phải `1px`. Mục active dạng pill `#FFFFFF` + viền `1px`. Phân tách khu "Sắp tới" (`P2`/`P3`) bằng đường kẻ `1px`.
- **Top Header:** `48px` (`h-12`), tích hợp tên cửa hàng, chọn ngày đối chiếu, **progress indicator 3 bước inline**, trạng thái lưu nháp, nút `Phiên mới`, và nút đổi Light/Dark.
- **Table Density (Bước 2):**
  - Chiều cao dòng: `36px–38px` (`h-9`).
  - Header bảng cố định (`sticky top-0`), 2 cột đầu cố định (`Mã` `108px` + `Tên sản phẩm` `236px`).
  - Chỉnh sửa trực tiếp kiểu Excel: viền focus `#09090B` (dark `#FAFAFA`), `Enter` / `Shift+Enter` nhảy xuống/lên cùng cột (an toàn IME), `Tab` qua ô kế tiếp, `Esc` hủy sửa.
- **Metric Strip (Bước 2):** Một hàng ngang duy nhất gồm 4 ô (`Tổng mã | Khớp | Lệch ≠ 0 | Cảnh báo DL`) chia bằng đường `1px`, kết hợp underline tabs gọn nhẹ.
- **Toast Notifications:** `sonner` đặt `bottom-right`, dùng `toast.success` / `toast.error` / `toast.info` cho thao tác người dùng (khôi phục nháp, lưu alias/master/rule, xuất Excel, lỗi khóa file Windows). Trạng thái tự lưu nháp nền hiển thị tĩnh ở header để tránh spam toast.

## 5. Accessibility & Interaction Floor

- Hỗ trợ đầy đủ Light / Dark / System với `color-scheme` đồng bộ trên `<html>` và `<meta name="theme-color">`.
- Skip link `Chuyển đến nội dung chính` trong `AppShell`.
- Không dùng `transition: all` — chỉ animate thuộc tính cụ thể (`color`, `background-color`, `border-color`, `box-shadow`, `width`, `opacity`).
- Tôn trọng `prefers-reduced-motion: reduce`.
- Không bỏ focus outline nếu không có `focus-visible:ring-*`.
- Ô nhập mã/tìm kiếm đặt `spellCheck={false}` và `autoComplete="off"`.
- Bắt phím `Enter` có kiểm tra IME (`!e.nativeEvent.isComposing && e.keyCode !== 229`).
- Dialog bật `overscroll-contain`.
