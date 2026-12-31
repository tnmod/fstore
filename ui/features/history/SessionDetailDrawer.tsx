import { useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Download,
  Edit3,
  FolderOpen,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
  extractErrorMessage,
  formatDateTimeVn,
  formatDateVn,
  formatDiff,
  formatQty,
} from "@/lib/format";
import { api, pickSaveExcelPath } from "@/lib/tauri";
import { cn } from "@/lib/utils";
import { useNavigationStore } from "@/store/useNavigationStore";
import { useReconcileStore } from "@/store/useReconcileStore";
import type { SessionDetail } from "@/types/fstore";

interface SessionDetailDrawerProps {
  detail: SessionDetail | null;
  onClose: () => void;
  onReopened: () => void;
}

export function SessionDetailDrawer({
  detail,
  onClose,
  onReopened,
}: SessionDetailDrawerProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hydrateFromDraft = useReconcileStore((s) => s.hydrateFromDraft);
  const setActiveRoute = useNavigationStore((s) => s.setActiveRoute);
  const lastDetailRef = useRef<SessionDetail | null>(null);
  if (detail) {
    lastDetailRef.current = detail;
  }
  const activeDetail = detail ?? lastDetailRef.current;

  if (!activeDetail) return null;

  const { summary, lines, discrepancyLogs, isLatestFinalized } = activeDetail;
  const overriddenLines = lines.filter((r) => r.overriddenFields.length > 0);
  const renderAuditCell = (
    itemId: string,
    fieldKey: "prevStock" | "nhap" | "ban" | "xuatHuy" | "closingStock",
    rawVal: number,
    finalVal: number,
    isEdited: boolean,
    kitchenLoss?: number,
    kitchenBreakdown?: { voucherCode: string; reason: string; quantity: number }[],
  ) => {
    const showKitchen = fieldKey === "xuatHuy" && (kitchenLoss ?? 0) > 1e-6;
    if (!isEdited && !showKitchen) {
      return (
        <span className="font-mono tabular-nums">{formatQty(finalVal)}</span>
      );
    }
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            className={cn(
              "inline-flex items-center justify-end gap-1 rounded px-1 py-0.5 font-mono tabular-nums",
              isEdited &&
                "bg-[var(--override-bg)] border border-[var(--override-border)] text-[var(--override-fg)] font-semibold",
              !isEdited && showKitchen && "underline decoration-dotted",
            )}
          >
            {formatQty(finalVal)}
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs space-y-0.5 text-[11px]">
          <div className="font-semibold">
            {OVERRIDE_FIELD_LABELS[fieldKey]} — {itemId}
          </div>
          {isEdited ? (
            <div className="tabular-nums">
              Số gốc: <strong>{formatQty(rawVal)}</strong> → Sửa tay:{" "}
              <strong>{formatQty(finalVal)}</strong>
            </div>
          ) : null}
          {showKitchen && kitchenBreakdown ? (
            <div className="pt-0.5 border-t border-current/20 tabular-nums space-y-0.5">
              <div>Hủy bếp đã trừ: −{formatQty(kitchenLoss ?? 0)}</div>
              {kitchenBreakdown.map((k, idx) => (
                <div key={idx} className="font-mono text-[10px] opacity-85">
                  • {k.voucherCode} ({k.reason}): −{formatQty(k.quantity)}
                </div>
              ))}
            </div>
          ) : null}
        </TooltipContent>
      </Tooltip>
    );
  };

  const handleReexport = async () => {
    setError(null);
    const out = await pickSaveExcelPath(
      `XUAT_LAI_${summary.reconcileDate.replaceAll("-", "")}.xlsx`,
    );
    if (!out) return;
    setBusy(true);
    try {
      const res = await api.reexportSession(summary.id, out);
      toast.success(`Đã xuất lại file Excel: ${res.outputPath}`);
    } catch (err) {
      const msg = extractErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleReopen = async () => {
    setError(null);
    setBusy(true);
    try {
      const draft = await api.reopenSessionAsDraft(summary.reconcileDate);
      await hydrateFromDraft(draft);
      onClose();
      onReopened();
      setActiveRoute("reconcile");
      toast.info(
        `Đã mở ngày ${formatDateVn(summary.reconcileDate)} để chỉnh sửa`,
      );
    } catch (err) {
      const msg = extractErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(detail)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-4xl max-h-[88vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 flex-wrap">
            Chi tiết ngày{" "}
            <span className="font-mono tabular-nums">
              {formatDateVn(summary.reconcileDate)}
            </span>
            <Badge variant="outline">
              {summary.sourceMode === "excel" ? "File tháng" : "Trên máy"}
            </Badge>
          </DialogTitle>
          <DialogDescription className="font-mono tabular-nums">
            Lưu lúc {formatDateTimeVn(summary.createdAt)}
            {summary.prevSourceDate
              ? ` · Tồn đầu từ ${formatDateVn(summary.prevSourceDate)}`
              : ""}{" "}
            · {summary.totalItems} sản phẩm · Khớp {summary.matchedCount} · Bị
            lệch {summary.discrepancyCount}
            {overriddenLines.length > 0
              ? ` · Sửa tay ${overriddenLines.length} dòng`
              : ""}
          </DialogDescription>
        </DialogHeader>

        {!isLatestFinalized ? (
          <Alert variant="warning">
            <AlertTriangle strokeWidth={1.75} aria-hidden="true" />
            <AlertTitle>Lưu ý tồn kho các ngày sau</AlertTitle>
            <AlertDescription>
              Đây <strong>không phải</strong> ngày mới nhất. Nếu bạn sửa số tồn
              cuối ở ngày này, nhớ kiểm tra lại tồn đầu của các ngày tiếp theo.
            </AlertDescription>
          </Alert>
        ) : null}

        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        <div className="flex-1 min-h-0 overflow-hidden rounded-lg border border-border flex flex-col">
          <Table
            ariaLabel="Chi tiết các dòng sản phẩm trong phiên"
            containerClassName="max-h-[48vh]"
          >
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-28">Mã hàng</TableHead>
                <TableHead>Tên sản phẩm</TableHead>
                <TableHead className="text-right w-20">Tồn đầu</TableHead>
                <TableHead className="text-right w-16">Nhập</TableHead>
                <TableHead className="text-right w-16">Bán</TableHead>
                <TableHead className="text-right w-20">Xuất hủy</TableHead>
                <TableHead className="text-right w-20">Tồn cuối</TableHead>
                <TableHead className="text-right w-20">Lệch</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.map((r) => (
                <TableRow
                  key={r.itemId}
                  className={cn(
                    r.overriddenFields.length > 0 &&
                      "bg-[var(--override-bg-solid)]",
                  )}
                >
                  <TableCell
                    translate="no"
                    className="font-mono text-xs font-medium select-text"
                  >
                    {r.itemId}
                  </TableCell>
                  <TableCell
                    className="text-xs max-w-52 truncate select-text"
                    title={r.itemName}
                  >
                    {r.itemName}
                  </TableCell>
                  <TableCell className="text-xs text-right font-mono tabular-nums">
                    {renderAuditCell(
                      r.itemId,
                      "prevStock",
                      r.prevStockRaw,
                      r.prevStockFinal,
                      r.overriddenFields.includes("prevStock"),
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-right font-mono tabular-nums">
                    {renderAuditCell(
                      r.itemId,
                      "nhap",
                      r.nhapRaw,
                      r.nhapFinal,
                      r.overriddenFields.includes("nhap"),
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-right font-mono tabular-nums">
                    {renderAuditCell(
                      r.itemId,
                      "ban",
                      r.banRaw,
                      r.banFinal,
                      r.overriddenFields.includes("ban"),
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-right font-mono tabular-nums">
                    {renderAuditCell(
                      r.itemId,
                      "xuatHuy",
                      r.xuatHuyRaw,
                      r.xuatHuyFinal,
                      r.overriddenFields.includes("xuatHuy"),
                      r.xuatHuyKitchenRaw,
                      r.kitchenLossBreakdown,
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-right font-mono tabular-nums">
                    {renderAuditCell(
                      r.itemId,
                      "closingStock",
                      r.closingRaw,
                      r.closingFinal,
                      r.overriddenFields.includes("closingStock"),
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {r.diff > 1e-6 ? (
                      <span className="inline-flex items-center justify-end min-w-10 px-1.5 py-0.5 rounded-md border border-[var(--diff-missing-border)] bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)] text-xs font-mono font-semibold tabular-nums leading-tight">
                        {formatDiff(r.diff)}
                      </span>
                    ) : r.diff < -1e-6 ? (
                      <span className="inline-flex items-center justify-end min-w-10 px-1.5 py-0.5 rounded-md border border-[var(--diff-surplus-border)] bg-[var(--diff-surplus-bg)] text-[var(--diff-surplus-fg)] text-xs font-mono font-semibold tabular-nums leading-tight">
                        {formatDiff(r.diff)}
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
                </TableRow>
              ))}
            </TableBody>
          </Table>

          {overriddenLines.length > 0 ? (
            <div className="p-3 border-t border-border bg-[var(--override-bg)]/35 space-y-1.5 shrink-0 max-h-32 overflow-y-auto">
              <div className="text-xs font-semibold text-foreground">
                Nhật ký sửa tay (
                <span className="font-mono tabular-nums">
                  {overriddenLines.length}
                </span>
                )
              </div>
              {overriddenLines.map((r) => {
                const changes = (
                  [
                    ["prevStock", r.prevStockRaw, r.prevStockFinal],
                    ["nhap", r.nhapRaw, r.nhapFinal],
                    ["ban", r.banRaw, r.banFinal],
                    ["xuatHuy", r.xuatHuyRaw, r.xuatHuyFinal],
                    ["closingStock", r.closingRaw, r.closingFinal],
                  ] as const
                )
                  .filter(([k]) => r.overriddenFields.includes(k))
                  .map(
                    ([k, rawV, finV]) =>
                      `${OVERRIDE_FIELD_LABELS[k]} ${formatQty(rawV)} → ${formatQty(finV)}`,
                  )
                  .join(" · ");
                return (
                  <div
                    key={r.itemId}
                    className="text-xs flex flex-wrap items-center gap-x-2 gap-y-0.5"
                  >
                    <span translate="no" className="font-mono font-semibold">
                      {r.itemId}
                    </span>
                    <span className="text-muted-foreground">{r.itemName}</span>
                    <Badge
                      variant="outline"
                      className="font-mono text-[10px] border-[var(--override-border)] bg-[var(--override-bg)] text-[var(--override-fg)]"
                    >
                      {changes}
                    </Badge>
                    {r.overrideReason?.trim() ? (
                      <span className="text-foreground">
                        Lý do: {r.overrideReason}
                      </span>
                    ) : (
                      <span className="text-[var(--diff-surplus-fg)] font-medium">
                        Chưa ghi lý do
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ) : null}

          {discrepancyLogs.length > 0 ? (
            <div className="p-3 border-t border-border bg-sidebar space-y-1.5 shrink-0">
              <div className="text-xs font-semibold text-foreground">
                Ghi chú chênh lệch (
                <span className="font-mono tabular-nums">
                  {discrepancyLogs.length}
                </span>
                )
              </div>
              {discrepancyLogs.map((l) => (
                <div
                  key={l.id}
                  className="text-xs flex flex-wrap items-center gap-2"
                >
                  <span translate="no" className="font-mono font-medium">
                    {l.itemId}
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    {l.reasonType}
                  </Badge>
                  {l.pairedItemId ? (
                    <span
                      translate="no"
                      className="font-mono text-[11px] text-muted-foreground"
                    >
                      ↔ {l.pairedItemId}
                    </span>
                  ) : null}
                  <span className="text-muted-foreground">{l.note}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          <div className="flex items-center gap-2">
            {summary.outputExcelPath ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  void api.revealInExplorer(summary.outputExcelPath!)
                }
              >
                <FolderOpen strokeWidth={1.75} aria-hidden="true" />
                Mở file đã xuất
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void handleReexport()}
            >
              <Download strokeWidth={1.75} aria-hidden="true" />
              Xuất lại Excel
            </Button>
          </div>
          <Button
            size="sm"
            disabled={busy}
            onClick={() => void handleReopen()}
          >
            {busy ? (
              <Loader2
                strokeWidth={1.75}
                aria-hidden="true"
                className="animate-spin"
              />
            ) : (
              <Edit3 strokeWidth={1.75} aria-hidden="true" />
            )}
            Chỉnh sửa lại
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
