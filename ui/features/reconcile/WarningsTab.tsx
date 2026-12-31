import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCircle2,
  GitMerge,
  Info,
  PlusCircle,
  Search,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  looksLikeNonFoodOrSupply,
  sourceShortLabel,
  splitWarningsByTier,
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
  const bulkUpsertRules = useConfigStore((s) => s.bulkUpsertRules);

  const [aliasModalWarning, setAliasModalWarning] =
    useState<ValidationWarning | null>(null);
  const lastWarningRef = useRef<ValidationWarning | null>(null);
  if (aliasModalWarning) {
    lastWarningRef.current = aliasModalWarning;
  }
  const displayWarning = aliasModalWarning ?? lastWarningRef.current;
  const [selectedTargetCode, setSelectedTargetCode] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  const [selectedNewIds, setSelectedNewIds] = useState<string[]>([]);
  const [bulkIgnoreOpen, setBulkIgnoreOpen] = useState(false);
  const [bulkIgnoreTargets, setBulkIgnoreTargets] = useState<ValidationWarning[]>([]);
  const [bulkIgnoreBusy, setBulkIgnoreBusy] = useState(false);

  const v3NewItems = useMemo(
    () => (result?.warnings ?? []).filter((w) => w.kind === "NEW_PRODUCT_SKU"),
    [result?.warnings],
  );

  useEffect(() => {
    const valid = new Set(v3NewItems.map((w) => w.itemId));
    setSelectedNewIds((prev) => {
      const next = prev.filter((id) => valid.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [v3NewItems]);

  if (!result) return null;

  const { dataAlerts, unmappedInfo } = splitWarningsByTier(result.warnings);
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
  const v1MissingInv = result.warnings.filter(
    (w) => w.kind === "MISSING_FROM_INVENTORY",
  );
  const v2 = result.warnings.filter((w) => w.kind === "NAME_CODE_MISMATCH");
  const v3Alias = result.warnings.filter((w) => w.kind === "ALIAS_SUGGESTION");
  const v3New = v3NewItems;

  const allNewSelected =
    v3New.length > 0 && selectedNewIds.length === v3New.length;
  const toggleNewSelection = (itemId: string, checked: boolean) => {
    setSelectedNewIds((prev) =>
      checked
        ? prev.includes(itemId)
          ? prev
          : [...prev, itemId]
        : prev.filter((id) => id !== itemId),
    );
  };
  const toggleSelectAllNew = () => {
    if (allNewSelected) setSelectedNewIds([]);
    else setSelectedNewIds(v3New.map((w) => w.itemId));
  };
  const openBulkIgnoreDialog = () => {
    const targets =
      selectedNewIds.length > 0
        ? v3New.filter((w) => selectedNewIds.includes(w.itemId))
        : v3New;
    if (targets.length === 0) return;
    setBulkIgnoreTargets(targets);
    setBulkIgnoreOpen(true);
  };
  const handleConfirmBulkIgnore = async () => {
    if (bulkIgnoreTargets.length === 0) return;
    setBulkIgnoreBusy(true);
    setActionError(null);
    try {
      const rules = bulkIgnoreTargets.map((w) => ({
        ruleType: "CODE_EXACT" as const,
        pattern: w.itemId,
        isActive: true,
      }));
      const saved = await bulkUpsertRules(rules);
      setBulkIgnoreOpen(false);
      setSelectedNewIds([]);
      const ok = await runReconciliation();
      if (ok) {
        toast.success(`Đã bỏ qua ${saved} mã khỏi các lần đối chiếu sau`);
      } else {
        const msg =
          useReconcileStore.getState().error ??
          "Đã lưu quy tắc bỏ qua nhưng không thể tính lại.";
        setActionError(msg);
        toast.error(msg);
      }
    } catch (err) {
      const msg = String(err);
      setActionError(msg);
      toast.error(msg);
    } finally {
      setBulkIgnoreBusy(false);
    }
  };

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

      {/* Tier Summary Banner */}
      <div className="pb-4">
        <Alert
          variant={dataAlerts.length > 0 ? "warning" : "default"}
          className="bg-card"
        >
          {dataAlerts.length > 0 ? (
            <AlertTriangle strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Info strokeWidth={1.75} aria-hidden="true" />
          )}
          <AlertTitle>Tóm tắt mục cần xem</AlertTitle>
          <AlertDescription>
            <ul className="space-y-0.5 text-xs mt-0.5 list-disc pl-4">
              {dataAlerts.length > 0 ? (
                <li>
                  <strong className="font-mono tabular-nums">
                    {dataAlerts.length}
                  </strong>{" "}
                  cảnh báo dữ liệu nên kiểm tra trước khi xuất file (số lẻ, sai
                  định lượng, hủy bếp, tên lệch mã hoặc bỏ sót kiểm kê).
                </li>
              ) : (
                <li>
                  Không có cảnh báo lỗi dữ liệu nào trong phiên đối chiếu này.
                </li>
              )}
              {unmappedInfo.length > 0 ? (
                <li>
                  <strong className="font-mono tabular-nums">
                    {unmappedInfo.length}
                  </strong>{" "}
                  mã ngoài danh mục — có trong file bạn nạp nhưng chưa có trong
                  bảng tổng tháng và chưa khớp bộ lọc{" "}
                  <strong>Hàng bỏ qua</strong>. Nếu là nguyên liệu, bao bì hoặc
                  nến, bạn có thể bấm <strong>Bỏ qua</strong> mà không ảnh hưởng
                  số liệu xuất Excel.
                </li>
              ) : null}
            </ul>
          </AlertDescription>
        </Alert>
      </div>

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

      {/* V1-INV: Missing from stocktake */}
      <Collapse open={v1MissingInv.length > 0}>
        <div className="pb-4">
          <section
            aria-label="Nghi ngờ bỏ sót kiểm kê"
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
                  Nghi ngờ bỏ sót kiểm kê
                  <Badge variant="warning" className="font-mono tabular-nums">
                    {v1MissingInv.length}
                  </Badge>
                </h2>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Mã có tồn từ hôm trước và dự kiến vẫn còn tồn cuối ngày, nhưng
                  không xuất hiện trong file Kiểm kê nên đang tạm tính Tồn cuối =
                  0.
                </p>
              </div>
            </div>
            <PresenceList
              items={v1MissingInv}
              getKey={(w) => w.id}
              itemClassName="[&:last-child_.warning-row]:border-b-0"
              renderItem={(w) => (
                <div className="warning-row px-4 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-2 hover:bg-muted/40">
                  <div className="min-w-0 space-y-0.5 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="warning" className="text-[10px]">
                        Bỏ sót kiểm kê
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
                      {w.quantity != null ? (
                        <Badge
                          variant="outline"
                          className="text-[10px] font-mono tabular-nums"
                        >
                          Dự kiến còn {formatQty(w.quantity)}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-xs text-[var(--diff-surplus-fg)] select-text">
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
              )}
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
                    <div className="text-[11px] text-muted-foreground">
                      <span className="font-medium text-foreground/80">
                        Lý do:
                      </span>{" "}
                      Có trong file {sourceShortLabel(w.source)}
                      {w.quantity != null ? (
                        <>
                          {" "}
                          (SL{" "}
                          <span className="font-mono tabular-nums">
                            {formatQty(w.quantity)}
                          </span>
                          )
                        </>
                      ) : null}{" "}
                      nhưng chưa có trong bảng tổng tháng — tên gần giống mã{" "}
                      <span translate="no" className="font-mono">
                        {w.suggestedMasterCode}
                      </span>
                      {w.similarity != null ? (
                        <>
                          {" "}
                          (
                          <span className="font-mono tabular-nums">
                            {Math.round(w.similarity * 100)}%
                          </span>
                          )
                        </>
                      ) : null}
                      .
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
            aria-label="Mã chưa có trong danh mục"
            className="rounded-lg border border-border bg-card overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <PlusCircle
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="size-3.5 text-muted-foreground"
                  />
                  Mã chưa có trong danh mục
                  <Badge variant="outline" className="font-mono tabular-nums">
                    {v3New.length}
                  </Badge>
                </h2>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Các mã này có trong file bạn nạp nhưng chưa có trong bảng tổng
                  tháng và chưa khớp bộ lọc Hàng bỏ qua. Nếu là nguyên liệu, bao
                  bì hoặc nến, bấm Bỏ qua để ẩn ở các lần sau — không ảnh hưởng
                  số liệu xuất Excel.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <label className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer select-none px-1.5 py-1 rounded hover:bg-muted/60">
                  <Checkbox
                    checked={allNewSelected}
                    onCheckedChange={toggleSelectAllNew}
                    aria-label={
                      allNewSelected
                        ? "Bỏ chọn tất cả mã chưa có trong danh mục"
                        : "Chọn tất cả mã chưa có trong danh mục"
                    }
                  />
                  <span>{allNewSelected ? "Bỏ chọn" : "Chọn tất cả"}</span>
                </label>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isLoading || bulkIgnoreBusy}
                  onClick={openBulkIgnoreDialog}
                >
                  <Ban strokeWidth={1.75} aria-hidden="true" />
                  {selectedNewIds.length > 0
                    ? `Bỏ qua đã chọn (${selectedNewIds.length})`
                    : `Bỏ qua tất cả (${v3New.length})`}
                </Button>
              </div>
            </div>
            <PresenceList
              items={v3New}
              getKey={(w) => w.id}
              itemClassName="[&:last-child_.warning-row]:border-b-0"
              renderItem={(w) => {
                const isSelected = selectedNewIds.includes(w.itemId);
                const likelySupply = looksLikeNonFoodOrSupply(
                  w.itemName,
                  w.unitId,
                );
                return (
                  <div className="warning-row px-4 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-3 hover:bg-muted/40">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={(checked) =>
                          toggleNewSelection(w.itemId, checked === true)
                        }
                        aria-label={`Chọn mã ${w.itemId} để bỏ qua`}
                        className="mt-0.5 shrink-0"
                      />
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
                          {likelySupply ? (
                            <Badge
                              variant="secondary"
                              className="text-[10px] font-normal"
                            >
                              Có vẻ là vật tư / bao bì
                            </Badge>
                          ) : null}
                        </div>
                        <p className="text-[11px] text-muted-foreground leading-snug">
                          <span className="font-medium text-foreground/80">
                            Lý do:
                          </span>{" "}
                          Có trong file {sourceShortLabel(w.source)} (SL:{" "}
                          <span className="font-mono tabular-nums">
                            {w.quantity != null ? formatQty(w.quantity) : "—"}{" "}
                            {w.unitId ?? "CAI"}
                          </span>
                          ) nhưng chưa có trong bảng tổng tháng và chưa khớp quy
                          tắc bỏ qua.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                      <Button
                        size="sm"
                        disabled={isLoading}
                        aria-label={`Thêm mã ${w.itemId} vào danh mục`}
                        onClick={() => void handleAddToMaster(w)}
                      >
                        <PlusCircle strokeWidth={1.75} aria-hidden="true" />
                        Thêm vào danh mục
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`Gộp mã ${w.itemId} vào mã khác`}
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
                        aria-label={`Bỏ qua mã ${w.itemId}`}
                        onClick={() => void handleExcludeSku(w.itemId)}
                      >
                        <Ban strokeWidth={1.75} aria-hidden="true" />
                        Bỏ qua mã này
                      </Button>
                    </div>
                  </div>
                );
              }}
            />
          </section>
        </div>
      </Collapse>

      {/* Bulk Ignore Confirmation Dialog */}
      <Dialog
        open={bulkIgnoreOpen}
        onOpenChange={(open) => !bulkIgnoreBusy && setBulkIgnoreOpen(open)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Bỏ qua {bulkIgnoreTargets.length} mã ngoài danh mục?
            </DialogTitle>
            <DialogDescription>
              Các mã dưới đây sẽ được thêm vào mục{" "}
              <strong className="text-foreground">
                Danh mục → Hàng bỏ qua
              </strong>{" "}
              để các lần đối chiếu sau không hiện lại. Bạn luôn có thể gỡ bỏ lại
              bất cứ lúc nào.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md border border-border bg-muted/40 p-3 text-xs space-y-1.5 max-h-48 overflow-y-auto">
            <div className="flex flex-wrap gap-1.5">
              {bulkIgnoreTargets.slice(0, 10).map((w) => (
                <Badge
                  key={w.itemId}
                  variant="outline"
                  className="font-mono text-[10px] bg-card"
                >
                  {w.itemId}
                </Badge>
              ))}
              {bulkIgnoreTargets.length > 10 ? (
                <span className="text-[11px] text-muted-foreground self-center">
                  và {bulkIgnoreTargets.length - 10} mã khác…
                </span>
              ) : null}
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              autoFocus
              disabled={bulkIgnoreBusy}
              onClick={() => setBulkIgnoreOpen(false)}
            >
              Hủy
            </Button>
            <Button
              disabled={bulkIgnoreBusy}
              onClick={() => void handleConfirmBulkIgnore()}
            >
              <Ban strokeWidth={1.75} aria-hidden="true" />
              {bulkIgnoreBusy
                ? "Đang bỏ qua…"
                : `Xác nhận bỏ qua (${bulkIgnoreTargets.length})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
