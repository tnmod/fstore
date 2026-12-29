import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCircle2,
  GitMerge,
  PlusCircle,
  Search,
  Sparkles,
} from "lucide-react";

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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatQty, sourceShortLabel } from "@/lib/format";
import { useConfigStore } from "@/store/useConfigStore";
import { useReconcileStore } from "@/store/useReconcileStore";
import type { ValidationWarning } from "@/types/fstore";

interface WarningsTabProps {
  onJumpToRow: (itemId: string) => void;
}

export function WarningsTab({ onJumpToRow }: WarningsTabProps) {
  const result = useReconcileStore((s) => s.result);
  const runReconciliation = useReconcileStore((s) => s.runReconciliation);
  const addMasterItemAndRerun = useReconcileStore(
    (s) => s.addMasterItemAndRerun,
  );
  const isLoading = useReconcileStore((s) => s.isLoading);

  const upsertAlias = useConfigStore((s) => s.upsertAlias);
  const upsertRule = useConfigStore((s) => s.upsertRule);

  const [aliasModalWarning, setAliasModalWarning] =
    useState<ValidationWarning | null>(null);
  const [selectedTargetCode, setSelectedTargetCode] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  if (!result) return null;

  const v1 = result.warnings.filter(
    (w) =>
      w.kind === "DECIMAL_QUANTITY" ||
      w.kind === "BOM_ANOMALY" ||
      w.kind === "DUPLICATE_INVENTORY_ROW",
  );
  const v2 = result.warnings.filter((w) => w.kind === "NAME_CODE_MISMATCH");
  const v3Alias = result.warnings.filter((w) => w.kind === "ALIAS_SUGGESTION");
  const v3New = result.warnings.filter((w) => w.kind === "NEW_PRODUCT_SKU");

  if (result.warnings.length === 0) {
    return (
      <Card className="border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-950/25">
        <CardContent className="py-12 text-center space-y-2">
          <CheckCircle2 className="size-10 text-emerald-600 dark:text-emerald-400 mx-auto" />
          <div className="font-semibold text-emerald-900 dark:text-emerald-200">
            Không có cảnh báo dữ liệu V1–V3 nào!
          </div>
          <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80">
            Đã tự động lọc {result.summary.excludedCount} mã NVL / đồ uống / B2B
            / (CK).
          </p>
        </CardContent>
      </Card>
    );
  }

  const handleLinkAlias = async (
    sourceCode: string,
    targetItemId: string,
    sourceNameHint: string,
  ) => {
    setActionError(null);
    try {
      await upsertAlias({
        sourceCode,
        targetItemId,
        sourceNameHint,
        appliesTo: "ALL",
        note: "Gắn nhanh từ cảnh báo V3",
      });
      await runReconciliation();
    } catch (err) {
      setActionError(String(err));
    }
  };

  const handleExcludeSku = async (itemId: string) => {
    setActionError(null);
    try {
      await upsertRule({
        ruleType: "CODE_EXACT",
        pattern: itemId,
        isActive: true,
      });
      await runReconciliation();
    } catch (err) {
      setActionError(String(err));
    }
  };

  const handleAddToMaster = async (w: ValidationWarning) => {
    setActionError(null);
    await addMasterItemAndRerun({
      itemId: w.itemId,
      itemName: w.itemName,
      unitId: w.unitId ?? "CAI",
      productGroup: null,
    });
  };

  return (
    <div className="space-y-4">
      {actionError ? (
        <Alert variant="destructive">
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      ) : null}

      {/* V1 */}
      {v1.length > 0 ? (
        <Card className="py-4 gap-3 border-red-200 dark:border-red-900/60">
          <CardHeader className="px-4 pb-0">
            <CardTitle className="text-sm flex items-center gap-2 text-red-700 dark:text-red-300">
              <AlertTriangle className="size-4 shrink-0" />
              V1 · Bất thường số lượng / BOM / Trùng kiểm kê ({v1.length})
            </CardTitle>
            <CardDescription>
              Kiểm tra số thập phân, định lượng BOM nhân sai hoặc dòng trùng
              trong file kiểm kê.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 space-y-2">
            {v1.map((w) => (
              <div
                key={w.id}
                className="rounded-xl border border-red-200/80 dark:border-red-900/50 bg-red-50/55 dark:bg-red-950/25 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="destructive" className="text-[10px] h-5">
                      {w.kind === "BOM_ANOMALY"
                        ? "BOM bất thường"
                        : w.kind === "DUPLICATE_INVENTORY_ROW"
                          ? "Trùng kiểm kê"
                          : "Số thập phân"}
                    </Badge>
                    <span className="font-mono text-xs font-semibold">
                      {w.itemId}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {w.itemName}
                    </span>
                    <Badge variant="outline" className="text-[10px] h-5">
                      {sourceShortLabel(w.source)}
                    </Badge>
                  </div>
                  <p className="text-xs text-red-900 dark:text-red-200">
                    {w.message}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs shrink-0 bg-card"
                  onClick={() => onJumpToRow(w.itemId)}
                >
                  <Search className="size-3.5" />
                  Nhảy tới dòng
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {/* V2 */}
      {v2.length > 0 ? (
        <Card className="py-4 gap-3 border-amber-300/80 dark:border-amber-800/60">
          <CardHeader className="px-4 pb-0">
            <CardTitle className="text-sm flex items-center gap-2 text-amber-800 dark:text-amber-300">
              <AlertTriangle className="size-4 shrink-0" />
              V2 · Lệch tên so với mã hàng Master ({v2.length})
            </CardTitle>
            <CardDescription>
              Cảnh báo khi cùng mã hàng nhưng tên trong file báo cáo khác xa tên
              chuẩn trên Master (ví dụ tráo mã VN102416 ↔ VN102417).
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 space-y-2">
            {v2.map((w) => (
              <div
                key={w.id}
                className="rounded-xl border border-amber-200/80 dark:border-amber-800/50 bg-amber-50/45 dark:bg-amber-950/20 px-3.5 py-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold">
                      {w.itemId}
                    </span>
                    <Badge variant="outline" className="text-[10px] h-5">
                      {sourceShortLabel(w.source)}
                    </Badge>
                    {w.similarity != null ? (
                      <Badge variant="secondary" className="text-[10px] h-5">
                        Độ giống: {Math.round(w.similarity * 100)}%
                      </Badge>
                    ) : null}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs bg-card"
                    onClick={() => onJumpToRow(w.itemId)}
                  >
                    <Search className="size-3.5" />
                    Xem dòng
                  </Button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-card border border-border px-3 py-2">
                    <div className="text-[10px] text-muted-foreground font-medium">
                      Tên chuẩn trong Master
                    </div>
                    <div className="font-medium mt-0.5">
                      {w.masterName ?? "—"}
                    </div>
                  </div>
                  <div className="rounded-lg bg-card border border-amber-300 dark:border-amber-700/70 px-3 py-2">
                    <div className="text-[10px] text-amber-700 dark:text-amber-300 font-medium">
                      Tên trong file {sourceShortLabel(w.source)}
                    </div>
                    <div className="font-medium text-amber-950 dark:text-amber-100 mt-0.5">
                      {w.fileNameValue ?? w.itemName}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {/* V3 Branch A */}
      {v3Alias.length > 0 ? (
        <Card className="py-4 gap-3 border-sky-200 dark:border-sky-800/60">
          <CardHeader className="px-4 pb-0">
            <CardTitle className="text-sm flex items-center gap-2 text-sky-800 dark:text-sky-300">
              <Sparkles className="size-4 shrink-0" />
              V3 (Nhánh A) · Gợi ý mã POS khác mã kho / CK ({v3Alias.length})
            </CardTitle>
            <CardDescription>
              Tên tương đồng cao với một mã đang có trong Master. Gắn Alias để
              tự động cộng dồn sản lượng.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 space-y-2">
            {v3Alias.map((w) => (
              <div
                key={w.id}
                className="rounded-xl border border-sky-200/80 dark:border-sky-800/50 bg-sky-50/45 dark:bg-sky-950/20 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap text-xs">
                    <span className="font-mono font-bold">{w.itemId}</span>
                    <span className="text-muted-foreground">{w.itemName}</span>
                    <ArrowRight className="size-3.5 text-sky-600 dark:text-sky-400" />
                    <span className="font-mono font-bold text-sky-700 dark:text-sky-300">
                      {w.suggestedMasterCode}
                    </span>
                    <span className="font-medium text-sky-900 dark:text-sky-100">
                      {w.suggestedMasterName}
                    </span>
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Nguồn: {sourceShortLabel(w.source)}
                    {w.quantity != null ? ` · SL: ${formatQty(w.quantity)}` : ""}
                    {w.similarity != null
                      ? ` · Độ giống: ${Math.round(w.similarity * 100)}%`
                      : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    disabled={isLoading || !w.suggestedMasterCode}
                    className="h-7 text-xs bg-sky-700 hover:bg-sky-800 text-white"
                    onClick={() => {
                      if (w.suggestedMasterCode) {
                        void handleLinkAlias(
                          w.itemId,
                          w.suggestedMasterCode,
                          w.itemName,
                        );
                      }
                    }}
                  >
                    <GitMerge className="size-3.5" />
                    Gắn Alias &amp; Tính lại
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs bg-card"
                    disabled={isLoading}
                    onClick={() => void handleExcludeSku(w.itemId)}
                  >
                    <Ban className="size-3.5" />
                    Loại trừ
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {/* V3 Branch B */}
      {v3New.length > 0 ? (
        <Card className="py-4 gap-3">
          <CardHeader className="px-4 pb-0">
            <CardTitle className="text-sm flex items-center gap-2">
              <PlusCircle className="size-4 text-primary" />
              V3 (Nhánh B) · Mã bánh mới chưa có trong Master ({v3New.length})
            </CardTitle>
            <CardDescription>
              Bao gồm cả mã chỉ xuất hiện trong file Kiểm kê (như Mini Roll).
              Thêm vào Master, gắn Alias thủ công hoặc loại trừ lâu dài.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 space-y-2">
            {v3New.map((w) => (
              <div
                key={w.id}
                className="rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-bold">
                      {w.itemId}
                    </span>
                    <span className="text-xs font-medium">{w.itemName}</span>
                    <Badge variant="outline" className="text-[10px] h-5">
                      {sourceShortLabel(w.source)}
                    </Badge>
                  </div>
                  <div className="text-[11px] text-muted-foreground tabular-nums">
                    SL: {w.quantity != null ? formatQty(w.quantity) : "—"} · ĐVT:{" "}
                    {w.unitId ?? "CAI"}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <Button
                    size="sm"
                    disabled={isLoading}
                    className="h-7 text-xs"
                    onClick={() => void handleAddToMaster(w)}
                  >
                    <PlusCircle className="size-3.5" />
                    Thêm vào Master
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs bg-card"
                    onClick={() => {
                      setAliasModalWarning(w);
                      setSelectedTargetCode("");
                    }}
                  >
                    <GitMerge className="size-3.5" />
                    Gắn Alias thủ công
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs text-muted-foreground hover:text-destructive"
                    disabled={isLoading}
                    onClick={() => void handleExcludeSku(w.itemId)}
                  >
                    <Ban className="size-3.5" />
                    Loại trừ
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {/* Manual Alias Dialog */}
      <Dialog
        open={Boolean(aliasModalWarning)}
        onOpenChange={(open) => !open && setAliasModalWarning(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Gắn mã Alias thủ công</DialogTitle>
            <DialogDescription>
              Ánh xạ mã{" "}
              <strong className="font-mono">{aliasModalWarning?.itemId}</strong>{" "}
              ({aliasModalWarning?.itemName}) cộng dồn vào một mã Master hiện
              có.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <label className="text-xs font-medium text-muted-foreground">
              Chọn mã đích trong Master List
            </label>
            <Select
              value={selectedTargetCode}
              onValueChange={setSelectedTargetCode}
            >
              <SelectTrigger className="w-full bg-background">
                <SelectValue placeholder="Chọn sản phẩm đích..." />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                {result.rows.map((r) => (
                  <SelectItem key={r.itemId} value={r.itemId} className="text-xs">
                    {r.itemId} — {r.itemName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setAliasModalWarning(null)}
            >
              Hủy
            </Button>
            <Button
              disabled={!selectedTargetCode || !aliasModalWarning}
              onClick={() => {
                if (aliasModalWarning && selectedTargetCode) {
                  const w = aliasModalWarning;
                  setAliasModalWarning(null);
                  void handleLinkAlias(w.itemId, selectedTargetCode, w.itemName);
                }
              }}
            >
              Lưu Alias &amp; Tính lại
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
