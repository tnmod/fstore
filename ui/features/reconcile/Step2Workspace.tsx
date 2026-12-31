import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, AlertTriangle, ArrowLeft, ArrowRight, Search } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumericRoll } from "@/components/ui/motion";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DiscrepancyTab } from "@/features/reconcile/DiscrepancyTab";
import { ReconcileTable } from "@/features/reconcile/ReconcileTable";
import { WarningsTab } from "@/features/reconcile/WarningsTab";
import { humanizeWarningMessage, splitWarningsByTier } from "@/lib/format";
import { useDirection, useSlidingIndicator } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useReconcileStore } from "@/store/useReconcileStore";

type FilterMode =
  | "all"
  | "matched"
  | "diff"
  | "missing"
  | "surplus"
  | "overridden"
  | "warning";

export function Step2Workspace() {
  const result = useReconcileStore((s) => s.result);
  const setStep = useReconcileStore((s) => s.setStep);
  const error = useReconcileStore((s) => s.error);
  const setError = useReconcileStore((s) => s.setError);

  const [tab, setTab] = useState<"table" | "discrepancy" | "warnings">("table");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [query, setQuery] = useState("");
  const [highlightItemId, setHighlightItemId] = useState<string | null>(null);
  const [zeroGlow, setZeroGlow] = useState(false);
  const prevDiscrepancyRef = useRef<number | null>(null);

  const tabOrder = { table: 0, discrepancy: 1, warnings: 2 } as const;
  const { dir: tabDir, hasChanged: tabChanged } = useDirection(tabOrder[tab]);
  const tabDirAttr = tabChanged
    ? tabDir > 0
      ? "forward"
      : "backward"
    : undefined;

  const { containerRef: tabsListRef, indicatorStyle: tabUnderlineStyle } =
    useSlidingIndicator(tab, { axis: "x" });
  const { containerRef: filterBarRef, indicatorStyle: filterPillStyle } =
    useSlidingIndicator(filterMode);

  const deferredQuery = useDeferredValue(query);
  const deferredFilterMode = useDeferredValue(filterMode);
  const effectiveQuery = highlightItemId ? query : deferredQuery;
  const effectiveFilterMode = highlightItemId ? filterMode : deferredFilterMode;

  const currentDiscrepancyCount = result?.summary.discrepancyCount ?? null;
  useEffect(() => {
    if (currentDiscrepancyCount == null) return;
    if (
      prevDiscrepancyRef.current != null &&
      prevDiscrepancyRef.current > 0 &&
      currentDiscrepancyCount === 0
    ) {
      setZeroGlow(true);
      const t = window.setTimeout(() => setZeroGlow(false), 420);
      prevDiscrepancyRef.current = currentDiscrepancyCount;
      return () => window.clearTimeout(t);
    }
    prevDiscrepancyRef.current = currentDiscrepancyCount;
  }, [currentDiscrepancyCount]);

  const warningsByItemId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const w of result?.warnings ?? []) {
      const list = map.get(w.itemId) ?? [];
      list.push(
        w.kind === "BOM_ANOMALY"
          ? `Sai định lượng: ${humanizeWarningMessage(w.message)}`
          : humanizeWarningMessage(w.message),
      );
      map.set(w.itemId, list);
    }
    return map;
  }, [result?.warnings]);

  const warningKindByItemId = useMemo(() => {
    const map = new Map<string, "BOM" | "WARN">();
    for (const w of result?.warnings ?? []) {
      if (w.kind === "BOM_ANOMALY") {
        map.set(w.itemId, "BOM");
      } else if (
        w.kind === "KITCHEN_LOSS_EXCEEDS_EXPORT" &&
        map.get(w.itemId) !== "BOM"
      ) {
        map.set(w.itemId, "WARN");
      } else if (!map.has(w.itemId)) {
        map.set(w.itemId, "WARN");
      }
    }
    return map;
  }, [result?.warnings]);

  const warningRowCount = useMemo(() => {
    if (!result) return 0;
    return result.rows.filter((r) => warningsByItemId.has(r.itemId)).length;
  }, [result, warningsByItemId]);

  const filteredRows = useMemo(() => {
    if (!result) return [];
    const q = effectiveQuery.trim().toLowerCase();
    return result.rows.filter((r) => {
      if (effectiveFilterMode === "matched" && Math.abs(r.diff) > 1e-6) return false;
      if (effectiveFilterMode === "diff" && Math.abs(r.diff) <= 1e-6) return false;
      if (effectiveFilterMode === "missing" && r.diff <= 1e-6) return false;
      if (effectiveFilterMode === "surplus" && r.diff >= -1e-6) return false;
      if (effectiveFilterMode === "overridden" && r.overriddenFields.length === 0)
        return false;
      if (effectiveFilterMode === "warning" && !warningsByItemId.has(r.itemId))
        return false;
      if (q) {
        return (
          r.itemId.toLowerCase().includes(q) ||
          r.itemName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [result, effectiveFilterMode, effectiveQuery, warningsByItemId]);

  if (!result) return null;

  const { summary } = result;
  const { dataAlerts, unmappedInfo } = splitWarningsByTier(result.warnings);
  const warningCaption =
    dataAlerts.length > 0 && unmappedInfo.length > 0
      ? `${dataAlerts.length} cảnh báo · ${unmappedInfo.length} mã mới`
      : dataAlerts.length > 0
        ? `${dataAlerts.length} cảnh báo dữ liệu · Đã sửa ${summary.overriddenCount}`
        : unmappedInfo.length > 0
          ? `${unmappedInfo.length} mã ngoài danh mục · Bỏ qua ${summary.excludedCount}`
          : `Đã sửa ${summary.overriddenCount} · Bỏ qua ${summary.excludedCount}`;

  const handleJumpToRow = (itemId: string) => {
    setFilterMode("all");
    setQuery("");
    setTab("table");
    setHighlightItemId(itemId);
    setTimeout(() => {
      setHighlightItemId((curr) => (curr === itemId ? null : curr));
    }, 2800);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5 w-full">
      {error ? (
        <Alert variant="destructive" className="shrink-0">
          <AlertCircle strokeWidth={1.75} aria-hidden="true" />
          <AlertTitle>Không thể tính lại đối chiếu</AlertTitle>
          <AlertDescription className="flex items-start justify-between gap-4 w-full">
            <span>{error}</span>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs shrink-0"
              onClick={() => setError(null)}
            >
              Đóng
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {summary.dateGapWarning ? (
        <Alert variant="warning" className="shrink-0">
          <AlertTriangle strokeWidth={1.75} aria-hidden="true" />
          <AlertTitle>Lưu ý nguồn tồn đầu kỳ</AlertTitle>
          <AlertDescription>{summary.dateGapWarning}</AlertDescription>
        </Alert>
      ) : null}

      {/* Sleek Single-Row Vercel Metric Strip */}
      <div
        role="group"
        aria-label="Chỉ số tổng hợp phiên đối chiếu"
        className="shrink-0 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border rounded-lg border border-border bg-card overflow-hidden"
      >
        <button
          type="button"
          onClick={() => {
            setTab("table");
            setFilterMode("all");
          }}
          className={cn(
            "px-3.5 py-2 flex items-center justify-between gap-2 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/30",
            tab === "table" && filterMode === "all" && "bg-muted/50",
          )}
        >
          <span className="text-xs text-muted-foreground font-medium">
            Tổng số
          </span>
          <NumericRoll
            value={summary.totalItems}
            className="font-mono text-sm font-semibold text-foreground"
          />
        </button>

        <button
          type="button"
          onClick={() => {
            setTab("table");
            setFilterMode(filterMode === "matched" ? "all" : "matched");
          }}
          className={cn(
            "px-3.5 py-2 flex items-center justify-between gap-2 text-left transition-colors duration-[120ms] ease-[var(--ease-out)] hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/30",
            tab === "table" && filterMode === "matched" && "bg-muted/50",
          )}
        >
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground font-medium">
            <span
              aria-hidden="true"
              className="size-1.5 rounded-full bg-[var(--diff-ok-fg)]"
            />
            Khớp
          </span>
          <NumericRoll
            value={summary.matchedCount}
            className="font-mono text-sm font-semibold text-[var(--diff-ok-fg)]"
          />
        </button>

        <button
          type="button"
          onClick={() => {
            setTab("table");
            setFilterMode(filterMode === "diff" ? "all" : "diff");
          }}
          className={cn(
            "px-3.5 py-2 flex items-center justify-between gap-2 text-left transition-colors duration-[120ms] ease-[var(--ease-out)] hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/30",
            tab === "table" &&
              (filterMode === "diff" ||
                filterMode === "missing" ||
                filterMode === "surplus") &&
              "bg-muted/50",
            zeroGlow && "animate-metric-zero",
          )}
        >
          <span className="text-xs text-muted-foreground font-medium whitespace-nowrap">
            Bị lệch
          </span>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono tabular-nums text-muted-foreground hidden sm:inline">
              <span className="text-[var(--diff-missing-fg)]">
                +{summary.missingCount}
              </span>
              {" / "}
              <span className="text-[var(--diff-surplus-fg)]">
                −{summary.surplusCount}
              </span>
            </span>
            <NumericRoll
              value={summary.discrepancyCount}
              className={cn(
                "font-mono text-sm font-semibold",
                summary.discrepancyCount > 0
                  ? "text-[var(--diff-missing-fg)]"
                  : "text-foreground",
              )}
            />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTab("warnings")}
          className={cn(
            "px-3.5 py-2 flex items-center justify-between gap-2 text-left transition-colors duration-[120ms] ease-[var(--ease-out)] hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/30",
            tab === "warnings" && "bg-muted/50",
          )}
        >
          <div className="flex flex-col min-w-0">
            <span className="text-xs text-muted-foreground font-medium whitespace-nowrap">
              Cần kiểm tra
            </span>
            <span className="text-[10px] text-muted-foreground/80 font-mono tabular-nums whitespace-nowrap">
              {warningCaption}
            </span>
          </div>
          <NumericRoll
            value={summary.warningCount}
            className={cn(
              "font-mono text-sm font-semibold",
              dataAlerts.length > 0
                ? "text-[var(--diff-surplus-fg)]"
                : unmappedInfo.length > 0
                  ? "text-muted-foreground"
                  : "text-foreground",
            )}
          />
        </button>
      </div>

      {/* Underline Tabs & Primary Actions */}
      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as "table" | "discrepancy" | "warnings")}
        className="flex-1 min-h-0 flex flex-col gap-2"
      >
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-border">
          <TabsList ref={tabsListRef} className="relative border-b-0">
            <span
              aria-hidden="true"
              style={tabUnderlineStyle}
              className="absolute left-0 -bottom-px h-[2px] bg-foreground rounded-full pointer-events-none"
            />
            <TabsTrigger
              value="table"
              data-indicator-active={tab === "table" ? "true" : undefined}
              className="data-[state=active]:border-transparent"
            >
              Bảng đối chiếu
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {result.rows.length}
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="discrepancy"
              data-indicator-active={tab === "discrepancy" ? "true" : undefined}
              className="data-[state=active]:border-transparent"
            >
              Chênh lệch
              {summary.discrepancyCount > 0 ? (
                <span className="inline-flex items-center justify-center h-4 min-w-4 px-1 rounded-full border border-[var(--diff-missing-border)] bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)] text-[10px] font-semibold font-mono tabular-nums leading-none">
                  {summary.discrepancyCount}
                </span>
              ) : null}
            </TabsTrigger>
            <TabsTrigger
              value="warnings"
              data-indicator-active={tab === "warnings" ? "true" : undefined}
              className="data-[state=active]:border-transparent"
            >
              Cần kiểm tra
              {summary.warningCount > 0 ? (
                <span
                  className={cn(
                    "inline-flex items-center justify-center h-4 min-w-4 px-1 rounded-full border text-[10px] font-semibold font-mono tabular-nums leading-none",
                    dataAlerts.length > 0
                      ? "border-[var(--diff-surplus-border)] bg-[var(--diff-surplus-bg)] text-[var(--diff-surplus-fg)]"
                      : "border-border bg-muted text-muted-foreground",
                  )}
                >
                  {summary.warningCount}
                </span>
              ) : null}
            </TabsTrigger>
          </TabsList>

          <div className="flex items-center gap-1.5 pb-1">
            <Button variant="outline" size="sm" onClick={() => setStep(1)}>
              <ArrowLeft strokeWidth={1.75} aria-hidden="true" />
              Chọn lại file
            </Button>
            <Button size="sm" onClick={() => setStep(3)}>
              Xuất dữ liệu
              <ArrowRight strokeWidth={1.75} aria-hidden="true" />
            </Button>
          </div>
        </div>

        <TabsContent
          value="table"
          forceMount
          data-tab-dir={tabDirAttr}
          className="flex-1 min-h-0 flex flex-col gap-2 data-[state=inactive]:hidden"
        >
          {/* Compact Filter & Search Toolbar */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
            <div
              ref={filterBarRef}
              className="relative flex items-center gap-1 flex-wrap"
            >
              <span
                aria-hidden="true"
                style={filterPillStyle}
                className="absolute top-0 left-0 rounded-md bg-foreground pointer-events-none"
              />
              {(
                [
                  ["all", "Tất cả", result.rows.length],
                  ["matched", "Khớp", summary.matchedCount],
                  ["diff", "Bị lệch", summary.discrepancyCount],
                  ["missing", "Thiếu", summary.missingCount],
                  ["surplus", "Dư", summary.surplusCount],
                  ["overridden", "Đã sửa", summary.overriddenCount],
                  ["warning", "Cần xem", warningRowCount],
                ] as const
              ).map(([mode, label, count]) => (
                <button
                  key={mode}
                  type="button"
                  data-indicator-active={filterMode === mode ? "true" : undefined}
                  onClick={() => setFilterMode(mode)}
                  className={cn(
                    "relative z-10 h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1.5 transition-[color,border-color,background-color] duration-[120ms] ease-[var(--ease-out)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
                    filterMode === mode
                      ? "text-background border-transparent"
                      : "bg-card text-muted-foreground border-border hover:text-foreground hover:bg-muted/60",
                  )}
                >
                  <span>{label}</span>
                  <span
                    className={cn(
                      "font-mono tabular-nums text-[10px]",
                      filterMode === mode
                        ? "text-background/75"
                        : "text-muted-foreground/80",
                    )}
                  >
                    {count}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3">
              <div className="hidden xl:flex items-center gap-2.5 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className="size-2 rounded-xs bg-[var(--diff-missing-bg)] border border-[var(--diff-missing-border)]"
                  />
                  Thiếu
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className="size-2 rounded-xs bg-[var(--diff-surplus-bg)] border border-[var(--diff-surplus-border)]"
                  />
                  Dư
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className="size-2 rounded-xs bg-[var(--override-bg)] border border-[var(--override-border)]"
                  />
                  Sửa tay
                </span>
              </div>

              <div className="relative w-60">
                <Search
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tìm mã hoặc tên bánh…"
                  aria-label="Tìm mã hoặc tên bánh"
                  autoComplete="off"
                  spellCheck={false}
                  className="h-7 pl-8 text-xs bg-card"
                />
              </div>
            </div>
          </div>

          <ReconcileTable
            rows={filteredRows}
            warningsByItemId={warningsByItemId}
            warningKindByItemId={warningKindByItemId}
            highlightItemId={highlightItemId}
          />
        </TabsContent>

        <TabsContent
          value="discrepancy"
          data-tab-dir={tabDirAttr}
          className="overflow-y-auto pb-4"
        >
          <DiscrepancyTab />
        </TabsContent>

        <TabsContent
          value="warnings"
          data-tab-dir={tabDirAttr}
          className="overflow-y-auto pb-4"
        >
          <WarningsTab onJumpToRow={handleJumpToRow} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
