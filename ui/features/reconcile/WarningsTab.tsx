import { useRef, useState } from "react";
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
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapse, PresenceList } from "@/components/ui/motion";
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
import {
  formatQty,
  humanizeWarningMessage,
  sourceShortLabel,
} from "@/lib/format";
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
  const lastWarningRef = useRef<ValidationWarning | null>(null);
  if (aliasModalWarning) {
    lastWarningRef.current = aliasModalWarning;
  }
  const displayWarning = aliasModalWarning ?? lastWarningRef.current;
  const [selectedTargetCode, setSelectedTargetCode] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  if (!result) return null;

  const v0Kitchen = result.warnings.filter(
    (w) =>
      w.kind === "MISSING_EXPORT_REPORT_FOR_KITCHEN_LOSS" ||
      w.kind === "KITCHEN_LOSS_EXCEEDS_EXPORT" ||
      w.kind === "NON_KITCHEN_WASTE_VOUCHER",
  );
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
      <div className="motion-view-enter rounded-lg border border-border bg-card py-14 text-center space-y-2">
        <CheckCircle2
          strokeWidth={1.75}
          aria-hidden="true"
          className="size-8 text-[var(--diff-ok-fg)] mx-auto motion-icon-pop"
        />
        <div className="text-sm font-semibold text-foreground">
          Không có mục nào cần kiểm tra thêm
        </div>
        <p className="text-xs text-muted-foreground">
          Đã tự bỏ qua{" "}
          <span className="font-mono tabular-nums">
            {result.summary.excludedCount}
          </span>{" "}
          mã nguyên liệu, đồ uống và hàng sỉ.
        </p>
      </div>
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
        note: "Gộp nhanh từ màn hình Cần kiểm tra",
      });
      const ok = await runReconciliation();
      if (ok) {
        toast.success(`Đã gộp mã ${sourceCode} → ${targetItemId} và tính lại`);
      } else {
        const msg =
          useReconcileStore.getState().error ??
          "Đã lưu cặp mã nhưng không thể tính lại.";
        setActionError(msg);
        toast.error(msg);
      }
    } catch (err) {
      const msg = String(err);
      setActionError(msg);
      toast.error(msg);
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
      const ok = await runReconciliation();
      if (ok) {
        toast.success(`Đã bỏ qua mã ${itemId} ở những lần sau`);
      } else {
        const msg =
          useReconcileStore.getState().error ??
          "Đã lưu nhưng không thể tính lại.";
        setActionError(msg);
        toast.error(msg);
      }
    } catch (err) {
      const msg = String(err);
      setActionError(msg);
      toast.error(msg);
    }
  };

  const handleAddToMaster = async (w: ValidationWarning) => {
    setActionError(null);
    try {
      const ok = await addMasterItemAndRerun({
        itemId: w.itemId,
        itemName: w.itemName,
        unitId: w.unitId ?? "CAI",
        productGroup: null,
      });
      if (ok) {
        toast.success(`Đã thêm ${w.itemId} vào danh mục và tính lại`);
      } else {
        const msg =
          useReconcileStore.getState().error ??
          "Không thể thêm vào danh mục và tính lại.";
        setActionError(msg);
        toast.error(msg);
      }
    } catch (err) {
      const msg = String(err);
      setActionError(msg);
      toast.error(msg);
    }
  };

  return (
    <div>
      <Collapse open={Boolean(actionError)}>
        <div className="pb-4">
          <Alert variant="destructive">
            <AlertDescription>{actionError}</AlertDescription>
          </Alert>
        </div>
      </Collapse>

      {/* V0: Kitchen Loss guardrails */}
      <Collapse open={v0Kitchen.length > 0}>
        <div className="pb-4">
          <section
            aria-label="Cảnh báo phiếu hủy bếp"
            className="rounded-lg border border-border bg-card overflow-hidden border-l-[3px] border-l-[var(--diff-surplus-fg)]"
          >
            <div className="px-4 py-2.5 border-b border-border flex items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <AlertTriangle
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="size-3.5 text-[var(--diff-surplus-fg)]"
                  />
                  Cảnh báo phiếu hủy bếp
                  <Badge variant="warning" className="font-mono tabular-nums">
                    {v0Kitchen.length}
                  </Badge>
                </h2>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Kiểm tra lại file xuất kho tổng hợp, số lượng hủy bếp và lý do trên từng phiếu.
                </p>
              </div>
            </div>
            <PresenceList
              items={v0Kitchen}
              getKey={(w) => w.id}
              itemClassName="[&:last-child_.warning-row]:border-b-0"
              renderItem={(w) => {
                const badgeLabel =
                  w.kind === "MISSING_EXPORT_REPORT_FOR_KITCHEN_LOSS"
                    ? "Thiếu file xuất kho"
                    : w.kind === "KITCHEN_LOSS_EXCEEDS_EXPORT"
                      ? "Hủy bếp vượt tổng xuất"
                      : "Không phải hủy bếp";
                const isError = w.severity === "ERROR";
                return (
                  <div className="warning-row px-4 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-2 hover:bg-muted/40">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge
                          variant={isError ? "destructive" : "warning"}
                          className="text-[10px]"
                        >
                          {badgeLabel}
                        </Badge>
                        <span
                          translate="no"
                          className="font-mono text-xs font-semibold select-text"
                        >
                          {w.itemId}
                        </span>
                        <span className="text-xs text-muted-foreground select-text">
                          {w.itemName}
                        </span>
                      </div>
                      <p
                        className={
                          isError
                            ? "text-xs text-[var(--diff-missing-fg)] select-text"
                            : "text-xs text-[var(--diff-surplus-fg)] select-text"
                        }
                      >
                        {humanizeWarningMessage(w.message)}
                      </p>
                    </div>
                    {w.kind === "KITCHEN_LOSS_EXCEEDS_EXPORT" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="shrink-0"
                        onClick={() => onJumpToRow(w.itemId)}
                      >
                        <Search strokeWidth={1.75} aria-hidden="true" />
                        Nhảy tới dòng
                      </Button>
                    ) : null}
                  </div>
                );
              }}
            />
          </section>
        </div>
      </Collapse>

      {/* V1 */}
      <Collapse open={v1.length > 0}>
        <div className="pb-4">
          <section
            aria-label="Cảnh báo V1"
            className="rounded-lg border border-border bg-card overflow-hidden border-l-[3px] border-l-[var(--diff-missing-fg)]"
          >
            <div className="px-4 py-2.5 border-b border-border flex items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <AlertTriangle
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="size-3.5 text-[var(--diff-missing-fg)]"
                  />
                  Số lượng bất thường &amp; Trùng kiểm kê
                  <Badge variant="destructive" className="font-mono tabular-nums">
                    {v1.length}
                  </Badge>
                </h2>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Kiểm tra số lẻ, lỗi nhập sai định lượng hoặc dòng bị lặp trong
                  file kiểm kê.
                </p>
              </div>
            </div>
            <PresenceList
              items={v1}
              getKey={(w) => w.id}
              itemClassName="[&:last-child_.warning-row]:border-b-0"
              renderItem={(w) => {
                const row = result.rows.find((r) => r.itemId === w.itemId);
                const isOverridden = Boolean(
                  row && row.overriddenFields.length > 0,
                );
                return (
                  <div className="warning-row px-4 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-2 hover:bg-muted/40">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant="destructive" className="text-[10px]">
                          {w.kind === "BOM_ANOMALY"
                            ? "Sai định lượng"
                            : w.kind === "DUPLICATE_INVENTORY_ROW"
                              ? "Trùng kiểm kê"
                              : "Số lẻ"}
                        </Badge>
                        <span
                          translate="no"
                          className="font-mono text-xs font-semibold select-text"
                        >
                          {w.itemId}
                        </span>
                        <span className="text-xs text-muted-foreground select-text">
                          {w.itemName}
                        </span>
                        <Badge variant="outline" className="text-[10px]">
                          {sourceShortLabel(w.source)}
                        </Badge>
                        {isOverridden ? (
                          <Badge variant="secondary" className="text-[10px]">
                            Đã sửa tay
                          </Badge>
                        ) : null}
                      </div>
                      <p className="text-xs text-[var(--diff-missing-fg)] select-text">
                        {humanizeWarningMessage(w.message)}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="shrink-0"
                      onClick={() => onJumpToRow(w.itemId)}
                    >
                      <Search strokeWidth={1.75} aria-hidden="true" />
                      Nhảy tới dòng
                    </Button>
                  </div>
                );
              }}
            />
          </section>
        </div>
      </Collapse>

      {/* V2 */}
      <Collapse open={v2.length > 0}>
        <div className="pb-4">
          <section
            aria-label="Cảnh báo V2"
            className="rounded-lg border border-border bg-card overflow-hidden border-l-[3px] border-l-[var(--diff-surplus-fg)]"
          >
            <div className="px-4 py-2.5 border-b border-border">
              <h2 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <AlertTriangle
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="size-3.5 text-[var(--diff-surplus-fg)]"
                />
                Tên không khớp mã sản phẩm
                <Badge variant="warning" className="font-mono tabular-nums">
                  {v2.length}
                </Badge>
              </h2>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Cùng mã hàng nhưng tên trong báo cáo khác với danh mục (có thể do
                chọn nhầm mã).
              </p>
            </div>
            <PresenceList
              items={v2}
              getKey={(w) => w.id}
              itemClassName="[&:last-child_.warning-row]:border-b-0"
              renderItem={(w) => (
                <div className="warning-row px-4 py-3 border-b border-border space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span
                        translate="no"
                        className="font-mono text-xs font-semibold select-text"
                      >
                        {w.itemId}
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        {sourceShortLabel(w.source)}
                      </Badge>
                      {w.similarity != null ? (
                        <Badge
                          variant="secondary"
                          className="text-[10px] font-mono tabular-nums"
                        >
                          Giống {Math.round(w.similarity * 100)}%
                        </Badge>
                      ) : null}
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onJumpToRow(w.itemId)}
                    >
                      <Search strokeWidth={1.75} aria-hidden="true" />
                      Xem dòng
                    </Button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                    <div className="rounded-md bg-background border border-border px-3 py-2">
                      <div className="text-[10px] text-muted-foreground font-medium">
                        Tên trong danh mục
                      </div>
                      <div className="font-medium mt-0.5 select-text">
                        {w.masterName ?? "—"}
                      </div>
                    </div>
                    <div className="rounded-md bg-[var(--diff-surplus-bg)]/50 border border-[var(--diff-surplus-border)] px-3 py-2">
                      <div className="text-[10px] text-[var(--diff-surplus-fg)] font-medium">
                        Tên trong file {sourceShortLabel(w.source)}
                      </div>
                      <div className="font-medium text-foreground mt-0.5 select-text">
                        {w.fileNameValue ?? w.itemName}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            />
          </section>
        </div>
      </Collapse>

      {/* V3 Branch A */}
      <Collapse open={v3Alias.length > 0}>
        <div className="pb-4">
          <section
            aria-label="Cảnh báo V3 Nhánh A"
            className="rounded-lg border border-border bg-card overflow-hidden border-l-[3px] border-l-foreground"
          >
            <div className="px-4 py-2.5 border-b border-border">
              <h2 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <Sparkles
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="size-3.5"
                />
                Gợi ý gộp mã trùng
                <Badge variant="outline" className="font-mono tabular-nums">
                  {v3Alias.length}
                </Badge>
              </h2>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Tên gần giống một sản phẩm đang có trong danh mục. Gộp lại để tự
                cộng chung số lượng.
              </p>
            </div>
            <PresenceList
              items={v3Alias}
              getKey={(w) => w.id}
              itemClassName="[&:last-child_.warning-row]:border-b-0"
              renderItem={(w) => (
                <div className="warning-row px-4 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-3 hover:bg-muted/40">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap text-xs">
                      <span
                        translate="no"
                        className="font-mono font-semibold select-text"
                      >
                        {w.itemId}
                      </span>
                      <span className="text-muted-foreground select-text">
                        {w.itemName}
                      </span>
                      <ArrowRight
                        strokeWidth={1.75}
                        aria-hidden="true"
                        className="size-3.5 text-muted-foreground"
                      />
                      <span
                        translate="no"
                        className="font-mono font-semibold select-text"
                      >
                        {w.suggestedMasterCode}
                      </span>
                      <span className="font-medium text-foreground select-text">
                        {w.suggestedMasterName}
                      </span>
                    </div>
                    <div className="text-[11px] text-muted-foreground font-mono tabular-nums">
                      {sourceShortLabel(w.source)}
                      {w.quantity != null ? ` · SL ${formatQty(w.quantity)}` : ""}
                      {w.similarity != null
                        ? ` · Giống ${Math.round(w.similarity * 100)}%`
                        : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      size="sm"
                      disabled={isLoading || !w.suggestedMasterCode}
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
                      <GitMerge strokeWidth={1.75} aria-hidden="true" />
                      Gộp mã &amp; Tính lại
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isLoading}
                      onClick={() => void handleExcludeSku(w.itemId)}
                    >
                      <Ban strokeWidth={1.75} aria-hidden="true" />
                      Bỏ qua mã này
                    </Button>
                  </div>
                </div>
              )}
            />
          </section>
        </div>
      </Collapse>

      {/* V3 Branch B */}
      <Collapse open={v3New.length > 0}>
        <div className="pb-4">
          <section
            aria-label="Cảnh báo V3 Nhánh B"
            className="rounded-lg border border-border bg-card overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-border">
              <h2 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <PlusCircle
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="size-3.5"
                />
                Sản phẩm mới chưa có trong danh mục
                <Badge variant="outline" className="font-mono tabular-nums">
                  {v3New.length}
                </Badge>
              </h2>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Bao gồm cả bánh chỉ xuất hiện lúc kiểm kê. Chọn thêm vào danh mục,
                gộp vào mã khác hoặc bỏ qua.
              </p>
            </div>
            <PresenceList
              items={v3New}
              getKey={(w) => w.id}
              itemClassName="[&:last-child_.warning-row]:border-b-0"
              renderItem={(w) => (
                <div className="warning-row px-4 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-3 hover:bg-muted/40">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        translate="no"
                        className="font-mono text-xs font-semibold select-text"
                      >
                        {w.itemId}
                      </span>
                      <span className="text-xs font-medium select-text">
                        {w.itemName}
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        {sourceShortLabel(w.source)}
                      </Badge>
                    </div>
                    <div className="text-[11px] text-muted-foreground font-mono tabular-nums">
                      SL: {w.quantity != null ? formatQty(w.quantity) : "—"} ·
                      ĐVT: {w.unitId ?? "CAI"}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                    <Button
                      size="sm"
                      disabled={isLoading}
                      onClick={() => void handleAddToMaster(w)}
                    >
                      <PlusCircle strokeWidth={1.75} aria-hidden="true" />
                      Thêm vào danh mục
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setAliasModalWarning(w);
                        setSelectedTargetCode("");
                      }}
                    >
                      <GitMerge strokeWidth={1.75} aria-hidden="true" />
                      Gộp vào mã khác
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="hover:text-destructive"
                      disabled={isLoading}
                      onClick={() => void handleExcludeSku(w.itemId)}
                    >
                      <Ban strokeWidth={1.75} aria-hidden="true" />
                      Bỏ qua mã này
                    </Button>
                  </div>
                </div>
              )}
            />
          </section>
        </div>
      </Collapse>

      {/* Manual Alias Dialog */}
      <Dialog
        open={Boolean(aliasModalWarning)}
        onOpenChange={(open) => !open && setAliasModalWarning(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Gộp vào sản phẩm đang có</DialogTitle>
            <DialogDescription>
              Cộng dồn số lượng của{" "}
              <strong translate="no" className="font-mono text-foreground">
                {displayWarning?.itemId}
              </strong>{" "}
              ({displayWarning?.itemName}) vào một sản phẩm trong danh mục.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5 py-1">
            <label
              htmlFor="manual-alias-target"
              className="text-xs font-medium text-muted-foreground"
            >
              Sản phẩm chính
            </label>
            <Select
              value={selectedTargetCode}
              onValueChange={setSelectedTargetCode}
            >
              <SelectTrigger
                id="manual-alias-target"
                className="w-full bg-background"
              >
                <SelectValue placeholder="Chọn sản phẩm đích…" />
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
              Gộp mã &amp; Tính lại
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
