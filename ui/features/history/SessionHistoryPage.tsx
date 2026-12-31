import { useEffect, useState } from "react";
import { Check, Eye, FolderOpen, History, Loader2, RefreshCw } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SessionDetailDrawer } from "@/features/history/SessionDetailDrawer";
import {
  extractErrorMessage,
  formatDateTimeVn,
  formatDateVn,
} from "@/lib/format";
import { api } from "@/lib/tauri";
import type { SessionDetail, SessionSummary } from "@/types/fstore";

export function SessionHistoryPage() {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<SessionDetail | null>(
    null,
  );

  const loadSessions = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listSessions();
      setSessions(list);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSessions();
  }, []);

  const openDetail = async (id: number) => {
    try {
      const detail = await api.getSessionDetail(id);
      setSelectedDetail(detail);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  return (
    <div className="space-y-3 max-w-5xl mx-auto w-full">
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <section className="rounded-lg border border-border bg-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <History strokeWidth={1.75} aria-hidden="true" className="size-3.5" />
              Lịch sử đối chiếu (
              <span className="font-mono tabular-nums">{sessions.length}</span>)
            </h2>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Xem lại kết quả các ngày trước, tải lại file Excel hoặc chỉnh sửa
              lại khi cần.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadSessions()}
            disabled={loading}
          >
            {loading ? (
              <Loader2
                strokeWidth={1.75}
                aria-hidden="true"
                className="animate-spin"
              />
            ) : (
              <RefreshCw strokeWidth={1.75} aria-hidden="true" />
            )}
            Làm mới
          </Button>
        </div>

        <Table ariaLabel="Lịch sử đối chiếu">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-28">Ngày</TableHead>
              <TableHead className="w-32">Nguồn tồn đầu</TableHead>
              <TableHead className="text-right w-24">Tổng số</TableHead>
              <TableHead className="text-right w-20">Khớp</TableHead>
              <TableHead className="text-right w-24">Bị lệch</TableHead>
              <TableHead className="text-right w-20">Sửa tay</TableHead>
              <TableHead className="w-40">Lưu lúc</TableHead>
              <TableHead className="text-right">Thao tác</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sessions.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={8}
                  className="text-center py-12 text-xs text-muted-foreground"
                >
                  {loading
                    ? "Đang tải lịch sử…"
                    : "Chưa có dữ liệu lịch sử nào."}
                </TableCell>
              </TableRow>
            ) : (
              sessions.map((s) => (
                <TableRow
                  key={s.id}
                  className="cursor-pointer"
                  onClick={(e) => {
                    if (
                      (e.target as HTMLElement).closest(
                        "button, a, input, [role='checkbox']",
                      )
                    ) {
                      return;
                    }
                    void openDetail(s.id);
                  }}
                >
                  <TableCell className="text-xs font-mono font-medium tabular-nums">
                    {formatDateVn(s.reconcileDate)}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-[10px]">
                      {s.sourceMode === "excel" ? "File tháng" : "Trên máy"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-right font-mono tabular-nums">
                    {s.totalItems}
                  </TableCell>
                  <TableCell className="text-xs text-right font-mono tabular-nums text-[var(--diff-ok-fg)] font-medium">
                    {s.matchedCount}
                  </TableCell>
                  <TableCell className="text-right">
                    {s.discrepancyCount > 0 ? (
                      <span className="inline-flex items-center justify-end min-w-10 px-1.5 py-0.5 rounded-md border border-[var(--diff-missing-border)] bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)] font-mono font-semibold text-xs tabular-nums leading-tight">
                        {s.discrepancyCount}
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
                  <TableCell className="text-right">
                    {(s.overriddenCount ?? 0) > 0 ? (
                      <span className="inline-flex items-center justify-end min-w-8 px-1.5 py-0.5 rounded-md border border-[var(--override-border)] bg-[var(--override-bg)] text-[var(--override-fg)] font-mono font-semibold text-xs tabular-nums leading-tight">
                        {s.overriddenCount}
                      </span>
                    ) : (
                      <span className="font-mono text-xs tabular-nums text-muted-foreground/50">
                        0
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground font-mono tabular-nums">
                    {formatDateTimeVn(s.createdAt)}
                  </TableCell>
                  <TableCell className="text-right space-x-1">
                    {s.outputExcelPath ? (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-7"
                        title="Mở thư mục file Excel"
                        aria-label={`Mở thư mục file ngày ${formatDateVn(s.reconcileDate)}`}
                        onClick={() =>
                          void api.revealInExplorer(s.outputExcelPath!)
                        }
                      >
                        <FolderOpen strokeWidth={1.75} aria-hidden="true" />
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void openDetail(s.id)}
                    >
                      <Eye strokeWidth={1.75} aria-hidden="true" />
                      Chi tiết
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </section>

      <SessionDetailDrawer
        detail={selectedDetail}
        onClose={() => setSelectedDetail(null)}
        onReopened={() => void loadSessions()}
      />
    </div>
  );
}
