import { useEffect, useRef, useState } from "react";
import { Check, RotateCcw } from "lucide-react";
import { toast } from "sonner";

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
import type { KitchenLossContribution, ReconciliationRow } from "@/types/fstore";

interface EditableNumberCellProps {
  rowIdx: number;
  colIdx: number;
  value: number;
  rawValue: number;
  isOverridden: boolean;
  label: string;
  kitchenBreakdown?: {
    totalRaw: number;
    kitchenRaw: number;
    storeRaw: number;
    vouchers: KitchenLossContribution[];
  };
  onCommit: (next: number) => void;
  onUndo: () => void;
}

function EditableNumberCell({
  rowIdx,
  colIdx,
  value,
  rawValue,
  isOverridden,
  label,
  kitchenBreakdown,
  onCommit,
  onUndo,
}: EditableNumberCellProps) {
  const [text, setText] = useState(String(value));
  const [focused, setFocused] = useState(false);
  const [pulseKind, setPulseKind] = useState<"edit" | "revert" | null>(null);
  const skipBlurCommitRef = useRef(false);
  const pulseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current != null) {
        window.clearTimeout(pulseTimerRef.current);
      }
    };
  }, []);

  const triggerPulse = (kind: "edit" | "revert") => {
    if (pulseTimerRef.current != null) {
      window.clearTimeout(pulseTimerRef.current);
    }
    setPulseKind(null);
    window.requestAnimationFrame(() => {
      setPulseKind(kind);
      // Safety fallback exceeding the 260ms CSS animation duration so it never clips mid-flight
      pulseTimerRef.current = window.setTimeout(() => {
        setPulseKind(null);
        pulseTimerRef.current = null;
      }, 320);
    });
  };

  useEffect(() => {
    if (!focused) {
      setText(String(Math.round(value * 1000) / 1000));
    }
  }, [value, focused]);

  const commit = (): boolean => {
    const normalized = text.replace(",", ".").trim();
    if (normalized === "") {
      setFocused(false);
      setText(String(Math.round(value * 1000) / 1000));
      return true;
    }
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed)) {
      setFocused(false);
      setText(String(Math.round(value * 1000) / 1000));
      return true;
    }
    if (parsed < 0) {
      toast.error("Số lượng không được nhỏ hơn 0");
      setText(String(Math.round(value * 1000) / 1000));
      return false;
    }
    setFocused(false);
    if (Math.abs(parsed - value) > 1e-6) {
      onCommit(parsed);
      triggerPulse("edit");
    } else {
      setText(String(Math.round(value * 1000) / 1000));
    }
    return true;
  };

  return (
    <div className="flex items-center justify-end gap-0.5">
      {isOverridden ? (
        <button
          type="button"
          onClick={() => {
            onUndo();
            triggerPulse("revert");
          }}
          title="Khôi phục số gốc"
          aria-label={`Khôi phục ${label}`}
          className="text-[var(--override-fg)] opacity-75 hover:opacity-100 p-0.5 rounded transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <RotateCcw strokeWidth={1.75} aria-hidden="true" className="size-3" />
        </button>
      ) : null}

      <Tooltip>
        <TooltipTrigger asChild>
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            data-grid-row={rowIdx}
            data-grid-col={colIdx}
            value={text}
            onFocus={(e) => {
              skipBlurCommitRef.current = false;
              setFocused(true);
              e.target.select();
            }}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => {
              if (skipBlurCommitRef.current) {
                skipBlurCommitRef.current = false;
                return;
              }
              commit();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.preventDefault();
                skipBlurCommitRef.current = true;
                const ok = commit();
                if (!ok) {
                  skipBlurCommitRef.current = false;
                  e.currentTarget.select();
                  return;
                }
                const nextRow = rowIdx + (e.shiftKey ? -1 : 1);
                const nextEl = document.querySelector<HTMLInputElement>(
                  `input[data-grid-row="${nextRow}"][data-grid-col="${colIdx}"]`,
                );
                if (nextEl) {
                  nextEl.focus();
                } else {
                  e.currentTarget.blur();
                }
              } else if (e.key === "Escape") {
                e.preventDefault();
                skipBlurCommitRef.current = true;
                setFocused(false);
                setText(String(Math.round(value * 1000) / 1000));
                e.currentTarget.blur();
              }
            }}
            onAnimationEnd={() => {
              if (pulseTimerRef.current != null) {
                window.clearTimeout(pulseTimerRef.current);
                pulseTimerRef.current = null;
              }
              setPulseKind(null);
            }}
            aria-label={label}
            className={cn(
              "w-14 h-7 rounded-[5px] px-1.5 text-right text-xs font-mono tabular-nums border transition-[border-color,background-color] duration-[90ms] ease-[var(--ease-out)]",
              isOverridden
                ? "bg-[var(--override-bg)] border-[var(--override-border)] shadow-[inset_3px_0_0_var(--override-accent)] text-[var(--override-fg)] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/25"
                : "bg-transparent border-transparent text-foreground hover:border-border hover:bg-background focus-visible:outline-none focus-visible:bg-card focus-visible:border-foreground focus-visible:ring-2 focus-visible:ring-foreground/20",
              pulseKind === "edit" && "animate-cell-edit",
              pulseKind === "revert" && "animate-cell-revert",
            )}
          />
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs">
          <div className="space-y-0.5 text-[11px]">
            <div className="font-semibold">{label}</div>
            {kitchenBreakdown && kitchenBreakdown.kitchenRaw > 1e-6 ? (
              <div className="space-y-0.5 pt-0.5 border-t border-current/15 tabular-nums">
                <div>
                  Tổng xuất kho: {formatQty(kitchenBreakdown.totalRaw)} − Hủy bếp:{" "}
                  {formatQty(kitchenBreakdown.kitchenRaw)} ={" "}
                  <strong>{formatQty(kitchenBreakdown.storeRaw)}</strong>
                </div>
                {kitchenBreakdown.vouchers.map((v, idx) => (
                  <div key={idx} className="font-mono text-[10px] opacity-85">
                    • {v.voucherCode} ({v.reason}): −{formatQty(v.quantity)}
                  </div>
                ))}
              </div>
            ) : (
              <div className="tabular-nums">Số gốc: {formatQty(rawValue)}</div>
            )}
            {isOverridden ? (
              <div className="font-medium tabular-nums">
                Sửa tay → {formatQty(value)}
              </div>
            ) : (
              <div className="opacity-75">
                Enter xuống dòng · Tab sang cột · Esc hủy
              </div>
            )}
          </div>
        </TooltipContent>
      </Tooltip>
      {kitchenBreakdown && kitchenBreakdown.kitchenRaw > 1e-6 ? (
        <span
          aria-hidden="true"
          className="size-1.5 rounded-full bg-[var(--diff-surplus-fg)] shrink-0 ml-0.5"
        />
      ) : null}
    </div>
  );
}

interface ReconcileTableProps {
  rows: ReconciliationRow[];
  warningsByItemId: Map<string, string[]>;
  warningKindByItemId: Map<string, "BOM" | "WARN">;
  highlightItemId: string | null;
}

export function ReconcileTable({
  rows,
  warningsByItemId,
  warningKindByItemId,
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
    rowIdx: number,
    colIdx: number,
    field: EditableField,
    finalVal: number,
    rawVal: number,
  ) => (
    <EditableNumberCell
      rowIdx={rowIdx}
      colIdx={colIdx}
      value={finalVal}
      rawValue={rawVal}
      isOverridden={row.overriddenFields.includes(field)}
      label={`${OVERRIDE_FIELD_LABELS[field]} — ${row.itemId}`}
      kitchenBreakdown={
        field === "xuatHuy" && row.xuatHuyKitchenRaw > 1e-6
          ? {
              totalRaw: row.xuatHuyTotalRaw,
              kitchenRaw: row.xuatHuyKitchenRaw,
              storeRaw: row.xuatHuyRaw,
              vouchers: row.kitchenLossBreakdown,
            }
          : undefined
      }
      onCommit={(next) => applyOverride(row.itemId, field, next)}
      onUndo={() => undoOverride(row.itemId, field)}
    />
  );

  return (
    <div className="flex-1 min-h-0 rounded-lg border border-border bg-card overflow-hidden flex flex-col">
      <Table
        ariaLabel="Bảng đối chiếu hàng bán chi tiết"
        containerClassName="flex-1 min-h-0"
      >
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-[108px] min-w-[108px] sticky left-0 z-30 bg-sidebar px-2.5">
              Mã hàng
            </TableHead>
            <TableHead className="w-[248px] min-w-[248px] max-w-[248px] xl:w-[308px] xl:min-w-[308px] xl:max-w-[308px] sticky left-[108px] z-30 bg-sidebar px-2.5 border-r border-border shadow-[4px_0_8px_-4px_rgba(0,0,0,0.08)]">
              Tên sản phẩm
            </TableHead>
            <TableHead className="w-12 px-1.5 text-center">Đơn vị</TableHead>
            <TableHead className="w-[76px] px-2 text-right">Tồn đầu</TableHead>
            <TableHead className="w-[76px] px-2 text-right">Nhập</TableHead>
            <TableHead className="w-[76px] px-2 text-right">Bán</TableHead>
            <TableHead className="w-[84px] px-2 text-right">Xuất hủy</TableHead>
            <TableHead className="w-[76px] px-2 text-right">Tồn cuối</TableHead>
            <TableHead className="w-[82px] px-2.5 text-right">
              Chênh lệch
            </TableHead>
            <TableHead className="min-w-[172px] px-2.5">
              Ghi chú sửa
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={10}
                className="text-center py-14 text-xs text-muted-foreground"
              >
                Không có sản phẩm nào khớp bộ lọc hiện tại.
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row, rowIdx) => {
              const hasDiffPos = row.diff > 1e-6;
              const hasDiffNeg = row.diff < -1e-6;
              const isOverridden = row.overriddenFields.length > 0;
              const warnMessages = warningsByItemId.get(row.itemId);
              const warnKind = warningKindByItemId.get(row.itemId);
              const isHighlighted = highlightItemId === row.itemId;
              const primaryAlias = row.aliasBreakdown[0]?.sourceCode;

              // Strictly opaque backgrounds so scrolled numeric cells never bleed behind sticky columns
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
                      "bg-[var(--highlight-bg-solid)] shadow-[inset_0_1px_0_var(--override-accent),inset_0_-1px_0_var(--override-accent)]",
                    isOverridden &&
                      !isHighlighted &&
                      "bg-[var(--override-bg-solid)]",
                  )}
                >
                  <TableCell
                    className={cn(
                      "sticky left-0 z-10 px-2.5 font-mono text-xs font-medium",
                      stickyCellBg,
                      isOverridden &&
                        "shadow-[inset_3px_0_0_var(--override-accent)]",
                    )}
                  >
                    <div className="flex items-center gap-1.5">
                      <span translate="no" className="select-text">
                        {row.itemId}
                      </span>
                      {row.isNewMasterItem ? (
                        <span className="inline-flex items-center rounded border border-border bg-muted px-1 py-0.5 text-[9px] font-sans font-medium text-foreground leading-none">
                          Mới
                        </span>
                      ) : null}
                    </div>
                  </TableCell>

                  <TableCell
                    className={cn(
                      "sticky left-[108px] z-10 px-2.5 text-xs w-[248px] min-w-[248px] max-w-[248px] xl:w-[308px] xl:min-w-[308px] xl:max-w-[308px] border-r border-border shadow-[4px_0_8px_-4px_rgba(0,0,0,0.08)]",
                      stickyCellBg,
                    )}
                  >
                    <div className="flex items-center justify-between gap-1.5 min-w-0">
                      <span
                        className="truncate text-foreground select-text"
                        title={row.itemName}
                      >
                        {row.itemName}
                      </span>

                      <div className="flex items-center gap-1 shrink-0">
                        {primaryAlias ? (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span
                                tabIndex={0}
                                className="inline-flex items-center rounded border border-border bg-muted px-1 py-0.5 font-mono text-[9px] text-muted-foreground leading-none hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                              >
                                {primaryAlias}→
                              </span>
                            </TooltipTrigger>
                            <TooltipContent className="max-w-xs space-y-1 text-[11px]">
                              <div className="font-semibold">
                                Đã cộng gộp từ mã phụ
                              </div>
                              {row.aliasBreakdown.map((ab, i) => (
                                <div key={i} className="font-mono tabular-nums">
                                  {ab.sourceCode} ({sourceShortLabel(ab.source)}):
                                  +{formatQty(ab.quantity)}
                                </div>
                              ))}
                              {row.unitPrice != null ? (
                                <div className="pt-1 border-t border-current/20 tabular-nums">
                                  Giá tham khảo:{" "}
                                  {formatCurrencyVnd(row.unitPrice)}
                                </div>
                              ) : null}
                            </TooltipContent>
                          </Tooltip>
                        ) : null}

                        {row.hasZeroPriceRows ? (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span
                                tabIndex={0}
                                className="inline-flex items-center rounded border border-border bg-background px-1 py-0.5 font-mono text-[9px] text-muted-foreground leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                              >
                                0₫
                              </span>
                            </TooltipTrigger>
                            <TooltipContent className="text-[11px]">
                              Có dòng bán 0₫ đã được cộng đủ (
                              {row.salesLineCount} dòng).
                            </TooltipContent>
                          </Tooltip>
                        ) : null}

                        {warnMessages && warnMessages.length > 0 ? (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span
                                tabIndex={0}
                                className={cn(
                                  "inline-flex items-center rounded border px-1 py-0.5 font-mono text-[9px] font-semibold leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
                                  warnKind === "BOM"
                                    ? "border-[var(--diff-missing-border)] bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)]"
                                    : "border-[var(--diff-surplus-border)] bg-[var(--diff-surplus-bg)] text-[var(--diff-surplus-fg)]",
                                )}
                              >
                                {warnKind === "BOM" ? "SL!" : "Xem"}
                              </span>
                            </TooltipTrigger>
                            <TooltipContent className="max-w-xs space-y-1 text-[11px]">
                              {warnMessages.map((msg, i) => (
                                <div key={i}>{msg}</div>
                              ))}
                            </TooltipContent>
                          </Tooltip>
                        ) : null}
                      </div>
                    </div>
                  </TableCell>

                  <TableCell className="px-1.5 text-center text-[11px] text-muted-foreground">
                    {row.unitId}
                  </TableCell>

                  <TableCell className="px-1 text-right">
                    {fieldCell(
                      row,
                      rowIdx,
                      0,
                      "prevStock",
                      row.prevStockFinal,
                      row.prevStockRaw,
                    )}
                  </TableCell>
                  <TableCell className="px-1 text-right">
                    {fieldCell(
                      row,
                      rowIdx,
                      1,
                      "nhap",
                      row.nhapFinal,
                      row.nhapRaw,
                    )}
                  </TableCell>
                  <TableCell className="px-1 text-right">
                    {fieldCell(
                      row,
                      rowIdx,
                      2,
                      "ban",
                      row.banFinal,
                      row.banRaw,
                    )}
                  </TableCell>
                  <TableCell className="px-1 text-right">
                    {fieldCell(
                      row,
                      rowIdx,
                      3,
                      "xuatHuy",
                      row.xuatHuyFinal,
                      row.xuatHuyRaw,
                    )}
                  </TableCell>
                  <TableCell className="px-1 text-right">
                    {fieldCell(
                      row,
                      rowIdx,
                      4,
                      "closingStock",
                      row.closingFinal,
                      row.closingRaw,
                    )}
                  </TableCell>

                  <TableCell className="px-2.5 text-right">
                    {hasDiffPos ? (
                      <span className="inline-flex items-center justify-end min-w-12 px-1.5 py-0.5 rounded-md border border-[var(--diff-missing-border)] bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)] font-mono font-semibold text-xs tabular-nums leading-tight">
                        {formatDiff(row.diff)}
                      </span>
                    ) : hasDiffNeg ? (
                      <span className="inline-flex items-center justify-end min-w-12 px-1.5 py-0.5 rounded-md border border-[var(--diff-surplus-border)] bg-[var(--diff-surplus-bg)] text-[var(--diff-surplus-fg)] font-mono font-semibold text-xs tabular-nums leading-tight">
                        {formatDiff(row.diff)}
                      </span>
                    ) : (
                      <span className="inline-flex items-center justify-end gap-1 font-mono text-xs tabular-nums text-muted-foreground">
                        <Check
                          strokeWidth={2}
                          aria-hidden="true"
                          className="size-3 text-[var(--diff-ok-fg)]"
                        />
                        0
                      </span>
                    )}
                  </TableCell>

                  <TableCell className="px-2.5">
                    {isOverridden ? (
                      <div className="flex items-center gap-1">
                        <Input
                          value={row.overrideReason ?? ""}
                          onChange={(e) =>
                            updateOverrideReason(row.itemId, e.target.value)
                          }
                          placeholder="Lý do sửa tay…"
                          aria-label={`Lý do sửa tay cho ${row.itemId}`}
                          autoComplete="off"
                          className="h-7 text-xs bg-card"
                        />
                        <button
                          type="button"
                          title="Hoàn tác toàn bộ dòng"
                          aria-label={`Hoàn tác dòng ${row.itemId}`}
                          onClick={() => undoOverride(row.itemId)}
                          className="size-7 rounded-md shrink-0 inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                        >
                          <RotateCcw
                            strokeWidth={1.75}
                            aria-hidden="true"
                            className="size-3.5"
                          />
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-muted-foreground/45">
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
