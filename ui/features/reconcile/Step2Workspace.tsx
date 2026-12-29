import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Search,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DiscrepancyTab } from "@/features/reconcile/DiscrepancyTab";
import { ReconcileTable } from "@/features/reconcile/ReconcileTable";
import { WarningsTab } from "@/features/reconcile/WarningsTab";
import { cn } from "@/lib/utils";
import { useReconcileStore } from "@/store/useReconcileStore";

type FilterMode = "all" | "diff" | "missing" | "surplus" | "overridden" | "warning";

export function Step2Workspace() {
  const result = useReconcileStore((s) => s.result);
  const setStep = useReconcileStore((s) => s.setStep);

  const [tab, setTab] = useState<"table" | "discrepancy" | "warnings">("table");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [query, setQuery] = useState("");
  const [highlightItemId, setHighlightItemId] = useState<string | null>(null);

  const warningItemIds = useMemo(() => {
    const s = new Set<string>();
    for (const w of result?.warnings ?? []) {
      s.add(w.itemId);
    }
    return s;
  }, [result?.warnings]);

  const filteredRows = useMemo(() => {
    if (!result) return [];
    const q = query.trim().toLowerCase();
    return result.rows.filter((r) => {
      if (filterMode === "diff" && Math.abs(r.diff) <= 1e-6) return false;
      if (filterMode === "missing" && r.diff <= 1e-6) return false;
      if (filterMode === "surplus" && r.diff >= -1e-6) return false;
      if (filterMode === "overridden" && r.overriddenFields.length === 0)
        return false;
      if (filterMode === "warning" && !warningItemIds.has(r.itemId))
        return false;
      if (q) {
        return (
          r.itemId.toLowerCase().includes(q) ||
          r.itemName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [result, filterMode, query, warningItemIds]);

  if (!result) return null;

  const { summary } = result;

  const handleJumpToRow = (itemId: string) => {
    setFilterMode("all");
    setQuery("");
    setTab("table");
    setHighlightItemId(itemId);
    setTimeout(() => {
      setHighlightItemId((curr) => (curr === itemId ? null : curr));
    }, 2800);
  };

  const kpiCards = [
    {
      key: "all",
      label: "Tổng SKU",
      value: summary.totalItems,
      accent: "border-t-primary",
      valueCls: "text-foreground",
      active: tab === "table" && filterMode === "all",
      onClick: () => {
        setTab("table");
        setFilterMode("all");
      },
    },
    {
      key: "matched",
      label: "Khớp (= 0)",
      value: summary.matchedCount,
      accent: "border-t-emerald-500",
      valueCls: "text-emerald-700 dark:text-emerald-400",
      active: false,
      onClick: () => {
        setTab("table");
        setFilterMode("all");
      },
    },
    {
      key: "missing",
      label: "Thiếu (> 0)",
      value: summary.missingCount,
      accent: "border-t-[#dc2626] dark:border-t-[#ef4444]",
      valueCls: "text-red-600 dark:text-red-400",
      active: tab === "table" && filterMode === "missing",
      onClick: () => {
        setTab("table");
        setFilterMode(filterMode === "missing" ? "all" : "missing");
      },
    },
    {
      key: "surplus",
      label: "Dư (< 0)",
      value: summary.surplusCount,
      accent: "border-t-amber-400",
      valueCls: "text-amber-700 dark:text-yellow-300",
      active: tab === "table" && filterMode === "surplus",
      onClick: () => {
        setTab("table");
        setFilterMode(filterMode === "surplus" ? "all" : "surplus");
      },
    },
    {
      key: "overridden",
      label: "Đã sửa tay",
      value: summary.overriddenCount,
      accent: "border-t-[#d68149]",
      valueCls: "text-orange-700 dark:text-[#f4b084]",
      active: tab === "table" && filterMode === "overridden",
      onClick: () => {
        setTab("table");
        setFilterMode(filterMode === "overridden" ? "all" : "overridden");
      },
    },
    {
      key: "warnings",
      label: `Cảnh báo · Lọc ${summary.excludedCount}`,
      value: summary.warningCount,
      accent: "border-t-sky-500",
      valueCls:
        summary.warningCount > 0
          ? "text-sky-700 dark:text-sky-400"
          : "text-foreground",
      active: tab === "warnings",
      onClick: () => setTab("warnings"),
    },
  ];

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto">
      {summary.dateGapWarning ? (
        <Alert variant="warning">
          <AlertTriangle />
          <AlertTitle>Lưu ý nguồn tồn đầu kỳ</AlertTitle>
          <AlertDescription>{summary.dateGapWarning}</AlertDescription>
        </Alert>
      ) : null}

      {/* Interactive KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {kpiCards.map((k) => (
          <button
            key={k.key}
            type="button"
            onClick={k.onClick}
            className={cn(
              "text-left rounded-xl border border-border/80 border-t-[3px] bg-card px-3.5 py-2.5 shadow-xs transition-all hover:bg-accent/50",
              k.accent,
              k.active && "ring-2 ring-ring/45 bg-accent/40",
            )}
          >
            <div className="text-[11px] text-muted-foreground font-medium truncate">
              {k.label}
            </div>
            <div
              className={cn(
                "text-2xl font-bold tracking-tight tabular-nums leading-tight mt-0.5",
                k.valueCls,
              )}
            >
              {k.value}
            </div>
          </button>
        ))}
      </div>

      {/* Main Workspace Tabs */}
      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as "table" | "discrepancy" | "warnings")}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="table">
              Bảng đối chiếu ({result.rows.length})
            </TabsTrigger>
            <TabsTrigger value="discrepancy">
              Lệch ≠ 0
              {summary.discrepancyCount > 0 ? (
                <Badge className="ml-1 bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)] h-4.5 min-w-4.5 px-1 text-[10px] tabular-nums rounded-full">
                  {summary.discrepancyCount}
                </Badge>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="warnings">
              Cảnh báo V1–V3
              {summary.warningCount > 0 ? (
                <Badge className="ml-1 bg-brand-gold text-white h-4.5 min-w-4.5 px-1 text-[10px] tabular-nums rounded-full">
                  {summary.warningCount}
                </Badge>
              ) : null}
            </TabsTrigger>
          </TabsList>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setStep(1)}>
              <ArrowLeft className="size-3.5" />
              Nhập lại file
            </Button>
            <Button
              size="sm"
              className="bg-brand-gold hover:opacity-90 text-white font-medium"
              onClick={() => setStep(3)}
            >
              Chốt &amp; Xuất Excel
              <ArrowRight className="size-3.5" />
            </Button>
          </div>
        </div>

        <TabsContent value="table" className="space-y-2.5 mt-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  ["all", "Tất cả"],
                  ["diff", `Chỉ lệch (${summary.discrepancyCount})`],
                  ["overridden", `Đã sửa tay (${summary.overriddenCount})`],
                  ["warning", `Có cảnh báo (${warningItemIds.size})`],
                ] as const
              ).map(([mode, label]) => (
                <Button
                  key={mode}
                  size="sm"
                  variant={filterMode === mode ? "default" : "outline"}
                  className="h-8 text-xs"
                  onClick={() => setFilterMode(mode)}
                >
                  {label}
                </Button>
              ))}
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <div className="hidden xl:flex items-center gap-3 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-[var(--diff-missing-bg)] inline-block" />
                  Thiếu (&gt;0)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-[var(--diff-surplus-bg)] border border-[var(--diff-surplus-border)] inline-block" />
                  Dư (&lt;0)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-[var(--override-bg)] border border-[var(--override-border)] inline-block" />
                  Sửa tay
                </span>
              </div>

              <div className="relative w-64">
                <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tìm mã hoặc tên bánh..."
                  className="h-8 pl-8 text-xs bg-card"
                />
              </div>
            </div>
          </div>

          <ReconcileTable
            rows={filteredRows}
            warningItemIds={warningItemIds}
            highlightItemId={highlightItemId}
          />
        </TabsContent>

        <TabsContent value="discrepancy" className="mt-3">
          <DiscrepancyTab />
        </TabsContent>

        <TabsContent value="warnings" className="mt-3">
          <WarningsTab onJumpToRow={handleJumpToRow} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
