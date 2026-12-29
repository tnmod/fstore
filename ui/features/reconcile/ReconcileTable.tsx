import { useEffect, useState } from "react";
import { Info, RotateCcw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  OVERRIDE_FIELD_LABELS,
  formatCurrencyVnd,
  formatDiff,
  formatQty,
  sourceShortLabel,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  useReconcileStore,
  type EditableField,
} from "@/store/useReconcileStore";
import type { ReconciliationRow } from "@/types/fstore";

interface EditableNumberCellProps {
  value: number;
  rawValue: number;
  isOverridden: boolean;
  label: string;
  onCommit: (next: number) => void;
  onUndo: () => void;
}

function EditableNumberCell({
  value,
  rawValue,
  isOverridden,
  label,
  onCommit,
  onUndo,
}: EditableNumberCellProps) {
  const [text, setText] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(String(Math.round(value * 1000) / 1000));
    }
  }, [value, focused]);

  const commit = () => {
    setFocused(false);
    const normalized = text.replace(",", ".").trim();
    if (normalized === "") {
      setText(String(value));
      return;
    }
    const parsed = Number(normalized);
    if (Number.isFinite(parsed) && Math.abs(parsed - value) > 1e-6) {
      onCommit(parsed);
    } else {
      setText(String(Math.round(value * 1000) / 1000));
    }
  };

  return (
    <div className="flex items-center justify-end gap-0.5">
      <Tooltip>
        <TooltipTrigger asChild>
          <input
            type="text"
            inputMode="decimal"
            value={text}
            onFocus={(e) => {
              setFocused(true);
              e.target.select();
            }}
            onChange={(e) => setText(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur();
              } else if (e.key === "Escape") {
                setText(String(value));
                e.currentTarget.blur();
              }
            }}
            aria-label={label}
            className={cn(
              "w-12 h-7 rounded-md px-1 text-right text-xs tabular-nums border outline-none transition-all",
              isOverridden
                ? "bg-[var(--override-bg)] border-[var(--override-border)] text-[var(--override-fg)] font-semibold shadow-2xs"
                : "bg-transparent border-transparent text-foreground hover:border-border hover:bg-background focus:bg-background focus:border-primary focus:ring-2 focus:ring-ring/30",
            )}
          />
        </TooltipTrigger>
        <TooltipContent side="top">
          <div className="space-y-0.5 text-[11px]">
            <div className="font-semibold">{label}</div>
            <div>Số gốc từ file: {formatQty(rawValue)}</div>
            {isOverridden ? (
              <div className="text-amber-300 dark:text-amber-700 font-medium">
                Đã sửa tay → {formatQty(value)}
              </div>
            ) : (
              <div className="opacity-75">Bấm để chỉnh sửa nhanh</div>
            )}
          </div>
        </TooltipContent>
      </Tooltip>

      {isOverridden ? (
        <button
          type="button"
          onClick={onUndo}
          title="Khôi phục số gốc"
          aria-label={`Khôi phục ${label}`}
          className="text-muted-foreground hover:text-foreground p-0.5 rounded transition-colors"
        >
          <RotateCcw className="size-3" />
        </button>
      ) : null}
    </div>
  );
}

interface ReconcileTableProps {
  rows: ReconciliationRow[];
  warningItemIds: Set<string>;
  highlightItemId: string | null;
}

export function ReconcileTable({
  rows,
  warningItemIds,
  highlightItemId,
}: ReconcileTableProps) {
  const applyOverride = useReconcileStore((s) => s.applyOverride);
  const undoOverride = useReconcileStore((s) => s.undoOverride);
  const updateOverrideReason = useReconcileStore((s) => s.updateOverrideReason);

  useEffect(() => {
    if (!highlightItemId) return;
    const el = document.getElementById(`row-${highlightItemId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [highlightItemId]);

  const fieldCell = (
    row: ReconciliationRow,
    field: EditableField,
    finalVal: number,
    rawVal: number,
  ) => (
    <EditableNumberCell
      value={finalVal}
      rawValue={rawVal}
      isOverridden={row.overriddenFields.includes(field)}
      label={`${OVERRIDE_FIELD_LABELS[field]} - ${row.itemId}`}
      onCommit={(next) => applyOverride(row.itemId, field, next)}
      onUndo={() => undoOverride(row.itemId, field)}
    />
  );

  return (
    <div className="rounded-xl border border-border/80 bg-card shadow-xs overflow-hidden">
      <Table
        ariaLabel="Bảng đối chiếu hàng bán chi tiết"
        containerClassName="max-h-[calc(100vh-310px)] min-h-[340px]"
      >
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-8 px-1.5 text-center bg-muted">#</TableHead>
            <TableHead className="w-[106px] px-2.5 sticky left-0 z-30 bg-muted border-r border-border shadow-[2px_0_6px_-2px_rgba(0,0,0,0.18)]">
              Mã hàng
            </TableHead>
            <TableHead className="min-w-44 max-w-52 px-2.5 bg-muted">
              Tên sản phẩm
            </TableHead>
            <TableHead className="w-12 px-1.5 text-center bg-muted">
              ĐVT
            </TableHead>
            <TableHead className="w-[68px] px-1.5 text-right bg-muted">
              Tồn đầu
            </TableHead>
            <TableHead className="w-[64px] px-1.5 text-right bg-muted">
              Nhập
            </TableHead>
            <TableHead className="w-[64px] px-1.5 text-right bg-muted">
              Bán
            </TableHead>
            <TableHead className="w-[68px] px-1.5 text-right bg-muted">
              Xuất hủy
            </TableHead>
            <TableHead className="w-[68px] px-1.5 text-right bg-muted">
              Tồn cuối
            </TableHead>
            <TableHead className="w-[74px] px-2 text-center bg-muted">
              Lệch
            </TableHead>
            <TableHead className="min-w-36 px-2.5 bg-muted">
              Ghi chú sửa tay
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={11}
                className="text-center py-12 text-xs text-muted-foreground"
              >
                Không có sản phẩm nào khớp bộ lọc hiện tại.
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row, idx) => {
              const hasDiffPos = row.diff > 1e-6;
              const hasDiffNeg = row.diff < -1e-6;
              const isOverridden = row.overriddenFields.length > 0;
              const hasWarn = warningItemIds.has(row.itemId);
              const hasInfo =
                row.hasZeroPriceRows || row.aliasBreakdown.length > 0;
              const isHighlighted = highlightItemId === row.itemId;

              // Always use 100% OPAQUE surface colors on sticky cells so scrolled text never bleeds through
              const stickyCellBg = isHighlighted
                ? "bg-[var(--highlight-bg-solid)]"
                : isOverridden
                  ? "bg-[var(--override-bg-solid)]"
                  : "bg-card group-hover/row:bg-[var(--row-hover-solid)]";

              return (
                <TableRow
                  key={row.itemId}
                  id={`row-${row.itemId}`}
                  className={cn(
                    isHighlighted &&
                      "bg-[var(--highlight-bg-solid)] ring-2 ring-inset ring-brand-gold",
                    isOverridden &&
                      !isHighlighted &&
                      "bg-[var(--override-bg-solid)]",
                  )}
                >
                  <TableCell className="px-1.5 text-center text-[11px] text-muted-foreground tabular-nums">
                    {idx + 1}
                  </TableCell>
                  <TableCell
                    className={cn(
                      "sticky left-0 z-10 px-2.5 text-xs font-mono font-semibold border-r border-border shadow-[2px_0_6px_-2px_rgba(0,0,0,0.18)] transition-colors",
                      stickyCellBg,
                    )}
                  >
                    <div className="flex items-center gap-1">
                      <span>{row.itemId}</span>
                      {row.isNewMasterItem ? (
                        <Badge className="bg-sky-600 text-white h-4 px-1 text-[9px]">
                          Mới
                        </Badge>
                      ) : null}
                      {hasWarn ? (
                        <span
                          className="size-1.5 rounded-full bg-brand-gold shrink-0"
                          title="Có cảnh báo ở tab Cảnh báo V1–V3"
                        />
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="px-2.5 text-xs max-w-[210px]">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate" title={row.itemName}>
                        {row.itemName}
                      </span>
                      {hasInfo ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              className="text-sky-600 dark:text-sky-400 hover:opacity-80 shrink-0"
                              aria-label="Chi tiết gộp mã"
                            >
                              <Info className="size-3.5" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-xs space-y-1 text-[11px]">
                            <div className="font-semibold">
                              Chi tiết dữ liệu nguồn
                            </div>
                            {row.unitPrice != null ? (
                              <div>
                                Giá bán tham khảo:{" "}
                                {formatCurrencyVnd(row.unitPrice)}
                              </div>
                            ) : null}
                            {row.salesLineCount > 0 ? (
                              <div>Số dòng POS đã gộp: {row.salesLineCount}</div>
                            ) : null}
                            {row.hasZeroPriceRows ? (
                              <div className="text-amber-300 dark:text-amber-700">
                                Có dòng bán 0₫ đã được cộng gộp đầy đủ.
                              </div>
                            ) : null}
                            {row.aliasBreakdown.length > 0 ? (
                              <div className="pt-1 border-t border-current/20 space-y-0.5">
                                <div className="font-semibold">
                                  Đã cộng từ mã Alias:
                                </div>
                                {row.aliasBreakdown.map((ab, i) => (
                                  <div key={i}>
                                    • {ab.sourceCode} (
                                    {sourceShortLabel(ab.source)}): +
                                    {formatQty(ab.quantity)}
                                  </div>
                                ))}
                              </div>
                            ) : null}
                          </TooltipContent>
                        </Tooltip>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="px-1.5 text-center text-[11px] text-muted-foreground">
                    {row.unitId}
                  </TableCell>
                  <TableCell className="px-1.5 text-right">
                    {fieldCell(
                      row,
                      "prevStock",
                      row.prevStockFinal,
                      row.prevStockRaw,
                    )}
                  </TableCell>
                  <TableCell className="px-1.5 text-right">
                    {fieldCell(row, "nhap", row.nhapFinal, row.nhapRaw)}
                  </TableCell>
                  <TableCell className="px-1.5 text-right">
                    {fieldCell(row, "ban", row.banFinal, row.banRaw)}
                  </TableCell>
                  <TableCell className="px-1.5 text-right">
                    {fieldCell(
                      row,
                      "xuatHuy",
                      row.xuatHuyFinal,
                      row.xuatHuyRaw,
                    )}
                  </TableCell>
                  <TableCell className="px-1.5 text-right">
                    {fieldCell(
                      row,
                      "closingStock",
                      row.closingFinal,
                      row.closingRaw,
                    )}
                  </TableCell>
                  <TableCell className="px-2 text-center">
                    <span
                      className={cn(
                        "inline-flex items-center justify-center min-w-11 px-1.5 py-0.5 rounded-md font-bold text-xs tabular-nums border",
                        hasDiffPos &&
                          "bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)] border-transparent",
                        hasDiffNeg &&
                          "bg-[var(--diff-surplus-bg)] text-[var(--diff-surplus-fg)] border-[var(--diff-surplus-border)]",
                        !hasDiffPos &&
                          !hasDiffNeg &&
                          "bg-[var(--diff-ok-bg)] text-[var(--diff-ok-fg)] border-[var(--diff-ok-border)]",
                      )}
                    >
                      {formatDiff(row.diff)}
                    </span>
                  </TableCell>
                  <TableCell className="px-2.5">
                    {isOverridden ? (
                      <div className="flex items-center gap-1">
                        <Input
                          value={row.overrideReason ?? ""}
                          onChange={(e) =>
                            updateOverrideReason(row.itemId, e.target.value)
                          }
                          placeholder="Lý do sửa tay..."
                          className="h-7 text-xs bg-background"
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                          title="Hoàn tác toàn bộ dòng"
                          aria-label={`Hoàn tác dòng ${row.itemId}`}
                          onClick={() => undoOverride(row.itemId)}
                        >
                          <RotateCcw className="size-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-muted-foreground/50">
                        —
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </div>
  );
}
