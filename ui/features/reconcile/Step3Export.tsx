import { useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  FileSpreadsheet,
  FolderOpen,
  Info,
  Loader2,
  Save,
} from "lucide-react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Collapse } from "@/components/ui/motion";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { extractErrorMessage, formatDateVn, getFileName } from "@/lib/format";
import { useSlidingIndicator } from "@/lib/motion";
import { api, pickExcelFiles, pickSaveExcelPath } from "@/lib/tauri";
import { cn } from "@/lib/utils";
import { useConfigStore } from "@/store/useConfigStore";
import { useReconcileStore } from "@/store/useReconcileStore";
import type {
  DiscrepancyLogInput,
  ExistingDatePolicy,
  ExportMode,
} from "@/types/fstore";

function extractSheetMonth(sheetName?: string | null): number | null {
  if (!sheetName) return null;
  const up = sheetName.trim().toUpperCase();
  if (!up.startsWith("THÁNG") && !up.startsWith("THANG")) return null;
  const digits = up.replace(/\D/g, "");
  const m = Number(digits);
  return m >= 1 && m <= 12 ? m : null;
}

export function Step3Export() {
  const result = useReconcileStore((s) => s.result);
  const reconcileDate = useReconcileStore((s) => s.reconcileDate);
  const storeName = useReconcileStore((s) => s.storeName);
  const sourceMode = useReconcileStore((s) => s.sourceMode);
  const masterWorkbookPath = useReconcileStore((s) => s.masterWorkbookPath);
  const masterSheetName = useReconcileStore((s) => s.masterSheetName);
  const discrepancyNotes = useReconcileStore((s) => s.discrepancyNotes);
  const lastExportResult = useReconcileStore((s) => s.lastExportResult);
  const setLastExportResult = useReconcileStore((s) => s.setLastExportResult);
  const storedExportMode = useReconcileStore((s) => s.exportMode);
  const outputPath = useReconcileStore((s) => s.exportOutputPath);
  const existingDatePolicy = useReconcileStore((s) => s.existingDatePolicy);
  const writeNoteLech = useReconcileStore((s) => s.writeNoteLech);
  const allowOverwriteSource = useReconcileStore((s) => s.allowOverwriteSource);
  const includeKitchenLossInMonthlyExport = useReconcileStore(
    (s) => s.includeKitchenLossInMonthlyExport,
  );
  const setExportConfig = useReconcileStore((s) => s.setExportConfig);
  const cancelPendingDraftSave = useReconcileStore(
    (s) => s.cancelPendingDraftSave,
  );
  const setStep = useReconcileStore((s) => s.setStep);

  const loadConfig = useConfigStore((s) => s.loadAll);

  const defaultMode: ExportMode = masterWorkbookPath
    ? "modeAAppend"
    : "modeBClean";
  const exportMode: ExportMode = storedExportMode ?? defaultMode;
  const setExportMode = (mode: ExportMode) => setExportConfig({ exportMode: mode });
  const setExistingDatePolicy = (policy: ExistingDatePolicy) =>
    setExportConfig({ existingDatePolicy: policy });
  const setWriteNoteLech = (v: boolean) => setExportConfig({ writeNoteLech: v });
  const setAllowOverwriteSource = (v: boolean) =>
    setExportConfig({ allowOverwriteSource: v });
  const setOutputPath = (path: string) => setExportConfig({ exportOutputPath: path });
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const recMonth = Number(reconcileDate.split("-")[1]);
  const masterSheetMonth = extractSheetMonth(masterSheetName);
  const isCrossMonthMaster =
    masterSheetMonth != null &&
    Number.isFinite(recMonth) &&
    masterSheetMonth !== recMonth;

  const [customSourcePath, setCustomSourcePath] = useState<string>(
    masterWorkbookPath ?? "",
  );
  const [customSourceSheets, setCustomSourceSheets] = useState<string[]>([]);
  const [customSourceSheet, setCustomSourceSheet] = useState<string>(
    isCrossMonthMaster ? "" : (masterSheetName ?? ""),
  );
  const { containerRef: policyTrackRef, indicatorStyle: policyPillStyle } =
    useSlidingIndicator(existingDatePolicy);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!result) return null;

  const { summary } = result;
  const newMasterCount = result.rows.filter((r) => r.isNewMasterItem).length;
  const effectiveSourcePath =
    exportMode === "modeAAppend"
      ? customSourcePath || masterWorkbookPath || ""
      : "";
  const effectiveSourceSheet =
    exportMode === "modeAAppend"
      ? customSourceSheet || (isCrossMonthMaster ? null : masterSheetName) || null
      : null;

  const discrepancyLogs: DiscrepancyLogInput[] = result.rows
    .filter((r) => Math.abs(r.diff) > 1e-6)
    .map((r) => {
      const existing = discrepancyNotes[r.itemId];
      return {
        itemId: r.itemId,
        itemName: r.itemName,
        diffQty: r.diff,
        reasonType: existing?.reasonType ?? "Chưa rõ lý do",
        pairedItemId: existing?.pairedItemId ?? null,
        note: existing?.note ?? "",
        resolutionStatus: existing?.resolutionStatus ?? "chưa xử lý",
        pushToSystemTasks: existing?.pushToSystemTasks ?? true,
      };
    });

  const handleChooseOutput = async () => {
    const cleanDate = reconcileDate.replaceAll("-", "");
    const suggested =
      exportMode === "modeAAppend"
        ? `PHIEU_CHENH_LECH_SP_BAN_${cleanDate}.xlsx`
        : `DOI_CHIEU_NGAY_${cleanDate}.xlsx`;
    const chosen = await pickSaveExcelPath(suggested);
    if (chosen) setOutputPath(chosen);
  };

  const handlePickSourceWorkbook = async () => {
    const paths = await pickExcelFiles(false);
    if (!paths[0]) return;
    setError(null);
    setCustomSourcePath(paths[0]);
    try {
      const preview = await api.previewMasterWorkbook(paths[0], null);
      setCustomSourceSheets(preview.sheets);
      const month = Number(reconcileDate.split("-")[1]);
      const matched = preview.sheets.find((s) => {
        const up = s.trim().toUpperCase();
        return up === `THÁNG ${month}` || up === `THANG ${month}`;
      });
      setCustomSourceSheet(matched ?? preview.selectedSheet);
    } catch (err) {
      setCustomSourceSheets([]);
      setCustomSourceSheet("");
      const msg = extractErrorMessage(err);
      setError(msg);
      toast.error(msg);
    }
  };

  const handleFinalize = async () => {
    if (isExporting) return;
    setError(null);
    if (!outputPath.trim()) {
      const msg = "Vui lòng chọn nơi lưu file Excel trước khi xuất.";
      setError(msg);
      toast.error(msg);
      return;
    }
    if (exportMode === "modeAAppend" && !effectiveSourcePath) {
      const msg = "Vui lòng chọn file tổng tháng gốc để ghi tiếp.";
      setError(msg);
      toast.error(msg);
      return;
    }

    setIsExporting(true);
    // Cancel any pending debounced draft write so it cannot resurrect a DRAFT after finalizing.
    cancelPendingDraftSave();
    try {
      const res = await api.finalizeAndExport({
        reconcileDate,
        storeName,
        sourceMode,
        sourceWorkbookPath: masterWorkbookPath,
        sourceSheetName: masterSheetName,
        rows: result.rows,
        discrepancyLogs,
        exportOptions: {
          mode: exportMode,
          outputPath: outputPath.trim(),
          sourceWorkbookPath:
            exportMode === "modeAAppend" ? effectiveSourcePath : null,
          sourceSheetName: effectiveSourceSheet,
          existingDatePolicy,
          writeNoteLech,
          allowOverwriteSource,
          prevDateLabel: summary.prevSourceDate ?? null,
          includeKitchenLossInMonthlyExport,
        },
      });
      setLastExportResult(res);
      await loadConfig();
      toast.success(
        `Đã lưu và xuất Excel (${res.sheetName} · ${res.writtenColRange})`,
      );
    } catch (err) {
      const msg = extractErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setIsExporting(false);
    }
  };

  const previewRows = [
    {
      label: "Ngày đối chiếu",
      value: formatDateVn(reconcileDate),
      mono: true,
    },
    {
      label: "Cách xuất",
      value:
        exportMode === "modeAAppend"
          ? "Bản sao file tổng tháng"
          : "Tạo file Excel riêng",
      mono: false,
    },
    {
      label: "Trang cần ghi",
      value:
        exportMode === "modeAAppend"
          ? (effectiveSourceSheet ?? `THÁNG ${recMonth || "?"}`)
          : `Đối chiếu ${formatDateVn(reconcileDate)}`,
      mono: false,
    },
    {
      label: "Cách ghi cột ngày",
      value:
        exportMode === "modeAAppend"
          ? existingDatePolicy === "overwrite"
            ? "Ghi đè ngày cũ (nếu trùng)"
            : "Thêm cột ngày mới"
          : "Bảng đối chiếu ngày mới",
      mono: false,
    },
    {
      label: "Số sản phẩm",
      value: `${summary.totalItems} món (Khớp ${summary.matchedCount} · Lệch ${summary.discrepancyCount})`,
      mono: true,
    },
    {
      label: "Dòng đã sửa",
      value: String(summary.overriddenCount),
      mono: true,
    },
    {
      label: "Sản phẩm mới",
      value: String(newMasterCount),
      mono: true,
    },
    {
      label: "Ghi chú lệch",
      value: writeNoteLech
        ? `${discrepancyLogs.length} dòng`
        : "Không ghi",
      mono: true,
    },
  ];

  return (
    <div className="space-y-4 max-w-5xl mx-auto w-full">
      <Collapse open={Boolean(error)}>
        <div className="pb-0.5">
          <Alert variant="destructive">
            <AlertCircle strokeWidth={1.75} aria-hidden="true" />
            <AlertTitle>Không thể xuất dữ liệu</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        </div>
      </Collapse>

      <Collapse open={Boolean(lastExportResult)}>
        <div className="pb-0.5">
          <Alert variant="success">
            <CheckCircle2 strokeWidth={1.75} aria-hidden="true" />
            <AlertTitle>Đã lưu và xuất Excel thành công</AlertTitle>
            <AlertDescription className="w-full space-y-2 mt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                <div>
                  <strong>File đã lưu:</strong>{" "}
                  <span className="font-mono break-all select-text">
                    {lastExportResult?.outputPath}
                  </span>
                </div>
                <div>
                  <strong>Trang / Vùng ghi:</strong>{" "}
                  {lastExportResult?.sheetName}{" "}
                  <span className="font-mono">
                    ({lastExportResult?.writtenColRange})
                  </span>
                </div>
                <div>
                  <strong>Ghi chú lệch đã ghi:</strong>{" "}
                  <span className="font-mono tabular-nums">
                    {lastExportResult?.noteRowsWritten}
                  </span>
                </div>
                <div>
                  <strong>Sản phẩm mới thêm:</strong>{" "}
                  <span className="font-mono tabular-nums">
                    {lastExportResult?.newMasterRowsAdded}
                  </span>
                </div>
                {lastExportResult?.kitchenLossSheetName ? (
                  <div>
                    <strong>Hủy bếp đã ghi:</strong>{" "}
                    <span className="font-mono tabular-nums">
                      {lastExportResult.kitchenLossRowsWritten ?? 0}
                    </span>{" "}
                    mã → {lastExportResult.kitchenLossSheetName}
                    {(lastExportResult.kitchenLossNewRowsAdded ?? 0) > 0 ? (
                      <span className="text-[var(--diff-surplus-fg)]">
                        {" "}
                        (+{lastExportResult.kitchenLossNewRowsAdded} mã mới)
                      </span>
                    ) : null}
                  </div>
                ) : null}
                {(lastExportResult?.systemTasksWritten ?? 0) > 0 ? (
                  <div>
                    <strong>Nhiệm vụ hệ thống (H:P):</strong>{" "}
                    <span className="font-mono tabular-nums">
                      {lastExportResult?.systemTasksWritten}
                    </span>{" "}
                    cặp
                  </div>
                ) : null}
                {(lastExportResult?.monthlySummaryRowsUpdated ?? 0) > 0 ? (
                  <div>
                    <strong>Tổng hợp tháng (D:I):</strong>{" "}
                    <span className="font-mono tabular-nums">
                      {lastExportResult?.monthlySummaryRowsUpdated}
                    </span>{" "}
                    mã
                  </div>
                ) : null}
              </div>
              {lastExportResult && lastExportResult.warnings.length > 0 ? (
                <div className="rounded-md bg-[var(--diff-surplus-bg)] border border-[var(--diff-surplus-border)] px-2.5 py-1.5 text-xs text-[var(--diff-surplus-fg)]">
                  {lastExportResult.warnings.join(" · ")}
                </div>
              ) : null}
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  lastExportResult &&
                  void api.revealInExplorer(lastExportResult.outputPath)
                }
              >
                <FolderOpen strokeWidth={1.75} aria-hidden="true" />
                Mở thư mục chứa file
              </Button>
            </AlertDescription>
          </Alert>
        </div>
      </Collapse>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Mode Selector & Options */}
        <section
          aria-label="Cấu hình xuất Excel"
          className="lg:col-span-7 rounded-lg border border-border bg-card p-4 space-y-4"
        >
          <div className="flex items-center gap-2">
            <FileSpreadsheet
              strokeWidth={1.75}
              aria-hidden="true"
              className="size-4 text-foreground"
            />
            <h2 className="text-sm font-semibold tracking-tight">
              Xuất dữ liệu
            </h2>
          </div>

          <div
            role="radiogroup"
            aria-label="Chọn cách xuất file Excel"
            className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
          >
            {(
              [
                {
                  id: "modeAAppend" as const,
                  title: "Xuất bản sao file tổng tháng",
                  desc: "Tạo file bản sao có thêm ngày hôm nay, giữ nguyên bảng và công thức. File gốc KHÔNG bị sửa trừ khi bạn tự tick cho phép ghi đè.",
                },
                {
                  id: "modeBClean" as const,
                  title: "Tạo file Excel riêng",
                  desc: "Xuất một file Excel mới chỉ gồm số liệu ngày hôm nay và ghi chú chênh lệch.",
                },
              ] as const
            ).map((opt) => {
              const active = exportMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setExportMode(opt.id)}
                  className={cn(
                    "relative text-left rounded-lg border p-3.5 active:scale-[0.99] transition-[transform,border-color,background-color] duration-100 space-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
                    active
                      ? "border-foreground bg-muted/45"
                      : "border-border bg-background hover:bg-muted/40",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground leading-snug">
                      {opt.title}
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-4 rounded-full border shrink-0 mt-0.5 flex items-center justify-center transition-colors duration-150",
                        active ? "border-foreground" : "border-muted-foreground/50",
                      )}
                    >
                      {active ? (
                        <span className="size-2 rounded-full bg-foreground motion-icon-pop" />
                      ) : null}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>

          <Collapse open={exportMode === "modeAAppend"}>
            <div className="space-y-3 pt-3 border-t border-border">
              {isCrossMonthMaster ? (
                <Alert variant="warning">
                  <AlertCircle strokeWidth={1.75} aria-hidden="true" />
                  <AlertTitle>Chuyển sang tháng mới (THÁNG {recMonth})</AlertTitle>
                  <AlertDescription>
                    Tồn đầu đang lấy từ{" "}
                    <strong>{masterSheetName}</strong>, nhưng ngày cần xuất
                    thuộc <strong>THÁNG {recMonth}</strong>. Khi xuất, hệ thống
                    sẽ ghi vào trang <strong>THÁNG {recMonth}</strong> (không
                    ghi vào {masterSheetName}).
                  </AlertDescription>
                </Alert>
              ) : null}
              <div className="space-y-1.5">
                <label
                  htmlFor="export-source-workbook"
                  className="text-xs font-medium text-foreground"
                >
                  File Excel tổng tháng gốc
                </label>
                <div className="flex gap-2">
                  <Input
                    id="export-source-workbook"
                    value={effectiveSourcePath}
                    readOnly
                    placeholder="Chọn file Excel tổng tháng…"
                    className="bg-background font-mono text-xs"
                  />
                  <Button
                    variant="outline"
                    className="shrink-0"
                    onClick={() => void handlePickSourceWorkbook()}
                  >
                    <FolderOpen strokeWidth={1.75} aria-hidden="true" />
                    Chọn
                  </Button>
                </div>
                {customSourceSheets.length > 0 ? (
                  <div className="space-y-1 pt-1">
                    <label
                      htmlFor="export-target-sheet"
                      className="text-[11px] font-medium text-muted-foreground"
                    >
                      Trang tháng cần ghi
                    </label>
                    <Select
                      value={customSourceSheet}
                      onValueChange={setCustomSourceSheet}
                    >
                      <SelectTrigger
                        id="export-target-sheet"
                        size="sm"
                        className="w-full bg-background"
                      >
                        <SelectValue placeholder="Chọn trang tháng…" />
                      </SelectTrigger>
                      <SelectContent>
                        {customSourceSheets.map((s) => (
                          <SelectItem key={s} value={s} className="text-xs">
                            {s}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : effectiveSourcePath ? (
                  <p className="text-[11px] text-muted-foreground">
                    Trang ghi:{" "}
                    <strong className="text-foreground">
                      {effectiveSourceSheet ?? "tự nhận diện"}
                    </strong>{" "}
                    · {getFileName(effectiveSourcePath)}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-foreground">
                  Nếu ngày{" "}
                  <span className="font-mono tabular-nums">
                    {formatDateVn(reconcileDate)}
                  </span>{" "}
                  đã có trong file tháng
                </div>
                <div
                  ref={policyTrackRef}
                  role="radiogroup"
                  aria-label="Cách xử lý khi ngày đã có trong file tháng"
                  className="relative inline-flex items-center gap-0.5 p-0.5 rounded-md border border-border bg-muted"
                >
                  <span
                    aria-hidden="true"
                    style={policyPillStyle}
                    className="absolute top-0 left-0 rounded-[5px] bg-card border border-border pointer-events-none"
                  />
                  <button
                    type="button"
                    role="radio"
                    data-indicator-active={
                      existingDatePolicy === "overwrite" ? "true" : undefined
                    }
                    aria-checked={existingDatePolicy === "overwrite"}
                    onClick={() => setExistingDatePolicy("overwrite")}
                    className={cn(
                      "relative z-10 px-2.5 py-1 rounded-[5px] text-xs font-medium transition-colors duration-[120ms] ease-[var(--ease-out)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
                      existingDatePolicy === "overwrite"
                        ? "text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Ghi đè ngày cũ
                  </button>
                  <button
                    type="button"
                    role="radio"
                    data-indicator-active={
                      existingDatePolicy === "appendNew" ? "true" : undefined
                    }
                    aria-checked={existingDatePolicy === "appendNew"}
                    onClick={() => setExistingDatePolicy("appendNew")}
                    className={cn(
                      "relative z-10 px-2.5 py-1 rounded-[5px] text-xs font-medium transition-colors duration-[120ms] ease-[var(--ease-out)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
                      existingDatePolicy === "appendNew"
                        ? "text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Thêm cột ngày mới
                  </button>
                </div>
              </div>

              <label className="flex items-start gap-2 text-xs text-muted-foreground">
                <Checkbox
                  checked={allowOverwriteSource}
                  onCheckedChange={(v) => setAllowOverwriteSource(Boolean(v))}
                  className="mt-0.5"
                />
                <span className="leading-relaxed">
                  Cho phép ghi đè trực tiếp lên file gốc (mặc định nên xuất bản
                  sao mới để an toàn).
                </span>
              </label>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setAdvancedOpen((v) => !v)}
                  aria-expanded={advancedOpen}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors"
                >
                  <ChevronDown
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className={cn(
                      "size-3 transition-transform duration-150",
                      advancedOpen && "rotate-180",
                    )}
                  />
                  Tùy chọn nâng cao
                </button>
                <Collapse open={advancedOpen}>
                  <div className="mt-2 rounded-md border border-border bg-muted/35 p-2.5">
                    <label className="flex items-start gap-2 text-xs text-muted-foreground cursor-pointer">
                      <Checkbox
                        checked={includeKitchenLossInMonthlyExport}
                        onCheckedChange={(v) =>
                          setExportConfig({
                            includeKitchenLossInMonthlyExport: Boolean(v),
                          })
                        }
                        className="mt-0.5"
                      />
                      <span className="leading-relaxed flex items-start gap-1.5">
                        <span>
                          Cột Tổng xuất tháng (G) gộp cả Hủy bếp (theo mẫu cũ
                          T11)
                        </span>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Info
                              strokeWidth={1.75}
                              aria-hidden="true"
                              className="size-3.5 shrink-0 mt-0.5 text-muted-foreground"
                            />
                          </TooltipTrigger>
                          <TooltipContent className="max-w-xs text-[11px]">
                            Mặc định tắt để cột lệch tháng (I) chỉ phản ánh lệch
                            thật tại cửa hàng. Bật nếu muốn cột G = Xuất hủy cửa
                            hàng + Tổng Hủy bếp tháng như mẫu Tháng 11.
                          </TooltipContent>
                        </Tooltip>
                      </span>
                    </label>
                  </div>
                </Collapse>
              </div>
            </div>
          </Collapse>

          <div className="pt-3 border-t border-border space-y-3">
            <label className="flex items-start gap-2 text-xs text-muted-foreground">
              <Checkbox
                checked={writeNoteLech}
                onCheckedChange={(v) => setWriteNoteLech(Boolean(v))}
                className="mt-0.5"
              />
              <span className="leading-relaxed">
                Ghi{" "}
                <strong className="text-foreground font-mono tabular-nums">
                  {discrepancyLogs.length}
                </strong>{" "}
                dòng chênh lệch vào trang{" "}
                <strong className="text-foreground">NOTE LỆCH</strong>, tự cập
                nhật nếu ngày này đã ghi trước đó.
              </span>
            </label>

            <div className="space-y-1.5">
              <label
                htmlFor="export-output-path"
                className="text-xs font-medium text-foreground"
              >
                Đường dẫn file xuất
              </label>
              <div className="flex gap-2">
                <Input
                  id="export-output-path"
                  value={outputPath}
                  onChange={(e) => setOutputPath(e.target.value)}
                  placeholder="Bấm “Chọn nơi lưu…” để chọn đường dẫn .xlsx"
                  autoComplete="off"
                  spellCheck={false}
                  className="bg-background font-mono text-xs"
                />
                <Button
                  variant="outline"
                  className="shrink-0"
                  onClick={() => void handleChooseOutput()}
                >
                  <FolderOpen strokeWidth={1.75} aria-hidden="true" />
                  Chọn nơi lưu…
                </Button>
              </div>
            </div>
          </div>
        </section>

        {/* Right: Write Preview Summary */}
        <aside
          aria-label="Xem trước dữ liệu sẽ ghi"
          className="lg:col-span-5 rounded-lg border border-border bg-card overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-border bg-sidebar">
            <h2 className="text-xs font-semibold text-foreground">
              Xem trước dữ liệu sẽ ghi
            </h2>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Kiểm tra lại trước khi lưu vào lịch sử và xuất file Excel.
            </p>
          </div>
          <dl className="divide-y divide-border text-xs">
            {previewRows.map((item) => (
              <div
                key={item.label}
                className="px-4 py-2 flex items-center justify-between gap-3"
              >
                <dt className="text-muted-foreground">{item.label}</dt>
                <dd
                  className={cn(
                    "text-right text-foreground font-medium truncate",
                    item.mono && "font-mono tabular-nums",
                  )}
                >
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>

          <div className="px-4 py-3 border-t border-border bg-sidebar flex items-center justify-between gap-2">
            <Button variant="outline" onClick={() => setStep(2)}>
              <ArrowLeft strokeWidth={1.75} aria-hidden="true" />
              Quay lại
            </Button>
            <Button
              size="lg"
              disabled={isExporting}
              onClick={() => void handleFinalize()}
              className="min-w-44"
            >
              {isExporting ? (
                <Loader2
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="animate-spin"
                />
              ) : (
                <Save strokeWidth={1.75} aria-hidden="true" />
              )}
              Lưu &amp; Xuất Excel
            </Button>
          </div>
        </aside>
      </div>
    </div>
  );
}
