import { useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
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
import {
  extractErrorMessage,
  formatDateVn,
  getFileName,
} from "@/lib/format";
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
          <AlertDescription className="w-full space-y-2 mt-1">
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
              <div className="rounded bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-xs text-amber-900">
                {lastExportResult.warnings.join(" · ")}
              </div>
            ) : null}
            <div className="flex items-center gap-2 pt-1">
              <Button
                size="sm"
                variant="outline"
                className="bg-white"
                onClick={() =>
                  void api.revealInExplorer(lastExportResult.outputPath)
                }
              >
                <FolderOpen />
                Mở thư mục chứa file
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}

      {/* Summary Snapshot */}
      <Card className="py-4 gap-3">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="text-sm">
            Tổng kết phiên ngày {formatDateVn(reconcileDate)}
          </CardTitle>
          <CardDescription className="text-xs">
            Kiểm tra lại trước khi chốt phiên vào SQLite và xuất file Excel.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 flex flex-wrap gap-2">
          <Badge variant="secondary" className="tabular-nums">
            Tổng SKU: {summary.totalItems}
          </Badge>
          <Badge className="bg-emerald-600 text-white tabular-nums">
            Khớp: {summary.matchedCount}
          </Badge>
          <Badge className="bg-[#FF0000] text-white tabular-nums">
            Thiếu (&gt;0): {summary.missingCount}
          </Badge>
          <Badge className="bg-[#FFFF00] text-slate-950 border border-amber-400 tabular-nums">
            Dư (&lt;0): {summary.surplusCount}
          </Badge>
          <Badge className="bg-[#F4B084] text-slate-950 border border-[#d68149] tabular-nums">
            Sửa tay: {summary.overriddenCount}
          </Badge>
          <Badge variant="outline" className="tabular-nums">
            Log ghi NOTE LỆCH: {discrepancyLogs.length}
          </Badge>
        </CardContent>
      </Card>

      {/* Export Options */}
      <Card className="py-4 gap-4">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="text-sm flex items-center gap-2">
            <FileSpreadsheet className="size-4 text-amber-700" />
            Cấu hình xuất Excel
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setExportMode("modeAAppend")}
              className={cn(
                "text-left rounded-lg border p-3.5 transition-colors space-y-1",
                exportMode === "modeAAppend"
                  ? "border-amber-500 bg-amber-50/60 ring-1 ring-amber-400"
                  : "hover:bg-muted/40",
              )}
            >
              <div className="text-sm font-semibold">
                Chế độ A · Ghi nối vào Excel tổng tháng
              </div>
              <p className="text-xs text-muted-foreground">
                Giữ nguyên toàn bộ sheet cũ, merge, công thức và liên kết ngoài
                của <code>Sheet2</code> (externalLinks).
              </p>
            </button>

            <button
              type="button"
              onClick={() => setExportMode("modeBClean")}
              className={cn(
                "text-left rounded-lg border p-3.5 transition-colors space-y-1",
                exportMode === "modeBClean"
                  ? "border-amber-500 bg-amber-50/60 ring-1 ring-amber-400"
                  : "hover:bg-muted/40",
              )}
            >
              <div className="text-sm font-semibold">
                Chế độ B · Xuất báo cáo ngày sạch
              </div>
              <p className="text-xs text-muted-foreground">
                Tạo file Excel mới gọn nhẹ chỉ gồm kết quả ngày hôm nay và sheet
                log lệch (nếu có).
              </p>
            </button>
          </div>

          {exportMode === "modeAAppend" ? (
            <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
              <div className="space-y-1.5">
                <label className="text-xs font-medium">
                  File Excel tổng tháng gốc
                </label>
                <div className="flex gap-2">
                  <Input
                    value={effectiveSourcePath}
                    readOnly
                    placeholder="Chọn file Excel tổng tháng..."
                    className="bg-white text-xs font-mono"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    onClick={() => void handlePickSourceWorkbook()}
                  >
                    <FolderOpen />
                    Chọn
                  </Button>
                </div>
                {customSourceSheets.length > 0 ? (
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Sheet tháng đích
                    </label>
                    <Select
                      value={customSourceSheet}
                      onValueChange={setCustomSourceSheet}
                    >
                      <SelectTrigger size="sm" className="w-full bg-white text-xs">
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

              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <Checkbox
                  checked={allowOverwriteSource}
                  onCheckedChange={(v) => setAllowOverwriteSource(Boolean(v))}
                />
                <span>
                  Cho phép ghi đè trực tiếp lên file gốc (mặc định nên xuất ra
                  file bản sao mới để an toàn).
                </span>
              </label>
            </div>
          ) : null}

          <label className="flex items-start gap-2 text-xs cursor-pointer">
            <Checkbox
              checked={writeNoteLech}
              onCheckedChange={(v) => setWriteNoteLech(Boolean(v))}
            />
            <span>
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
                className="bg-white text-xs font-mono"
              />
              <Button
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={() => void handleChooseOutput()}
              >
                <FolderOpen />
                Chọn nơi lưu...
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between gap-3">
        <Button variant="outline" onClick={() => setStep(2)}>
          <ArrowLeft />
          Quay lại kiểm tra
        </Button>
        <Button
          size="lg"
          disabled={isExporting}
          onClick={() => void handleFinalize()}
          className="bg-emerald-700 hover:bg-emerald-800 text-white min-w-56"
        >
          {isExporting ? <Loader2 className="animate-spin" /> : <Save />}
          Chốt phiên &amp; Xuất Excel
        </Button>
      </div>
    </div>
  );
}
