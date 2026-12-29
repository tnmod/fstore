import { useEffect, useState } from "react";
import { Eye, FolderOpen, History, Loader2, RefreshCw } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
    <div className="space-y-4 max-w-6xl mx-auto">
      <Card className="py-4 gap-3">
        <CardHeader className="px-4 pb-0 flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="text-sm flex items-center gap-2">
              <History className="size-4 text-brand-gold" />
              Các phiên đối chiếu đã chốt ({sessions.length})
            </CardTitle>
            <CardDescription>
              Mỗi ngày chỉ có 1 phiên chốt chính thức (FINALIZED); mở lại bất kỳ
              phiên nào dưới dạng bản nháp (DRAFT) để sửa.
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadSessions()}
            disabled={loading}
          >
            {loading ? (
              <Loader2 className="animate-spin" />
            ) : (
              <RefreshCw className="size-3.5" />
            )}
            Tải lại
          </Button>
        </CardHeader>

        <CardContent className="px-4 space-y-3">
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <div className="rounded-xl border border-border/80 overflow-hidden">
            <Table ariaLabel="Lịch sử phiên đối chiếu">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-28">Ngày</TableHead>
                  <TableHead className="w-28">Nguồn</TableHead>
                  <TableHead className="text-center w-24">Tổng SKU</TableHead>
                  <TableHead className="text-center w-20">Khớp</TableHead>
                  <TableHead className="text-center w-24">Lệch ≠ 0</TableHead>
                  <TableHead className="w-44">Chốt lúc</TableHead>
                  <TableHead className="text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sessions.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={7}
                      className="text-center py-10 text-xs text-muted-foreground"
                    >
                      {loading
                        ? "Đang tải lịch sử..."
                        : "Chưa có phiên đối chiếu nào được chốt."}
                    </TableCell>
                  </TableRow>
                ) : (
                  sessions.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="text-xs font-semibold tabular-nums">
                        {formatDateVn(s.reconcileDate)}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[11px]">
                          {s.sourceMode === "excel" ? "Excel tháng" : "SQLite"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-center tabular-nums">
                        {s.totalItems}
                      </TableCell>
                      <TableCell className="text-xs text-center text-emerald-700 dark:text-emerald-400 font-semibold tabular-nums">
                        {s.matchedCount}
                      </TableCell>
                      <TableCell className="text-center">
                        <Badge
                          className={
                            s.discrepancyCount > 0
                              ? "bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)] hover:bg-[var(--diff-missing-bg)] tabular-nums"
                              : "bg-[var(--diff-ok-bg)] text-[var(--diff-ok-fg)] border border-[var(--diff-ok-border)] hover:bg-[var(--diff-ok-bg)] tabular-nums"
                          }
                        >
                          {s.discrepancyCount}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground tabular-nums">
                        {formatDateTimeVn(s.createdAt)}
                      </TableCell>
                      <TableCell className="text-right space-x-1.5">
                        {s.outputExcelPath ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 text-xs"
                            title="Mở thư mục file Excel"
                            aria-label="Mở thư mục file Excel"
                            onClick={() =>
                              void api.revealInExplorer(s.outputExcelPath!)
                            }
                          >
                            <FolderOpen className="size-3.5" />
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() => void openDetail(s.id)}
                        >
                          <Eye className="size-3.5" />
                          Chi tiết
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <SessionDetailDrawer
        detail={selectedDetail}
        onClose={() => setSelectedDetail(null)}
        onReopened={() => void loadSessions()}
      />
    </div>
  );
}
