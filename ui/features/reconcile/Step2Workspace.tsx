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
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { DiscrepancyTab } from "@/features/reconcile/DiscrepancyTab";
import { ReconcileTable } from "@/features/reconcile/ReconcileTable";
import { WarningsTab } from "@/features/reconcile/WarningsTab";
import { cn } from "@/lib/utils";
import { useReconcileStore } from "@/store/useReconcileStore";

type FilterMode = "all" | "diff" | "overridden" | "warning";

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

  return (
    <div className="space-y-4 max-w-[1400px] mx-auto">
      {summary.dateGapWarning ? (
        <Alert variant="warning">
          <AlertTriangle />
          <AlertTitle>Cảnh báo khoảng cách ngày nối tiếp</AlertTitle>
          <AlertDescription>{summary.dateGapWarning}</AlertDescription>
        </Alert>
      ) : null}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="rounded-lg border bg-card px-3 py-2.5">
          <div className="text-[11px] text-muted-foreground">Tổng SKU Master</div>
          <div className="text-xl font-bold tabular-nums">
            {summary.totalItems}
          </div>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2.5">
          <div className="text-[11px] text-emerald-800">Khớp (= 0)</div>
          <div className="text-xl font-bold text-emerald-700 tabular-nums">
            {summary.matchedCount}
          </div>
        </div>
        <div className="rounded-lg border border-red-200 bg-red-50/70 px-3 py-2.5">
          <div className="text-[11px] text-red-800">Thiếu hàng (&gt; 0)</div>
          <div className="text-xl font-bold text-red-700 tabular-nums">
            {summary.missingCount}
          </div>
        </div>
        <div className="rounded-lg border border-amber-300 bg-yellow-50/90 px-3 py-2.5">
          <div className="text-[11px] text-amber-900">Dư hàng (&lt; 0)</div>
          <div className="text-xl font-bold text-amber-900 tabular-nums">
            {summary.surplusCount}
          </div>
        </div>
        <div className="rounded-lg border border-[#d68149] bg-[#F4B084]/35 px-3 py-2.5">
          <div className="text-[11px] text-slate-900">Đã sửa tay</div>
          <div className="text-xl font-bold text-slate-900 tabular-nums">
            {summary.overriddenCount}
          </div>
        </div>
        <div className="rounded-lg border bg-card px-3 py-2.5">
          <div className="text-[11px] text-muted-foreground">
            Cảnh báo / Đã lọc
          </div>
          <div className="text-xl font-bold tabular-nums">
            <span className={cn(summary.warningCount > 0 && "text-amber-700")}>
              {summary.warningCount}
            </span>
            <span className="text-xs font-normal text-muted-foreground">
              {" "}
              / {summary.excludedCount}
            </span>
          </div>
        </div>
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
                <Badge className="ml-1 bg-red-600 text-white h-4 px-1.5 text-[10px] tabular-nums">
                  {summary.discrepancyCount}
                </Badge>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="warnings">
              Cảnh báo V1–V3
              {summary.warningCount > 0 ? (
                <Badge className="ml-1 bg-amber-600 text-white h-4 px-1.5 text-[10px] tabular-nums">
                  {summary.warningCount}
                </Badge>
              ) : null}
            </TabsTrigger>
          </TabsList>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setStep(1)}>
              <ArrowLeft />
              Quay lại nhập file
            </Button>
            <Button
              size="sm"
              className="bg-amber-600 hover:bg-amber-700 text-white"
              onClick={() => setStep(3)}
            >
              Chốt &amp; Xuất Excel
              <ArrowRight />
            </Button>
          </div>
        </div>

        <TabsContent value="table" className="space-y-3 mt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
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

            <div className="relative w-64">
              <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm mã hoặc tên bánh..."
                className="h-8 pl-8 text-xs bg-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <span className="size-3 rounded-sm bg-[#FF0000] inline-block" />
              Thiếu (&gt; 0)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-3 rounded-sm bg-[#FFFF00] border border-amber-400 inline-block" />
              Dư (&lt; 0)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-3 rounded-sm bg-[#F4B084] border border-[#d68149] inline-block" />
              Ô đã sửa tay (giữ nguyên số gốc khi rê chuột)
            </span>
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
