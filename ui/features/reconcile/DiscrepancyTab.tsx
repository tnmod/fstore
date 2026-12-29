import { ArrowLeftRight, CheckCircle2, Link2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DISCREPANCY_REASON_OPTIONS, formatDiff } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useReconcileStore } from "@/store/useReconcileStore";

export function DiscrepancyTab() {
  const result = useReconcileStore((s) => s.result);
  const discrepancyNotes = useReconcileStore((s) => s.discrepancyNotes);
  const confirmMiskeyPair = useReconcileStore((s) => s.confirmMiskeyPair);
  const upsertDiscrepancyNote = useReconcileStore(
    (s) => s.upsertDiscrepancyNote,
  );

  if (!result) return null;

  const discrepancyRows = result.rows.filter((r) => Math.abs(r.diff) > 1e-6);
  const pairs = result.pairSuggestions;

  if (discrepancyRows.length === 0) {
    return (
      <Card className="border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-950/25">
        <CardContent className="py-12 text-center space-y-2">
          <CheckCircle2 className="size-10 text-emerald-600 dark:text-emerald-400 mx-auto" />
          <div className="font-semibold text-emerald-900 dark:text-emerald-200">
            Toàn bộ {result.rows.length} sản phẩm đã khớp 100% (Chênh lệch = 0).
          </div>
          <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80">
            Bạn có thể chuyển sang Bước 3 để chốt phiên và xuất Excel.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {pairs.length > 0 ? (
        <Card className="py-4 gap-3 border-brand-gold/40 bg-brand-gold-soft/35 dark:bg-brand-gold-soft/20">
          <CardHeader className="px-4 pb-0">
            <CardTitle className="text-sm flex items-center gap-2">
              <ArrowLeftRight className="size-4 text-brand-gold" />
              Gợi ý ghép cặp nghi ngờ bấm nhầm (+k / −k)
            </CardTitle>
            <CardDescription>
              Các cặp cùng nhóm hàng có chênh lệch đối xứng. Xác nhận 1 lần để
              tự liên kết ghi chú cho cả 2 mã khi xuất sheet{" "}
              <code className="font-mono text-[11px]">NOTE LỆCH</code>.
            </CardDescription>
          </CardHeader>
          <CardContent
            className={cn(
              "px-4 grid gap-3",
              pairs.length > 1 ? "grid-cols-1 xl:grid-cols-2" : "grid-cols-1",
            )}
          >
            {pairs.map((p) => {
              const isPaired =
                discrepancyNotes[p.posItemId]?.pairedItemId === p.negItemId &&
                discrepancyNotes[p.negItemId]?.pairedItemId === p.posItemId;
              return (
                <div
                  key={`${p.posItemId}-${p.negItemId}`}
                  className={cn(
                    "rounded-xl border bg-card p-3.5 space-y-3 shadow-xs transition-colors",
                    isPaired
                      ? "border-emerald-400 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/25"
                      : "border-border/80",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="text-[10px] h-5 px-1.5">
                        {p.productGroup}
                      </Badge>
                      {p.isExactOffset ? (
                        <Badge className="bg-brand-gold text-white text-[10px] h-5 px-1.5">
                          Đối xứng chuẩn
                        </Badge>
                      ) : null}
                    </div>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      Độ khớp: {p.score} điểm
                    </span>
                  </div>

                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-xs">
                    <div className="min-w-0 rounded-lg bg-muted/45 border border-border/60 p-2.5">
                      <div className="font-mono font-semibold">
                        {p.posItemId}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate mt-0.5">
                        {p.posItemName}
                      </div>
                      <span className="inline-block mt-1.5 px-2 py-0.5 rounded-md bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)] font-bold tabular-nums text-[11px]">
                        {formatDiff(p.posDiff)}
                      </span>
                    </div>

                    <ArrowLeftRight className="size-4 text-muted-foreground shrink-0" />

                    <div className="min-w-0 rounded-lg bg-muted/45 border border-border/60 p-2.5 text-right">
                      <div className="font-mono font-semibold">
                        {p.negItemId}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate mt-0.5">
                        {p.negItemName}
                      </div>
                      <span className="inline-block mt-1.5 px-2 py-0.5 rounded-md bg-[var(--diff-surplus-bg)] text-[var(--diff-surplus-fg)] border border-[var(--diff-surplus-border)] font-bold tabular-nums text-[11px]">
                        {formatDiff(p.negDiff)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/70">
                    <span className="text-[11px] text-muted-foreground">
                      {p.reasonHint}
                    </span>
                    <Button
                      size="sm"
                      variant={isPaired ? "outline" : "default"}
                      className={cn(
                        "h-7 text-xs shrink-0",
                        isPaired &&
                          "border-emerald-500 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40",
                      )}
                      onClick={() =>
                        confirmMiskeyPair(p.posItemId, p.negItemId, p.reasonHint)
                      }
                    >
                      {isPaired ? (
                        <>
                          <CheckCircle2 className="size-3.5" />
                          Đã ghép cặp
                        </>
                      ) : (
                        <>
                          <Link2 className="size-3.5" />
                          Xác nhận bấm nhầm
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      <Card className="py-4 gap-3">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="text-sm">
            Danh sách {discrepancyRows.length} mã có chênh lệch ≠ 0
          </CardTitle>
          <CardDescription>
            Ghi chú tại đây được lưu vào SQLite và xuất sang sheet{" "}
            <code className="font-mono text-[11px]">NOTE LỆCH</code> (cột A:E) ở
            Bước 3.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4">
          <div className="rounded-xl border border-border/80 overflow-hidden">
            <Table ariaLabel="Danh sách mã chênh lệch">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-24 px-2.5">Mã hàng</TableHead>
                  <TableHead className="min-w-40 px-2.5">Tên bánh</TableHead>
                  <TableHead className="w-16 px-2 text-center">Lệch</TableHead>
                  <TableHead className="w-36 px-2">Loại lý do</TableHead>
                  <TableHead className="w-28 px-2">Ghép cặp</TableHead>
                  <TableHead className="min-w-44 px-2.5">Ghi chú chi tiết</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {discrepancyRows.map((row) => {
                  const note = discrepancyNotes[row.itemId];
                  const isPos = row.diff > 0;
                  return (
                    <TableRow key={row.itemId}>
                      <TableCell className="px-2.5 font-mono text-xs font-semibold">
                        {row.itemId}
                      </TableCell>
                      <TableCell className="px-2.5 text-xs max-w-44 truncate">
                        {row.itemName}
                      </TableCell>
                      <TableCell className="px-2 text-center">
                        <span
                          className={cn(
                            "inline-flex items-center justify-center min-w-11 px-1.5 py-0.5 rounded-md font-bold text-xs tabular-nums border",
                            isPos
                              ? "bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)] border-transparent"
                              : "bg-[var(--diff-surplus-bg)] text-[var(--diff-surplus-fg)] border-[var(--diff-surplus-border)]",
                          )}
                        >
                          {formatDiff(row.diff)}
                        </span>
                      </TableCell>
                      <TableCell className="px-2">
                        <Select
                          value={note?.reasonType ?? "Chưa rõ lý do"}
                          onValueChange={(val) =>
                            upsertDiscrepancyNote(row.itemId, {
                              reasonType: val,
                            })
                          }
                        >
                          <SelectTrigger
                            size="sm"
                            className="h-8 text-xs w-full bg-background"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {DISCREPANCY_REASON_OPTIONS.map((opt) => (
                              <SelectItem
                                key={opt}
                                value={opt}
                                className="text-xs"
                              >
                                {opt}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="px-2 font-mono text-xs">
                        {note?.pairedItemId ? (
                          <Badge
                            variant="secondary"
                            className="font-mono text-[10px] px-1.5"
                          >
                            ↔ {note.pairedItemId}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground/60">—</span>
                        )}
                      </TableCell>
                      <TableCell className="px-2.5">
                        <Input
                          value={note?.note ?? ""}
                          onChange={(e) =>
                            upsertDiscrepancyNote(row.itemId, {
                              note: e.target.value,
                            })
                          }
                          placeholder="Nhập nguyên nhân kiểm tra được..."
                          className="h-8 text-xs bg-background"
                        />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
