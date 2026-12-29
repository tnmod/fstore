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
import { ScrollArea } from "@/components/ui/scroll-area";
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
          <DialogTitle className="flex items-center gap-2">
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
              Đây <strong>không phải</strong> phiên chốt gần nhất. Nếu bạn mở
              lại và sửa Tồn cuối ngày này, hãy kiểm tra lại Tồn trước của các
              ngày sau đang dùng chế độ SQLite liên tiếp.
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
            <AlertDescription>{infoMsg}</AlertDescription>
          </Alert>
        ) : null}

        <ScrollArea className="flex-1 min-h-0 max-h-[50vh] border rounded-lg">
          <Table>
            <TableHeader className="bg-slate-100 sticky top-0">
              <TableRow>
                <TableHead className="text-xs w-28">Mã hàng</TableHead>
                <TableHead className="text-xs">Tên sản phẩm</TableHead>
                <TableHead className="text-xs text-right">Tồn trước</TableHead>
                <TableHead className="text-xs text-right">Nhập</TableHead>
                <TableHead className="text-xs text-right">Bán</TableHead>
                <TableHead className="text-xs text-right">Xuất hủy</TableHead>
                <TableHead className="text-xs text-right">Tồn cuối</TableHead>
                <TableHead className="text-xs text-center">Lệch</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.map((r) => (
                <TableRow
                  key={r.itemId}
                  className={cn(
                    r.overriddenFields.length > 0 && "bg-[#F4B084]/20",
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
                        "inline-block min-w-10 px-1.5 py-0.5 rounded text-xs font-bold tabular-nums",
                        r.diff > 1e-6 && "bg-[#FF0000] text-white",
                        r.diff < -1e-6 &&
                          "bg-[#FFFF00] text-slate-950 border border-amber-400",
                        Math.abs(r.diff) <= 1e-6 && "text-emerald-700",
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
            <div className="p-3 border-t bg-muted/20 space-y-1.5">
              <div className="text-xs font-semibold">
                Ghi chú chênh lệch ({discrepancyLogs.length})
              </div>
              {discrepancyLogs.map((l) => (
                <div key={l.id} className="text-xs flex flex-wrap gap-2">
                  <span className="font-mono font-semibold">{l.itemId}</span>
                  <Badge variant="outline" className="text-[10px] h-4">
                    {l.reasonType}
                  </Badge>
                  {l.pairedItemId ? (
                    <span className="text-muted-foreground">
                      ↔ {l.pairedItemId}
                    </span>
                  ) : null}
                  <span className="text-muted-foreground">{l.note}</span>
                </div>
              ))}
            </div>
          ) : null}
        </ScrollArea>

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
                <FolderOpen />
                Mở file đã xuất
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void handleReexport()}
            >
              <Download />
              Xuất lại file sạch
            </Button>
          </div>
          <Button
            size="sm"
            disabled={busy}
            className="bg-amber-600 hover:bg-amber-700 text-white"
            onClick={() => void handleReopen()}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Edit3 />}
            Mở lại để sửa
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
