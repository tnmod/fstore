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
    <div className="flex items-center justify-end gap-0.5 group">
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
              "w-16 h-7 rounded px-1.5 text-right text-xs tabular-nums border outline-none transition-colors",
              isOverridden
                ? "bg-[#F4B084] border-[#d68149] text-slate-950 font-semibold"
                : "bg-transparent border-transparent hover:border-slate-300 focus:bg-white focus:border-amber-500",
            )}
          />
        </TooltipTrigger>
        <TooltipContent side="top">
          <div className="space-y-0.5 text-[11px]">
            <div>
              <strong>{label}</strong>
            </div>
            <div>Số gốc từ file: {formatQty(rawValue)}</div>
            {isOverridden ? (
              <div className="text-amber-200">
                Đã sửa tay → {formatQty(value)}
              </div>
            ) : (
              <div className="opacity-75">Bấm để sửa tay</div>
            )}
          </div>
        </TooltipContent>
      </Tooltip>

      {isOverridden ? (
        <button
          type="button"
          onClick={onUndo}
          title="Khôi phục số gốc"
          className="text-slate-600 hover:text-slate-950 p-0.5 rounded"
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
    <div className="rounded-lg border bg-card overflow-hidden">
      <Table>
        <TableHeader className="bg-slate-100 sticky top-0 z-10">
          <TableRow>
            <TableHead className="w-10 text-center text-xs">#</TableHead>
            <TableHead className="w-28 text-xs">Mã hàng</TableHead>
            <TableHead className="min-w-52 text-xs">Tên sản phẩm</TableHead>
            <TableHead className="w-14 text-center text-xs">ĐVT</TableHead>
            <TableHead className="w-20 text-right text-xs">Tồn trước</TableHead>
            <TableHead className="w-20 text-right text-xs">Nhập</TableHead>
            <TableHead className="w-20 text-right text-xs">Bán</TableHead>
            <TableHead className="w-20 text-right text-xs">Xuất hủy</TableHead>
            <TableHead className="w-20 text-right text-xs">Tồn cuối</TableHead>
            <TableHead className="w-24 text-center text-xs">
              Chênh lệch
            </TableHead>
            <TableHead className="min-w-44 text-xs">
              Ghi chú sửa tay
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={11}
                className="text-center py-10 text-xs text-muted-foreground"
              >
                Không có dòng sản phẩm nào khớp bộ lọc hiện tại.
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

              return (
                <TableRow
                  key={row.itemId}
                  id={`row-${row.itemId}`}
                  className={cn(
                    "transition-colors",
                    highlightItemId === row.itemId &&
                      "ring-2 ring-inset ring-amber-500 bg-amber-50",
                    isOverridden &&
                      highlightItemId !== row.itemId &&
                      "bg-[#F4B084]/15",
                  )}
                >
                  <TableCell className="text-center text-xs text-muted-foreground tabular-nums">
                    {idx + 1}
                  </TableCell>
                  <TableCell className="text-xs font-mono font-semibold">
                    <div className="flex items-center gap-1">
                      <span>{row.itemId}</span>
                      {row.isNewMasterItem ? (
                        <Badge className="bg-sky-600 text-white h-4 px-1 text-[9px]">
                          Mới
                        </Badge>
                      ) : null}
                      {hasWarn ? (
                        <span
                          className="size-2 rounded-full bg-amber-500 shrink-0"
                          title="Có cảnh báo ở tab Cảnh báo"
                        />
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="text-xs">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate max-w-64" title={row.itemName}>
                        {row.itemName}
                      </span>
                      {hasInfo ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              className="text-sky-600 hover:text-sky-800 shrink-0"
                              aria-label="Chi tiết gộp mã"
                            >
                              <Info className="size-3.5" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-xs space-y-1 text-[11px]">
                            <div>
                              <strong>Chi tiết dữ liệu nguồn</strong>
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
                              <div className="text-amber-200">
                                Có dòng bán 0₫ đã được cộng gộp đầy đủ.
                              </div>
                            ) : null}
                            {row.aliasBreakdown.length > 0 ? (
                              <div className="pt-1 border-t border-white/20 space-y-0.5">
                                <div className="font-semibold">
                                  Đã cộng từ mã Alias:
                                </div>
                                {row.aliasBreakdown.map((ab, i) => (
                                  <div key={i}>
                                    • {ab.sourceCode} ({sourceShortLabel(ab.source)}
                                    ): +{formatQty(ab.quantity)}
                                  </div>
                                ))}
                              </div>
                            ) : null}
                          </TooltipContent>
                        </Tooltip>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="text-center text-xs text-muted-foreground">
                    {row.unitId}
                  </TableCell>
                  <TableCell className="text-right">
                    {fieldCell(
                      row,
                      "prevStock",
                      row.prevStockFinal,
                      row.prevStockRaw,
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {fieldCell(row, "nhap", row.nhapFinal, row.nhapRaw)}
                  </TableCell>
                  <TableCell className="text-right">
                    {fieldCell(row, "ban", row.banFinal, row.banRaw)}
                  </TableCell>
                  <TableCell className="text-right">
                    {fieldCell(
                      row,
                      "xuatHuy",
                      row.xuatHuyFinal,
                      row.xuatHuyRaw,
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {fieldCell(
                      row,
                      "closingStock",
                      row.closingFinal,
                      row.closingRaw,
                    )}
                  </TableCell>
                  <TableCell className="text-center">
                    <span
                      className={cn(
                        "inline-flex items-center justify-center min-w-14 px-2 py-0.5 rounded font-bold text-xs tabular-nums",
                        hasDiffPos && "bg-[#FF0000] text-white",
                        hasDiffNeg && "bg-[#FFFF00] text-slate-950 border border-amber-400",
                        !hasDiffPos &&
                          !hasDiffNeg &&
                          "bg-emerald-50 text-emerald-700 border border-emerald-200",
                      )}
                    >
                      {formatDiff(row.diff)}
                    </span>
                  </TableCell>
                  <TableCell>
                    {isOverridden ? (
                      <div className="flex items-center gap-1">
                        <Input
                          value={row.overrideReason ?? ""}
                          onChange={(e) =>
                            updateOverrideReason(row.itemId, e.target.value)
                          }
                          placeholder="Lý do sửa tay..."
                          className="h-7 text-xs bg-white"
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7 shrink-0"
                          title="Hoàn tác toàn bộ dòng"
                          onClick={() => undoOverride(row.itemId)}
                        >
                          <RotateCcw className="size-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-muted-foreground/60">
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
