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
      <Card className="border-emerald-200 bg-emerald-50/50">
        <CardContent className="py-10 text-center space-y-2">
          <CheckCircle2 className="size-10 text-emerald-600 mx-auto" />
          <div className="font-semibold text-emerald-900">
            Không có cảnh báo dữ liệu V1–V3 nào!
          </div>
          <p className="text-xs text-emerald-800/80">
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
        <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800">
          {actionError}
        </div>
      ) : null}

      {/* V1: Decimal / BOM / Duplicate Kiểm kê */}
      {v1.length > 0 ? (
        <Card className="py-4 gap-3 border-red-200">
          <CardHeader className="px-4 pb-0">
            <CardTitle className="text-sm flex items-center gap-2 text-red-900">
              <AlertTriangle className="size-4 text-red-600" />
              V1 · Bất thường số lượng / BOM / Trùng kiểm kê ({v1.length})
            </CardTitle>
            <CardDescription className="text-xs">
              Kiểm tra số thập phân, định lượng BOM nhân sai (ví dụ 48.000) hoặc
              dòng trùng trong file kiểm kê.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 space-y-2">
            {v1.map((w) => (
              <div
                key={w.id}
                className="rounded-lg border border-red-200 bg-red-50/40 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0 space-y-0.5">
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
                  <p className="text-xs text-red-900">{w.message}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs shrink-0"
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

      {/* V2: Name - Code Mismatch */}
      {v2.length > 0 ? (
        <Card className="py-4 gap-3 border-amber-300">
          <CardHeader className="px-4 pb-0">
            <CardTitle className="text-sm flex items-center gap-2 text-amber-950">
              <AlertTriangle className="size-4 text-amber-600" />
              V2 · Lệch tên so với mã hàng Master ({v2.length})
            </CardTitle>
            <CardDescription className="text-xs">
              Cảnh báo khi cùng một mã hàng nhưng tên trong file báo cáo khác
              xa tên chuẩn trên Master (ví dụ bị tráo mã giữa VN102416 và
              VN102417).
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 space-y-2">
            {v2.map((w) => (
              <div
                key={w.id}
                className="rounded-lg border border-amber-200 bg-amber-50/40 px-3 py-2.5 space-y-1.5"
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
                    className="h-7 text-xs"
                    onClick={() => onJumpToRow(w.itemId)}
                  >
                    <Search className="size-3.5" />
                    Xem dòng
                  </Button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                  <div className="rounded bg-white border px-2.5 py-1.5">
                    <div className="text-[10px] text-muted-foreground">
                      Tên trong Master
                    </div>
                    <div className="font-medium">{w.masterName ?? "—"}</div>
                  </div>
                  <div className="rounded bg-white border border-amber-300 px-2.5 py-1.5">
                    <div className="text-[10px] text-amber-700">
                      Tên trong file {sourceShortLabel(w.source)}
                    </div>
                    <div className="font-medium text-amber-950">
                      {w.fileNameValue ?? w.itemName}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {/* V3 Branch A: Alias Suggestions */}
      {v3Alias.length > 0 ? (
        <Card className="py-4 gap-3 border-sky-300">
          <CardHeader className="px-4 pb-0">
            <CardTitle className="text-sm flex items-center gap-2 text-sky-950">
              <Sparkles className="size-4 text-sky-600" />
              V3 (Nhánh A) · Gợi ý mã POS khác mã kho / CK ({v3Alias.length})
            </CardTitle>
            <CardDescription className="text-xs">
              Tên sản phẩm tương đồng rất cao với một mã đang có trong Master.
              Gắn Alias để tự động cộng dồn sản lượng.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 space-y-2">
            {v3Alias.map((w) => (
              <div
                key={w.id}
                className="rounded-lg border border-sky-200 bg-sky-50/40 px-3 py-2.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap text-xs">
                    <span className="font-mono font-bold">{w.itemId}</span>
                    <span className="text-muted-foreground">{w.itemName}</span>
                    <ArrowRight className="size-3.5 text-sky-600" />
                    <span className="font-mono font-bold text-sky-800">
                      {w.suggestedMasterCode}
                    </span>
                    <span className="text-sky-900">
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
                    className="h-7 text-xs bg-sky-700 hover:bg-sky-800"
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
                    className="h-7 text-xs"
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

      {/* V3 Branch B: New Product SKU */}
      {v3New.length > 0 ? (
        <Card className="py-4 gap-3 border-slate-300">
          <CardHeader className="px-4 pb-0">
            <CardTitle className="text-sm flex items-center gap-2">
              <PlusCircle className="size-4 text-slate-700" />
              V3 (Nhánh B) · Mã bánh mới chưa có trong Master ({v3New.length})
            </CardTitle>
            <CardDescription className="text-xs">
              Bao gồm cả mã chỉ xuất hiện trong file Kiểm kê (ví dụ dòng Mini
              Roll mới). Chọn thêm vào Master, gắn Alias thủ công hoặc loại trừ
              lâu dài.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 space-y-2">
            {v3New.map((w) => (
              <div
                key={w.id}
                className="rounded-lg border bg-white px-3 py-2.5 flex flex-wrap items-center justify-between gap-3"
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
                  <div className="text-[11px] text-muted-foreground">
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
                    className="h-7 text-xs"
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
                    className="h-7 text-xs text-muted-foreground hover:text-red-700"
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
              Ánh xạ mã <strong>{aliasModalWarning?.itemId}</strong> (
              {aliasModalWarning?.itemName}) cộng dồn vào một mã Master hiện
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
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Chọn sản phẩm đích..." />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                {result.rows.map((r) => (
                  <SelectItem key={r.itemId} value={r.itemId}>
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
