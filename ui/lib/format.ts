import type { InputFileType, ValidationWarning } from "@/types/fstore";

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
  // SQLite datetime('now') stores UTC as "YYYY-MM-DD HH:MM:SS" without a timezone suffix.
  // Append 'Z' when there is no explicit offset so JS converts accurately to Vietnam local time.
  const trimmed = iso.trim();
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed.replace(" ", "T")}Z`
    : trimmed.includes("T")
      ? trimmed
      : trimmed.replace(" ", "T");
  const d = new Date(normalized);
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
      return "File tổng tháng";
    case "nhapKho":
      return "Nhập kho";
    case "salesPos":
      return "Bán hàng";
    case "xuatHuy":
      return "Xuất hủy";
    case "kitchenLoss":
      return "Phiếu hủy bếp (XH)";
    case "kiemKe":
      return "Kiểm kê cuối ngày";
    default:
      return "Chưa rõ loại file";
  }
}

export function sourceShortLabel(source: string): string {
  switch (source.toUpperCase()) {
    case "ALL":
      return "Tất cả";
    case "NHAP":
      return "Nhập kho";
    case "SALES":
      return "Bán hàng";
    case "XUAT":
      return "Xuất hủy";
    case "KITCHEN_LOSS":
      return "Hủy bếp";
    case "KIEMKE":
      return "Kiểm kê";
    default:
      return source;
  }
}

export function formatProductGroupVn(group: string): string {
  const map: Record<string, string> = {
    BREAD: "Bánh mì",
    PASTRY: "Bánh ngọt",
    COOKIE_BOX: "Hộp bánh quy",
    COOKIE: "Bánh quy",
    WHOLE_CAKE: "Bánh kem nguyên ổ",
    CAKE_PIECE: "Bánh kem miếng",
    CASTELLA: "Bông lan Castella",
    SANDWICH: "Bánh sandwich",
    DRINK: "Đồ uống",
    MERCHANDISE: "Hàng phụ trợ",
    MERCHANSIDE: "Hàng phụ trợ",
    OTHER: "Khác",
  };
  return group
    .split(/(\s*↔\s*|\s*\/\s*)/)
    .map((part) => {
      const key = part.trim().toUpperCase();
      return map[key] ?? part;
    })
    .join("");
}

export function humanizeWarningMessage(message: string): string {
  return message
    .replace(/\bKITCHEN_LOSS\b/g, "Hủy bếp")
    .replace(/\bKIEMKE\b/g, "Kiểm kê")
    .replace(/\bNHAP\b/g, "Nhập kho")
    .replace(/\bSALES\b/g, "Bán hàng")
    .replace(/\bXUAT\b/g, "Xuất hủy")
    .replace(/\bBOM\b/g, "định lượng")
    .replace(/\bSKU\b/g, "mã hàng");
}

export function isDataAlertWarning(w: ValidationWarning): boolean {
  return w.kind !== "NEW_PRODUCT_SKU" && w.kind !== "ALIAS_SUGGESTION";
}

export function splitWarningsByTier(warnings: ValidationWarning[]): {
  dataAlerts: ValidationWarning[];
  unmappedInfo: ValidationWarning[];
} {
  const dataAlerts: ValidationWarning[] = [];
  const unmappedInfo: ValidationWarning[] = [];
  for (const w of warnings) {
    if (isDataAlertWarning(w)) dataAlerts.push(w);
    else unmappedInfo.push(w);
  }
  return { dataAlerts, unmappedInfo };
}

export function looksLikeNonFoodOrSupply(
  itemName: string,
  unitId?: string | null,
): boolean {
  const u = (unitId ?? "").trim().toUpperCase();
  if (u === "KG" || u === "LIT" || u === "LÍT" || u === "CUON" || u === "CUỘN") {
    return true;
  }
  const n = itemName.trim().toUpperCase();
  const strongKeywords = [
    "PAPER CUP",
    "CUP SLEEVE",
    "CANDLE",
    "STRAW",
    "GLOVE",
    "NAPKIN",
    "FORK",
    "SPOON",
    "FACE MASK",
    "HEAD COVER",
    "GARBAGE BAG",
    "SHOPPING BAG",
    "OPP BAG",
    "PP BAG",
    "BAGUETTE BAG",
    "STICKER",
    "COVER BOX",
    "ROASTED COFFEE",
    "DECO SNOW",
    "PARCHMENT",
    "SILICON PAPER",
    "WAX PAPER",
    "TISUE",
    "TISSUE",
    "TOWER ROLL",
    "RECEIPT PAPER",
  ];
  if (strongKeywords.some((kw) => n.includes(kw))) return true;

  const foodKeywords = [
    "CAKE",
    "BREAD",
    "COOKIE",
    "PASTRY",
    "SANDWICH",
    "SALAD",
    "TART",
    "PUDDING",
    "DONUT",
    "MACARON",
    "CROISSANT",
    "CASTELLA",
    "MADELEINE",
    "MADELIENE",
    "LOAF",
    "ROLL",
    "MOCHI",
  ];
  if (foodKeywords.some((kw) => n.includes(kw))) return false;

  const weakKeywords = ["BAG", "BOX", "LID", "TRAY", "BOWL", "PAPER", "SLEEVE"];
  return weakKeywords.some((kw) => n.includes(kw));
}

export const DISCREPANCY_REASON_OPTIONS = [
  "Chưa rõ lý do",
  "Bán nhầm mã",
  "Quên ghi hủy",
  "Nhập thiếu / dư",
  "Kiểm kê nhầm",
  "Sai mã bán hàng",
  "Khác",
] as const;

export const OVERRIDE_FIELD_LABELS: Record<string, string> = {
  prevStock: "Tồn đầu",
  nhap: "Nhập",
  ban: "Bán",
  xuatHuy: "Xuất hủy",
  closingStock: "Tồn cuối",
};
