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
      <Card className="border-emerald-200 bg-emerald-50/50">
        <CardContent className="py-10 text-center space-y-2">
          <CheckCircle2 className="size-10 text-emerald-600 mx-auto" />
          <div className="font-semibold text-emerald-900">
            Tuyệt vời! Toàn bộ {result.rows.length} sản phẩm đã khớp 100% (Chênh
            lệch = 0).
          </div>
          <p className="text-xs text-emerald-800/80">
            Bạn có thể chuyển sang Bước 3 để chốt phiên và xuất Excel.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* V4 Symmetric Pair Suggestions */}
      {pairs.length > 0 ? (
        <Card className="py-4 gap-3 border-amber-300 bg-amber-50/40">
          <CardHeader className="px-4 pb-0">
            <CardTitle className="text-sm flex items-center gap-2 text-amber-950">
              <ArrowLeftRight className="size-4 text-amber-700" />
              Gợi ý ghép cặp nghi ngờ bấm nhầm (+k / −k)
            </CardTitle>
            <CardDescription className="text-xs text-amber-900/80">
              Các cặp cùng nhóm hàng có chênh lệch đối xứng. Bấm xác nhận 1 lần
              để tự ghi chú liên kết cho cả 2 mã khi xuất sheet NOTE LỆCH.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 grid grid-cols-1 lg:grid-cols-2 gap-3">
            {pairs.map((p) => {
              const isPaired =
                discrepancyNotes[p.posItemId]?.pairedItemId === p.negItemId &&
                discrepancyNotes[p.negItemId]?.pairedItemId === p.posItemId;
              return (
                <div
                  key={`${p.posItemId}-${p.negItemId}`}
                  className={cn(
                    "rounded-lg border bg-white p-3 space-y-2.5",
                    isPaired
                      ? "border-emerald-400 bg-emerald-50/40"
                      : "border-amber-200",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Badge
                        variant="outline"
                        className="text-[10px] h-5 px-1.5"
                      >
                        {p.productGroup}
                      </Badge>
                      {p.isExactOffset ? (
                        <Badge className="bg-amber-600 text-white text-[10px] h-5 px-1.5">
                          Đối xứng chuẩn
                        </Badge>
                      ) : null}
                    </div>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      Độ khớp: {p.score}đ
                    </span>
                  </div>

                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-slate-900">
                        {p.posItemId}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {p.posItemName}
                      </div>
                      <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-[#FF0000] text-white font-bold tabular-nums text-[11px]">
                        {formatDiff(p.posDiff)}
                      </span>
                    </div>

                    <ArrowLeftRight className="size-4 text-slate-400 shrink-0" />

                    <div className="min-w-0 text-right">
                      <div className="font-mono font-semibold text-slate-900">
                        {p.negItemId}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {p.negItemName}
                      </div>
                      <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-[#FFFF00] text-slate-950 border border-amber-400 font-bold tabular-nums text-[11px]">
                        {formatDiff(p.negDiff)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t">
                    <span className="text-[11px] text-muted-foreground truncate">
                      {p.reasonHint}
                    </span>
                    <Button
                      size="sm"
                      variant={isPaired ? "outline" : "default"}
                      className={cn(
                        "h-7 text-xs shrink-0",
                        isPaired &&
                          "border-emerald-500 text-emerald-700 bg-emerald-50",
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

      {/* Editable Discrepancy Log Table */}
      <Card className="py-4 gap-3">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="text-sm">
            Danh sách {discrepancyRows.length} mã có chênh lệch ≠ 0
          </CardTitle>
          <CardDescription className="text-xs">
            Ghi chú tại đây sẽ được lưu vào SQLite và xuất sang sheet{" "}
            <code>NOTE LỆCH</code> (dạng phẳng A:E) ở Bước 3.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4">
          <div className="rounded-lg border overflow-hidden">
            <Table>
              <TableHeader className="bg-slate-100">
                <TableRow>
                  <TableHead className="w-28 text-xs">Mã hàng</TableHead>
                  <TableHead className="min-w-44 text-xs">Tên bánh</TableHead>
                  <TableHead className="w-20 text-center text-xs">Lệch</TableHead>
                  <TableHead className="w-40 text-xs">Loại lý do</TableHead>
                  <TableHead className="w-28 text-xs">Ghép cặp</TableHead>
                  <TableHead className="min-w-52 text-xs">Ghi chú chi tiết</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {discrepancyRows.map((row) => {
                  const note = discrepancyNotes[row.itemId];
                  const isPos = row.diff > 0;
                  return (
                    <TableRow key={row.itemId}>
                      <TableCell className="font-mono text-xs font-semibold">
                        {row.itemId}
                      </TableCell>
                      <TableCell className="text-xs max-w-56 truncate">
                        {row.itemName}
                      </TableCell>
                      <TableCell className="text-center">
                        <span
                          className={cn(
                            "inline-flex items-center justify-center min-w-12 px-2 py-0.5 rounded font-bold text-xs tabular-nums",
                            isPos
                              ? "bg-[#FF0000] text-white"
                              : "bg-[#FFFF00] text-slate-950 border border-amber-400",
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
                          <SelectTrigger size="sm" className="h-8 text-xs w-full bg-white">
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
                          <Badge variant="secondary" className="font-mono text-[11px]">
                            ↔ {note.pairedItemId}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">—</span>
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
                          placeholder="Nhập nguyên nhân kiểm tra được..."
                          className="h-8 text-xs bg-white"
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
