import { useState } from "react";
import {
  AlertTriangle,
  Download,
  Edit3,
  FolderOpen,
  Loader2,
} from "lucide-react";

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
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const hydrateFromDraft = useReconcileStore((s) => s.hydrateFromDraft);
  const setActiveRoute = useNavigationStore((s) => s.setActiveRoute);

  if (!detail) return null;

  const { summary, lines, discrepancyLogs, isLatestFinalized } = detail;

  const handleReexport = async () => {
    setError(null);
    setInfoMsg(null);
    const out = await pickSaveExcelPath(
      `XUAT_LAI_${summary.reconcileDate.replaceAll("-", "")}.xlsx`,
    );
    if (!out) return;
    setBusy(true);
    try {
      const res = await api.reexportSession(summary.id, out);
      setInfoMsg(`Đã xuất lại file sạch tại: ${res.outputPath}`);
    } catch (err) {
      setError(extractErrorMessage(err));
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
      setActiveRoute("reconcile");
      onReopened();
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(detail)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-4xl max-h-[88vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 flex-wrap">
            Chi tiết phiên ngày {formatDateVn(summary.reconcileDate)}
            <Badge variant="secondary">
              {summary.sourceMode === "excel" ? "Excel tháng" : "SQLite"}
            </Badge>
          </DialogTitle>
          <DialogDescription>
            Chốt lúc {formatDateTimeVn(summary.createdAt)} ·{" "}
            {summary.totalItems} SKU · Khớp {summary.matchedCount} · Lệch{" "}
            {summary.discrepancyCount}
          </DialogDescription>
        </DialogHeader>

        {!isLatestFinalized ? (
          <Alert variant="warning">
            <AlertTriangle />
            <AlertTitle>Cảnh báo chuỗi tồn kho liên tiếp</AlertTitle>
            <AlertDescription>
              <span>
                Đây <strong>không phải</strong> phiên chốt gần nhất. Nếu mở lại
                và sửa Tồn cuối ngày này, hãy kiểm tra lại Tồn trước của các
                ngày sau đang dùng chế độ SQLite.
              </span>
            </AlertDescription>
          </Alert>
        ) : null}

        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        {infoMsg ? (
          <Alert variant="success">
            <AlertDescription className="font-mono break-all">
              {infoMsg}
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="flex-1 min-h-0 overflow-hidden rounded-xl border border-border/80 flex flex-col">
          <Table
            ariaLabel="Chi tiết các dòng sản phẩm trong phiên"
            containerClassName="max-h-[48vh]"
          >
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-28">Mã hàng</TableHead>
                <TableHead>Tên sản phẩm</TableHead>
                <TableHead className="text-right">Tồn trước</TableHead>
                <TableHead className="text-right">Nhập</TableHead>
                <TableHead className="text-right">Bán</TableHead>
                <TableHead className="text-right">Xuất hủy</TableHead>
                <TableHead className="text-right">Tồn cuối</TableHead>
                <TableHead className="text-center">Lệch</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.map((r) => (
                <TableRow
                  key={r.itemId}
                  className={cn(
                    r.overriddenFields.length > 0 &&
                      "bg-[var(--override-bg-soft)]",
                  )}
                >
                  <TableCell className="font-mono text-xs font-semibold">
                    {r.itemId}
                  </TableCell>
                  <TableCell className="text-xs max-w-52 truncate">
                    {r.itemName}
                  </TableCell>
                  <TableCell className="text-xs text-right tabular-nums">
                    {formatQty(r.prevStockFinal)}
                  </TableCell>
                  <TableCell className="text-xs text-right tabular-nums">
                    {formatQty(r.nhapFinal)}
                  </TableCell>
                  <TableCell className="text-xs text-right tabular-nums">
                    {formatQty(r.banFinal)}
                  </TableCell>
                  <TableCell className="text-xs text-right tabular-nums">
                    {formatQty(r.xuatHuyFinal)}
                  </TableCell>
                  <TableCell className="text-xs text-right tabular-nums">
                    {formatQty(r.closingFinal)}
                  </TableCell>
                  <TableCell className="text-center">
                    <span
                      className={cn(
                        "inline-block min-w-10 px-1.5 py-0.5 rounded-md text-xs font-bold tabular-nums border",
                        r.diff > 1e-6 &&
                          "bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)] border-transparent",
                        r.diff < -1e-6 &&
                          "bg-[var(--diff-surplus-bg)] text-[var(--diff-surplus-fg)] border-[var(--diff-surplus-border)]",
                        Math.abs(r.diff) <= 1e-6 &&
                          "bg-[var(--diff-ok-bg)] text-[var(--diff-ok-fg)] border-[var(--diff-ok-border)]",
                      )}
                    >
                      {formatDiff(r.diff)}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          {discrepancyLogs.length > 0 ? (
            <div className="p-3 border-t border-border bg-muted/35 space-y-1.5 shrink-0">
              <div className="text-xs font-semibold">
                Ghi chú chênh lệch ({discrepancyLogs.length})
              </div>
              {discrepancyLogs.map((l) => (
                <div
                  key={l.id}
                  className="text-xs flex flex-wrap items-center gap-2"
                >
                  <span className="font-mono font-semibold">{l.itemId}</span>
                  <Badge variant="outline" className="text-[10px] h-4">
                    {l.reasonType}
                  </Badge>
                  {l.pairedItemId ? (
                    <span className="font-mono text-[11px] text-muted-foreground">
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
                <FolderOpen className="size-3.5" />
                Mở file đã xuất
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void handleReexport()}
            >
              <Download className="size-3.5" />
              Xuất lại file sạch
            </Button>
          </div>
          <Button
            size="sm"
            disabled={busy}
            className="bg-brand-gold hover:opacity-90 text-white"
            onClick={() => void handleReopen()}
          >
            {busy ? (
              <Loader2 className="animate-spin" />
            ) : (
              <Edit3 className="size-3.5" />
            )}
            Mở lại để sửa
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
