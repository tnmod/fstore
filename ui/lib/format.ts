import type { InputFileType } from "@/types/fstore";

export function formatQty(val: number): string {
  const rounded = Math.round(val * 1000) / 1000;
  if (Object.is(rounded, -0)) return "0";
  return rounded.toLocaleString("vi-VN", { maximumFractionDigits: 3 });
}

export function formatDiff(val: number): string {
  const rounded = Math.round(val * 1000) / 1000;
  if (Math.abs(rounded) < 1e-6) return "0";
  const prefix = rounded > 0 ? "+" : "";
  return `${prefix}${rounded.toLocaleString("vi-VN", { maximumFractionDigits: 3 })}`;
}

export function formatDateVn(isoDate?: string | null): string {
  if (!isoDate) return "—";
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatDateTimeVn(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso.includes("T") ? iso : iso.replace(" ", "T"));
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatCurrencyVnd(val?: number | null): string {
  if (val == null || Number.isNaN(val)) return "—";
  return `${Math.round(val).toLocaleString("vi-VN")} ₫`;
}

export function getFileName(path: string): string {
  const normalized = path.replaceAll("\\", "/");
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(idx + 1) : path;
}

export function extractErrorMessage(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  return "Đã xảy ra lỗi không xác định.";
}

export function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function inputFileTypeLabel(t: InputFileType): string {
  switch (t) {
    case "masterWorkbook":
      return "Excel tổng tháng (Master)";
    case "nhapKho":
      return "Nhập kho (Bán thành phẩm / CK)";
    case "salesPos":
      return "Bán hàng POS";
    case "xuatHuy":
      return "Xuất hủy / Xuất kho";
    case "kiemKe":
      return "Kiểm kê cuối ngày";
    default:
      return "Chưa xác định";
  }
}

export function sourceShortLabel(source: string): string {
  switch (source.toUpperCase()) {
    case "NHAP":
      return "Nhập kho";
    case "SALES":
      return "Bán POS";
    case "XUAT":
      return "Xuất hủy";
    case "KIEMKE":
      return "Kiểm kê";
    default:
      return source;
  }
}

export const DISCREPANCY_REASON_OPTIONS = [
  "Chưa rõ lý do",
  "Bấm nhầm mã",
  "Hủy sót",
  "Nhập thiếu / dư",
  "Kiểm kê nhầm",
  "Bán sai mã POS",
  "Khác",
] as const;

export const OVERRIDE_FIELD_LABELS: Record<string, string> = {
  prevStock: "Tồn trước",
  nhap: "Nhập",
  ban: "Bán",
  xuatHuy: "Xuất hủy",
  closingStock: "Tồn cuối",
};
