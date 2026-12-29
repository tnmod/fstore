import { useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  FileSpreadsheet,
  FolderOpen,
  Loader2,
  Save,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { extractErrorMessage, formatDateVn, getFileName } from "@/lib/format";
import { api, pickExcelFiles, pickSaveExcelPath } from "@/lib/tauri";
import { cn } from "@/lib/utils";
import { useConfigStore } from "@/store/useConfigStore";
import { useReconcileStore } from "@/store/useReconcileStore";
import type {
  DiscrepancyLogInput,
  ExistingDatePolicy,
  ExportMode,
} from "@/types/fstore";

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
  const setStep = useReconcileStore((s) => s.setStep);

  const loadConfig = useConfigStore((s) => s.loadAll);

  const defaultMode: ExportMode = masterWorkbookPath
    ? "modeAAppend"
    : "modeBClean";

  const [exportMode, setExportMode] = useState<ExportMode>(defaultMode);
  const [customSourcePath, setCustomSourcePath] = useState<string>(
    masterWorkbookPath ?? "",
  );
  const [customSourceSheets, setCustomSourceSheets] = useState<string[]>([]);
  const [customSourceSheet, setCustomSourceSheet] = useState<string>(
    masterSheetName ?? "",
  );
  const [existingDatePolicy, setExistingDatePolicy] =
    useState<ExistingDatePolicy>("overwrite");
  const [writeNoteLech, setWriteNoteLech] = useState(true);
  const [allowOverwriteSource, setAllowOverwriteSource] = useState(false);
  const [outputPath, setOutputPath] = useState("");
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!result) return null;

  const { summary } = result;
  const effectiveSourcePath =
    exportMode === "modeAAppend"
      ? customSourcePath || masterWorkbookPath || ""
      : "";
  const effectiveSourceSheet =
    exportMode === "modeAAppend"
      ? customSourceSheet || masterSheetName || null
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
      setError(extractErrorMessage(err));
    }
  };

  const handleFinalize = async () => {
    setError(null);
    if (!outputPath.trim()) {
      setError("Vui lòng chọn nơi lưu file Excel đầu ra trước khi chốt.");
      return;
    }
    if (exportMode === "modeAAppend" && !effectiveSourcePath) {
      setError("Chế độ A cần chọn file Excel tổng tháng gốc để ghi nối.");
      return;
    }

    setIsExporting(true);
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
        },
      });
      setLastExportResult(res);
      await loadConfig();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      {error ? (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>Chốt &amp; xuất Excel thất bại</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {lastExportResult ? (
        <Alert variant="success">
          <CheckCircle2 />
          <AlertTitle>Đã chốt phiên &amp; xuất Excel thành công!</AlertTitle>
          <AlertDescription className="w-full space-y-2.5 mt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div>
                <strong>File đã lưu:</strong>{" "}
                <span className="font-mono break-all">
                  {lastExportResult.outputPath}
                </span>
              </div>
              <div>
                <strong>Sheet / Vùng ghi:</strong> {lastExportResult.sheetName}{" "}
                ({lastExportResult.writtenColRange})
              </div>
              <div>
                <strong>Dòng NOTE LỆCH:</strong>{" "}
                {lastExportResult.noteRowsWritten}
              </div>
              <div>
                <strong>Mã Master mới thêm:</strong>{" "}
                {lastExportResult.newMasterRowsAdded}
              </div>
            </div>
            {lastExportResult.warnings.length > 0 ? (
              <div className="rounded-lg bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 px-3 py-1.5 text-xs text-amber-900 dark:text-amber-200">
                {lastExportResult.warnings.join(" · ")}
              </div>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              className="bg-card"
              onClick={() =>
                void api.revealInExplorer(lastExportResult.outputPath)
              }
            >
              <FolderOpen className="size-3.5" />
              Mở thư mục chứa file
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {/* Summary Snapshot */}
      <Card className="py-4 gap-3">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="text-sm">
            Tổng kết phiên ngày {formatDateVn(reconcileDate)}
          </CardTitle>
          <CardDescription>
            Kiểm tra lại các chỉ số trước khi lưu phiên chốt vào SQLite và xuất
            báo cáo Excel.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 flex flex-wrap gap-2">
          <Badge variant="secondary" className="tabular-nums h-6 px-2.5">
            Tổng SKU: {summary.totalItems}
          </Badge>
          <Badge className="bg-[var(--diff-ok-bg)] text-[var(--diff-ok-fg)] border border-[var(--diff-ok-border)] hover:bg-[var(--diff-ok-bg)] tabular-nums h-6 px-2.5">
            Khớp: {summary.matchedCount}
          </Badge>
          <Badge className="bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)] hover:bg-[var(--diff-missing-bg)] tabular-nums h-6 px-2.5">
            Thiếu (&gt;0): {summary.missingCount}
          </Badge>
          <Badge className="bg-[var(--diff-surplus-bg)] text-[var(--diff-surplus-fg)] border border-[var(--diff-surplus-border)] hover:bg-[var(--diff-surplus-bg)] tabular-nums h-6 px-2.5">
            Dư (&lt;0): {summary.surplusCount}
          </Badge>
          <Badge className="bg-[var(--override-bg)] text-[var(--override-fg)] border border-[var(--override-border)] hover:bg-[var(--override-bg)] tabular-nums h-6 px-2.5">
            Sửa tay: {summary.overriddenCount}
          </Badge>
          <Badge variant="outline" className="tabular-nums h-6 px-2.5">
            Log NOTE LỆCH: {discrepancyLogs.length}
          </Badge>
        </CardContent>
      </Card>

      {/* Export Mode Options */}
      <Card className="py-4 gap-4">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="text-sm flex items-center gap-2">
            <FileSpreadsheet className="size-4 text-brand-gold" />
            Cấu hình xuất Excel
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(
              [
                {
                  id: "modeAAppend" as const,
                  title: "Chế độ A · Ghi nối Excel tổng tháng",
                  desc: "Giữ nguyên sheet cũ, merge, công thức và liên kết ngoài của Sheet2.",
                },
                {
                  id: "modeBClean" as const,
                  title: "Chế độ B · Xuất báo cáo ngày sạch",
                  desc: "Tạo file Excel mới gọn nhẹ gồm bảng đối chiếu ngày và sheet log lệch.",
                },
              ] as const
            ).map((opt) => {
              const active = exportMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setExportMode(opt.id)}
                  className={cn(
                    "relative text-left rounded-xl border p-4 transition-all space-y-1",
                    active
                      ? "border-brand-gold bg-brand-gold-soft/45 dark:bg-brand-gold-soft/25 ring-1 ring-brand-gold/40"
                      : "border-border hover:bg-muted/50",
                  )}
                >
                  {active ? (
                    <span className="absolute top-3 right-3 size-5 rounded-full bg-brand-gold text-white flex items-center justify-center">
                      <Check className="size-3" />
                    </span>
                  ) : null}
                  <div className="text-sm font-semibold pr-7">{opt.title}</div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>

          {exportMode === "modeAAppend" ? (
            <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium">
                  File Excel tổng tháng gốc
                </label>
                <div className="flex gap-2">
                  <Input
                    value={effectiveSourcePath}
                    readOnly
                    placeholder="Chọn file Excel tổng tháng..."
                    className="bg-background text-xs font-mono"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0 h-9"
                    onClick={() => void handlePickSourceWorkbook()}
                  >
                    <FolderOpen className="size-3.5" />
                    Chọn
                  </Button>
                </div>
                {customSourceSheets.length > 0 ? (
                  <div className="space-y-1 pt-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Sheet tháng đích
                    </label>
                    <Select
                      value={customSourceSheet}
                      onValueChange={setCustomSourceSheet}
                    >
                      <SelectTrigger
                        size="sm"
                        className="w-full bg-background text-xs"
                      >
                        <SelectValue placeholder="Chọn sheet tháng..." />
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
                    Sheet ghi:{" "}
                    <strong>{effectiveSourceSheet ?? "tự nhận diện"}</strong> ·{" "}
                    {getFileName(effectiveSourcePath)}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium">
                  Nếu ngày {formatDateVn(reconcileDate)} đã có block trong file
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={
                      existingDatePolicy === "overwrite" ? "default" : "outline"
                    }
                    className="h-8 text-xs"
                    onClick={() => setExistingDatePolicy("overwrite")}
                  >
                    Ghi đè block cũ
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={
                      existingDatePolicy === "appendNew" ? "default" : "outline"
                    }
                    className="h-8 text-xs"
                    onClick={() => setExistingDatePolicy("appendNew")}
                  >
                    Thêm block 6 cột mới
                  </Button>
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-xs">
                <Checkbox
                  checked={allowOverwriteSource}
                  onCheckedChange={(v) => setAllowOverwriteSource(Boolean(v))}
                />
                <span className="leading-relaxed">
                  Cho phép ghi đè trực tiếp lên file gốc (mặc định nên xuất ra
                  file bản sao mới để an toàn).
                </span>
              </label>
            </div>
          ) : null}

          <label className="flex items-start gap-2.5 text-xs">
            <Checkbox
              checked={writeNoteLech}
              onCheckedChange={(v) => setWriteNoteLech(Boolean(v))}
            />
            <span className="leading-relaxed">
              Ghi nối {discrepancyLogs.length} dòng chênh lệch vào sheet{" "}
              <strong>NOTE LỆCH</strong> dạng phẳng (cột A:E) — tự động thay thế
              log cũ cùng ngày nếu xuất lại.
            </span>
          </label>

          <div className="space-y-1.5">
            <label className="text-xs font-medium">Đường dẫn file xuất</label>
            <div className="flex gap-2">
              <Input
                value={outputPath}
                onChange={(e) => setOutputPath(e.target.value)}
                placeholder="Bấm 'Chọn nơi lưu...' để chọn đường dẫn file .xlsx"
                className="bg-background text-xs font-mono"
              />
              <Button
                variant="outline"
                size="sm"
                className="shrink-0 h-9"
                onClick={() => void handleChooseOutput()}
              >
                <FolderOpen className="size-3.5" />
                Chọn nơi lưu...
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between gap-3">
        <Button variant="outline" onClick={() => setStep(2)}>
          <ArrowLeft className="size-4" />
          Quay lại kiểm tra
        </Button>
        <Button
          size="lg"
          disabled={isExporting}
          onClick={() => void handleFinalize()}
          className="bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white min-w-56 font-semibold shadow-xs"
        >
          {isExporting ? <Loader2 className="animate-spin" /> : <Save />}
          Chốt phiên &amp; Xuất Excel
        </Button>
      </div>
    </div>
  );
}
