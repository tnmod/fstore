import { ArrowLeftRight, CheckCircle2, Link2 } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  DISCREPANCY_REASON_OPTIONS,
  formatDiff,
  formatProductGroupVn,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { useReconcileStore } from "@/store/useReconcileStore";

export function DiscrepancyTab() {
  const result = useReconcileStore((s) => s.result);
  const discrepancyNotes = useReconcileStore((s) => s.discrepancyNotes);
  const confirmMiskeyPair = useReconcileStore((s) => s.confirmMiskeyPair);
  const setMiskeyPairPushToSystemTasks = useReconcileStore(
    (s) => s.setMiskeyPairPushToSystemTasks,
  );
  const upsertDiscrepancyNote = useReconcileStore(
    (s) => s.upsertDiscrepancyNote,
  );

  if (!result) return null;

  const discrepancyRows = result.rows.filter((r) => Math.abs(r.diff) > 1e-6);
  const pairs = result.pairSuggestions;

  if (discrepancyRows.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-card py-14 text-center space-y-2">
        <CheckCircle2
          strokeWidth={1.75}
          aria-hidden="true"
          className="size-8 text-[var(--diff-ok-fg)] mx-auto"
        />
        <div className="text-sm font-semibold text-foreground">
          Toàn bộ {result.rows.length} sản phẩm đã khớp 100%
        </div>
        <p className="text-xs text-muted-foreground">
          Chênh lệch bằng 0 trên mọi sản phẩm. Chuyển sang bước Xuất dữ liệu
          để lưu và tải file Excel.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {pairs.length > 0 ? (
        <section aria-label="Gợi ý ghép cặp bấm nhầm" className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <ArrowLeftRight
                strokeWidth={1.75}
                aria-hidden="true"
                className="size-4 text-foreground"
              />
              <h2 className="text-xs font-semibold text-foreground">
                Gợi ý các cặp nghi bán nhầm mã
              </h2>
              <Badge variant="outline" className="font-mono tabular-nums">
                {pairs.length}
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Xác nhận 1 lần để tự ghi chú liên kết cho cả 2 sản phẩm khi xuất
              bảng <code className="font-mono">NOTE LỆCH</code>.
            </p>
          </div>

          <div
            className={cn(
              "grid gap-3",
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
                    "rounded-lg border bg-card p-3.5 space-y-3 transition-[border-color] duration-[140ms] ease-[var(--ease-out)]",
                    isPaired
                      ? "border-emerald-300 dark:border-emerald-800"
                      : "border-border",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="text-[10px]">
                        {formatProductGroupVn(p.productGroup)}
                      </Badge>
                      {p.isExactOffset ? (
                        <Badge variant="secondary" className="text-[10px]">
                          Lệch bù trừ ±
                        </Badge>
                      ) : null}
                    </div>
                    <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
                      Khả năng trùng: {p.score} điểm
                    </span>
                  </div>

                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2.5 text-xs">
                    <div className="min-w-0 rounded-md border border-[var(--diff-missing-border)] bg-[var(--diff-missing-bg)]/60 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          translate="no"
                          className="font-mono font-semibold text-foreground select-text"
                        >
                          {p.posItemId}
                        </span>
                        <span className="px-1.5 py-0.5 rounded border border-[var(--diff-missing-border)] bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)] font-mono font-semibold tabular-nums text-[11px]">
                          {formatDiff(p.posDiff)}
                        </span>
                      </div>
                      <div
                        className="text-[11px] text-muted-foreground truncate mt-1 select-text"
                        title={p.posItemName}
                      >
                        {p.posItemName}
                      </div>
                    </div>

                    <ArrowLeftRight
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="size-3.5 text-muted-foreground shrink-0"
                    />

                    <div className="min-w-0 rounded-md border border-[var(--diff-surplus-border)] bg-[var(--diff-surplus-bg)]/60 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          translate="no"
                          className="font-mono font-semibold text-foreground select-text"
                        >
                          {p.negItemId}
                        </span>
                        <span className="px-1.5 py-0.5 rounded border border-[var(--diff-surplus-border)] bg-[var(--diff-surplus-bg)] text-[var(--diff-surplus-fg)] font-mono font-semibold tabular-nums text-[11px]">
                          {formatDiff(p.negDiff)}
                        </span>
                      </div>
                      <div
                        className="text-[11px] text-muted-foreground truncate mt-1 select-text"
                        title={p.negItemName}
                      >
                        {p.negItemName}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
                    <span className="text-[11px] text-muted-foreground">
                      {p.reasonHint}
                    </span>
                    <Button
                      size="sm"
                      variant={isPaired ? "outline" : "default"}
                      className={cn(
                        isPaired &&
                          "border-emerald-300 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
                      )}
                      onClick={() => {
                        const pairedNow = confirmMiskeyPair(
                          p.posItemId,
                          p.negItemId,
                          p.reasonHint,
                        );
                        if (pairedNow) {
                          toast.success(
                            `Đã ghép cặp ${p.posItemId} ↔ ${p.negItemId}`,
                          );
                        } else {
                          toast.info(
                            `Đã hủy ghép cặp ${p.posItemId} ↔ ${p.negItemId}`,
                          );
                        }
                      }}
                    >
                      {isPaired ? (
                        <>
                          <CheckCircle2
                            strokeWidth={1.75}
                            aria-hidden="true"
                            className="size-3.5 motion-icon-pop"
                          />
                          Đã ghép cặp
                        </>
                      ) : (
                        <>
                          <Link2 strokeWidth={1.75} aria-hidden="true" />
                          Xác nhận nhầm
                        </>
                      )}
                    </Button>
                  </div>
                  {isPaired ? (
                    <label className="flex items-center gap-2 pt-2 border-t border-border/60 text-[11px] text-muted-foreground cursor-pointer select-none">
                      <Checkbox
                        checked={
                          (discrepancyNotes[p.posItemId]?.pushToSystemTasks ??
                            true) &&
                          (discrepancyNotes[p.negItemId]?.pushToSystemTasks ??
                            true)
                        }
                        onCheckedChange={(v) =>
                          setMiskeyPairPushToSystemTasks(
                            p.posItemId,
                            p.negItemId,
                            Boolean(v),
                          )
                        }
                      />
                      <span>
                        Ghi vào{" "}
                        <strong className="text-foreground">
                          Nhiệm vụ hệ thống
                        </strong>{" "}
                        (bấm bù POS)
                      </span>
                    </label>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <section
        aria-label="Danh sách mã chênh lệch"
        className="rounded-lg border border-border bg-card overflow-hidden"
      >
        <div className="px-4 py-2.5 border-b border-border flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-xs font-semibold text-foreground">
            Danh sách {discrepancyRows.length} sản phẩm bị lệch
          </h2>
          <span className="text-[11px] text-muted-foreground">
            Tự ghi vào trang{" "}
            <code className="font-mono">NOTE LỆCH</code> khi xuất Excel.
          </span>
        </div>

        <Table ariaLabel="Danh sách mã chênh lệch">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-28">Mã hàng</TableHead>
              <TableHead className="min-w-44">Tên bánh</TableHead>
              <TableHead className="w-36 text-right">
                Chênh lệch (+ thiếu / − dư)
              </TableHead>
              <TableHead className="w-40">Lý do</TableHead>
              <TableHead className="w-28">Mã đi kèm</TableHead>
              <TableHead className="min-w-52">Ghi chú</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {discrepancyRows.map((row) => {
              const note = discrepancyNotes[row.itemId];
              const isPos = row.diff > 0;
              return (
                <TableRow key={row.itemId}>
                  <TableCell
                    translate="no"
                    className="font-mono text-xs font-medium select-text"
                  >
                    {row.itemId}
                  </TableCell>
                  <TableCell
                    className="text-xs max-w-56 truncate select-text"
                    title={row.itemName}
                  >
                    {row.itemName}
                  </TableCell>
                  <TableCell className="text-right">
                    <span
                      className={cn(
                        "inline-flex items-center justify-end min-w-12 px-1.5 py-0.5 rounded-md border font-mono font-semibold text-xs tabular-nums leading-tight",
                        isPos
                          ? "border-[var(--diff-missing-border)] bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)]"
                          : "border-[var(--diff-surplus-border)] bg-[var(--diff-surplus-bg)] text-[var(--diff-surplus-fg)]",
                      )}
                    >
                      {formatDiff(row.diff)}
                    </span>
                  </TableCell>
                  <TableCell>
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
                        aria-label={`Loại lý do cho ${row.itemId}`}
                        className="w-full bg-background"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {DISCREPANCY_REASON_OPTIONS.map((opt) => (
                          <SelectItem key={opt} value={opt} className="text-xs">
                            {opt}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {note?.pairedItemId ? (
                      <Badge variant="outline" className="font-mono text-[10px]">
                        ↔ {note.pairedItemId}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground/50">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Input
                      value={note?.note ?? ""}
                      onChange={(e) =>
                        upsertDiscrepancyNote(row.itemId, {
                          note: e.target.value,
                        })
                      }
                      placeholder="Nhập nguyên nhân kiểm tra được…"
                      aria-label={`Ghi chú chi tiết cho ${row.itemId}`}
                      autoComplete="off"
                      className="h-7 text-xs bg-background"
                    />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </section>
    </div>
  );
}
