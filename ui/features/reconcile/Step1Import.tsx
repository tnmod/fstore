import { useEffect, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  FolderOpen,
  Loader2,
  Play,
  Plus,
  Trash2,
  UploadCloud,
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
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  formatDateVn,
  getFileName,
  inputFileTypeLabel,
} from "@/lib/format";
import { pickExcelFiles } from "@/lib/tauri";
import { cn } from "@/lib/utils";
import { useConfigStore } from "@/store/useConfigStore";
import { useReconcileStore } from "@/store/useReconcileStore";
import type { InputFileType } from "@/types/fstore";

export function Step1Import() {
  const [isDragging, setIsDragging] = useState(false);

  const reconcileDate = useReconcileStore((s) => s.reconcileDate);
  const setReconcileDate = useReconcileStore((s) => s.setReconcileDate);
  const sourceMode = useReconcileStore((s) => s.sourceMode);
  const setSourceMode = useReconcileStore((s) => s.setSourceMode);

  const masterWorkbookPath = useReconcileStore((s) => s.masterWorkbookPath);
  const masterPreview = useReconcileStore((s) => s.masterPreview);
  const masterSheetName = useReconcileStore((s) => s.masterSheetName);
  const prevBlockStartCol = useReconcileStore((s) => s.prevBlockStartCol);
  const setMasterSheet = useReconcileStore((s) => s.setMasterSheet);
  const setPrevBlockStartCol = useReconcileStore((s) => s.setPrevBlockStartCol);

  const nhapPaths = useReconcileStore((s) => s.nhapPaths);
  const salesPath = useReconcileStore((s) => s.salesPath);
  const salesSheetName = useReconcileStore((s) => s.salesSheetName);
  const setSalesSheetName = useReconcileStore((s) => s.setSalesSheetName);
  const xuatPaths = useReconcileStore((s) => s.xuatPaths);
  const kiemkePath = useReconcileStore((s) => s.kiemkePath);

  const inspectedFiles = useReconcileStore((s) => s.inspectedFiles);
  const unclassifiedFiles = useReconcileStore((s) => s.unclassifiedFiles);

  const ingestFiles = useReconcileStore((s) => s.ingestFiles);
  const assignUnclassifiedFile = useReconcileStore(
    (s) => s.assignUnclassifiedFile,
  );
  const removeUnclassifiedFile = useReconcileStore(
    (s) => s.removeUnclassifiedFile,
  );
  const removeInputFile = useReconcileStore((s) => s.removeInputFile);
  const runReconciliation = useReconcileStore((s) => s.runReconciliation);
  const isLoading = useReconcileStore((s) => s.isLoading);
  const error = useReconcileStore((s) => s.error);
  const setError = useReconcileStore((s) => s.setError);

  const masterItemsCount = useConfigStore((s) => s.masterItems.length);

  // Tauri native drag-and-drop listener for unified multi-file drop zone
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;

    (async () => {
      try {
        const webview = getCurrentWebview();
        unlisten = await webview.onDragDropEvent((event) => {
          if (!active) return;
          if (event.payload.type === "over") {
            setIsDragging(true);
          } else if (event.payload.type === "leave") {
            setIsDragging(false);
          } else if (event.payload.type === "drop") {
            setIsDragging(false);
            const excelPaths = event.payload.paths.filter((p) =>
              /\.(xlsx|xlsm|xls)$/i.test(p),
            );
            if (excelPaths.length > 0) {
              void ingestFiles(excelPaths, null);
            } else {
              setError(
                "Vui lòng thả các file Excel (.xlsx, .xlsm, .xls) để hệ thống tự phân loại.",
              );
            }
          }
        });
      } catch {
        // Running outside Tauri webview (browser dev mode)
      }
    })();

    return () => {
      active = false;
      unlisten?.();
    };
  }, [ingestFiles, setError]);

  const handleDropZonePick = async () => {
    const paths = await pickExcelFiles(true);
    if (paths.length > 0) await ingestFiles(paths, null);
  };

  const handleSlotPick = async (type: InputFileType, multiple = false) => {
    const paths = await pickExcelFiles(multiple);
    if (paths.length > 0) await ingestFiles(paths, type);
  };

  const dateMismatch = (path?: string | null) => {
    if (!path) return null;
    const d = inspectedFiles[path]?.detectedDate;
    if (d && d !== reconcileDate) return d;
    return null;
  };

  const hasAnyDailyFile =
    nhapPaths.length > 0 ||
    Boolean(salesPath) ||
    xuatPaths.length > 0 ||
    Boolean(kiemkePath);

  const canRun =
    !isLoading &&
    hasAnyDailyFile &&
    (sourceMode === "sqlite"
      ? masterItemsCount > 0
      : Boolean(masterWorkbookPath && masterSheetName && prevBlockStartCol));

  const salesMeta = salesPath ? inspectedFiles[salesPath] : undefined;

  return (
    <div className="space-y-4 max-w-6xl mx-auto">
      {error ? (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>Không thể xử lý file</AlertTitle>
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

      {/* Unified Multi-File Drag-and-Drop Zone */}
      <div
        className={cn(
          "rounded-xl border-2 border-dashed p-5 transition-all flex flex-col sm:flex-row items-center justify-between gap-4",
          isDragging
            ? "border-amber-500 bg-amber-50 ring-4 ring-amber-200/60"
            : "border-slate-300 bg-card hover:border-amber-400",
        )}
      >
        <div className="flex items-center gap-4">
          <div
            className={cn(
              "size-12 rounded-xl flex items-center justify-center shrink-0",
              isDragging
                ? "bg-amber-500 text-white"
                : "bg-amber-100 text-amber-800",
            )}
          >
            <UploadCloud className="size-6" />
          </div>
          <div>
            <div className="font-semibold text-sm">
              Kéo thả tất cả file báo cáo ngày vào đây
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Hệ thống tự động đọc tiêu đề và phân loại vào 5 ô: Master tổng
              tháng, Nhập kho, Bán hàng POS, Xuất hủy, Kiểm kê. Vẫn có thể chỉnh
              từng ô bên dưới.
            </p>
          </div>
        </div>

        <Button
          variant="default"
          onClick={handleDropZonePick}
          disabled={isLoading}
          className="shrink-0 bg-slate-900 hover:bg-slate-800"
        >
          {isLoading ? (
            <Loader2 className="animate-spin" />
          ) : (
            <FolderOpen />
          )}
          Chọn nhiều file...
        </Button>
      </div>

      {/* Unclassified files reassignment strip */}
      {unclassifiedFiles.length > 0 ? (
        <Alert variant="warning">
          <AlertTriangle />
          <AlertTitle>
            Có {unclassifiedFiles.length} file chưa tự nhận diện được loại
          </AlertTitle>
          <AlertDescription className="w-full space-y-2 mt-1">
            {unclassifiedFiles.map((f) => (
              <div
                key={f.path}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-white px-3 py-2 w-full"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-900 truncate">
                    {f.fileName}
                  </div>
                  {f.warning ? (
                    <div className="text-[11px] text-amber-800">
                      {f.warning}
                    </div>
                  ) : null}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Select
                    onValueChange={(val) =>
                      void assignUnclassifiedFile(f.path, val as InputFileType)
                    }
                  >
                    <SelectTrigger size="sm" className="w-52 bg-white">
                      <SelectValue placeholder="Gán vào ô..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="masterWorkbook">
                        {inputFileTypeLabel("masterWorkbook")}
                      </SelectItem>
                      <SelectItem value="nhapKho">
                        {inputFileTypeLabel("nhapKho")}
                      </SelectItem>
                      <SelectItem value="salesPos">
                        {inputFileTypeLabel("salesPos")}
                      </SelectItem>
                      <SelectItem value="xuatHuy">
                        {inputFileTypeLabel("xuatHuy")}
                      </SelectItem>
                      <SelectItem value="kiemKe">
                        {inputFileTypeLabel("kiemKe")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 text-slate-500"
                    onClick={() => removeUnclassifiedFile(f.path)}
                    title="Bỏ file này"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </AlertDescription>
        </Alert>
      ) : null}

      {/* Reconcile Date & Source Mode Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="lg:col-span-4 py-4 gap-3">
          <CardHeader className="px-4 pb-0">
            <CardTitle className="text-sm flex items-center gap-2">
              <CalendarDays className="size-4 text-amber-700" />
              Ngày đối chiếu
            </CardTitle>
            <CardDescription className="text-xs">
              Tự điền theo ngày nhận diện từ file báo cáo.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 space-y-3">
            <Input
              type="date"
              value={reconcileDate}
              onChange={(e) => setReconcileDate(e.target.value)}
              className="tabular-nums font-medium"
            />
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-muted-foreground">
                Nguồn Tồn trước &amp; Danh mục Master
              </div>
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-muted rounded-lg">
                <button
                  type="button"
                  onClick={() => setSourceMode("excel")}
                  className={cn(
                    "px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center justify-center gap-1.5",
                    sourceMode === "excel"
                      ? "bg-background shadow-xs text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <FileSpreadsheet className="size-3.5" />
                  Excel tháng
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode("sqlite")}
                  className={cn(
                    "px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center justify-center gap-1.5",
                    sourceMode === "sqlite"
                      ? "bg-background shadow-xs text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Database className="size-3.5" />
                  SQLite liên tiếp
                </button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Slot 1: Master Workbook / SQLite Source */}
        <Card className="lg:col-span-8 py-4 gap-3">
          <CardHeader className="px-4 pb-0 flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle className="text-sm flex items-center gap-2">
                <span className="size-5 rounded-full bg-slate-900 text-white text-[11px] flex items-center justify-center font-semibold">
                  1
                </span>
                {sourceMode === "excel"
                  ? "File Excel tổng tháng (Master & Tồn hôm trước)"
                  : "Nguồn dữ liệu nối tiếp từ SQLite"}
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                {sourceMode === "excel"
                  ? "Ưu tiên đọc ngày block từ Dòng 2 (cột thứ 2 của mỗi block 6 cột)."
                  : "Tự động lấy Tồn cuối ngày của phiên đã chốt gần nhất trước ngày đối chiếu."}
              </CardDescription>
            </div>
            {sourceMode === "excel" ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void handleSlotPick("masterWorkbook", false)}
                >
                  <FolderOpen />
                  {masterWorkbookPath ? "Đổi file" : "Chọn file"}
                </Button>
                {masterWorkbookPath ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8 text-muted-foreground"
                    onClick={() => removeInputFile("master")}
                    title="Gỡ file Master"
                  >
                    <Trash2 className="size-4" />
                  </Button>
                ) : null}
              </div>
            ) : null}
          </CardHeader>

          <CardContent className="px-4 space-y-3">
            {sourceMode === "excel" ? (
              masterWorkbookPath && masterPreview ? (
                <>
                  <div className="flex items-center justify-between gap-2 rounded-lg border bg-emerald-50/60 border-emerald-200 px-3 py-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="size-4 text-emerald-700 shrink-0" />
                      <span className="text-xs font-medium truncate">
                        {getFileName(masterWorkbookPath)}
                      </span>
                    </div>
                    <Badge variant="secondary" className="tabular-nums shrink-0">
                      {masterPreview.masterItemCount} sản phẩm
                    </Badge>
                  </div>

                  {inspectedFiles[masterWorkbookPath]?.warning ? (
                    <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                      {inspectedFiles[masterWorkbookPath].warning}
                    </div>
                  ) : null}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-muted-foreground">
                        Sheet tháng nguồn
                      </label>
                      <Select
                        value={masterSheetName ?? masterPreview.selectedSheet}
                        onValueChange={(v) => void setMasterSheet(v)}
                      >
                        <SelectTrigger className="w-full bg-white">
                          <SelectValue placeholder="Chọn sheet..." />
                        </SelectTrigger>
                        <SelectContent>
                          {masterPreview.sheets.map((sh) => (
                            <SelectItem key={sh} value={sh}>
                              {sh}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-medium text-muted-foreground">
                        Block lấy Tồn cuối (làm Tồn trước)
                      </label>
                      <Select
                        value={prevBlockStartCol ? String(prevBlockStartCol) : ""}
                        onValueChange={(v) => setPrevBlockStartCol(Number(v))}
                      >
                        <SelectTrigger className="w-full bg-white tabular-nums">
                          <SelectValue placeholder="Chọn block ngày..." />
                        </SelectTrigger>
                        <SelectContent className="max-h-64">
                          {[...masterPreview.dayBlocks]
                            .reverse()
                            .map((blk) => (
                              <SelectItem
                                key={blk.startCol}
                                value={String(blk.startCol)}
                              >
                                {blk.isDuplicateDate ? "⚠️ " : ""}
                                {blk.label}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {masterPreview.trailingNoteColumns.length > 0 ? (
                    <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                      Phát hiện cột ghi chú cuối bảng (
                      <strong>
                        {masterPreview.trailingNoteColumns.join(", ")}
                      </strong>
                      ). Khi xuất Chế độ A, phần mềm sẽ bảo toàn nguyên vẹn cột
                      này.
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="rounded-lg border border-dashed bg-muted/30 px-4 py-6 text-center text-xs text-muted-foreground">
                  Chưa chọn file Excel tổng tháng (ví dụ:{" "}
                  <code>PHIẾU CHÊNH LỆCH SP BÁN.xlsx</code>).
                </div>
              )
            ) : (
              <div className="rounded-lg border bg-muted/30 px-4 py-3 text-xs space-y-1">
                <div className="font-medium text-foreground">
                  Danh mục Master trong SQLite hiện có:{" "}
                  <span className="tabular-nums text-amber-800 font-semibold">
                    {masterItemsCount}
                  </span>{" "}
                  sản phẩm
                </div>
                {masterItemsCount === 0 ? (
                  <p className="text-red-700">
                    SQLite chưa có Master List. Hãy chạy 1 lần ở chế độ{" "}
                    <strong>Excel tháng</strong> (hoặc vào mục Danh mục &amp;
                    Quy tắc SKU để đồng bộ từ file Excel).
                  </p>
                ) : (
                  <p className="text-muted-foreground">
                    Nếu phiên chốt trước đó cách hơn 1 ngày, Bước 2 sẽ hiện cảnh
                    báo kiểm tra ngày nguồn.
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 4 Daily Input Slots */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Slot 2: Nhập kho (multi-file) */}
        <Card className="py-4 gap-3">
          <CardHeader className="px-4 pb-0 flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle className="text-sm flex items-center gap-2">
                <span className="size-5 rounded-full bg-blue-700 text-white text-[11px] flex items-center justify-center font-semibold">
                  2
                </span>
                Nhập kho (hỗ trợ nhiều file)
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                BAO_CAO_TONG_HOP_NHAP_KHO... — Tự động cộng dồn theo mã hàng.
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleSlotPick("nhapKho", true)}
            >
              <Plus />
              Thêm file
            </Button>
          </CardHeader>
          <CardContent className="px-4 space-y-2">
            {nhapPaths.length === 0 ? (
              <div className="rounded-md border border-dashed py-3.5 text-center text-xs text-muted-foreground">
                Chưa có file nhập kho (bỏ trống sẽ tính = 0)
              </div>
            ) : (
              nhapPaths.map((p) => {
                const meta = inspectedFiles[p];
                const mismatch = dateMismatch(p);
                return (
                  <div
                    key={p}
                    className="rounded-md border bg-blue-50/40 border-blue-200 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">
                        {getFileName(p)}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-muted-foreground">
                        {meta ? (
                          <span className="tabular-nums">
                            {meta.rowCount} dòng
                          </span>
                        ) : null}
                        {meta?.detectedDate ? (
                          <Badge
                            variant={mismatch ? "destructive" : "outline"}
                            className="h-4 px-1 text-[10px] tabular-nums"
                          >
                            {mismatch
                              ? `Lệch ngày: ${formatDateVn(mismatch)}`
                              : formatDateVn(meta.detectedDate)}
                          </Badge>
                        ) : null}
                      </div>
                      {meta?.warning ? (
                        <div className="text-[11px] text-amber-800 mt-0.5">
                          {meta.warning}
                        </div>
                      ) : null}
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 shrink-0"
                      onClick={() => removeInputFile("nhap", p)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Slot 3: Bán hàng POS */}
        <Card className="py-4 gap-3">
          <CardHeader className="px-4 pb-0 flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle className="text-sm flex items-center gap-2">
                <span className="size-5 rounded-full bg-emerald-700 text-white text-[11px] flex items-center justify-center font-semibold">
                  3
                </span>
                Bán hàng POS
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                accounting_general_item — Tự nhận diện cột Giá bán (K/L) và
                gộp cả dòng 0₫.
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleSlotPick("salesPos", false)}
            >
              <FolderOpen />
              {salesPath ? "Đổi" : "Chọn"}
            </Button>
          </CardHeader>
          <CardContent className="px-4 space-y-2">
            {!salesPath ? (
              <div className="rounded-md border border-dashed py-3.5 text-center text-xs text-muted-foreground">
                Chưa có file bán hàng POS
              </div>
            ) : (
              <div className="rounded-md border bg-emerald-50/40 border-emerald-200 px-3 py-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">
                      {getFileName(salesPath)}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-muted-foreground">
                      {salesMeta ? (
                        <span className="tabular-nums">
                          {salesMeta.rowCount} dòng
                        </span>
                      ) : null}
                      {salesMeta?.detectedDate ? (
                        <Badge
                          variant={
                            dateMismatch(salesPath) ? "destructive" : "outline"
                          }
                          className="h-4 px-1 text-[10px] tabular-nums"
                        >
                          {dateMismatch(salesPath)
                            ? `Lệch ngày: ${formatDateVn(dateMismatch(salesPath))}`
                            : formatDateVn(salesMeta.detectedDate)}
                        </Badge>
                      ) : null}
                    </div>
                    {salesMeta?.warning ? (
                      <div className="text-[11px] text-amber-800 mt-0.5">
                        {salesMeta.warning}
                      </div>
                    ) : null}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 shrink-0"
                    onClick={() => removeInputFile("sales")}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>

                {salesMeta && salesMeta.sheets.length > 1 ? (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-muted-foreground shrink-0">
                      Sheet:
                    </span>
                    <Select
                      value={salesSheetName ?? salesMeta.selectedSheet ?? ""}
                      onValueChange={setSalesSheetName}
                    >
                      <SelectTrigger size="sm" className="h-7 bg-white text-xs flex-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {salesMeta.sheets.map((s) => (
                          <SelectItem key={s} value={s} className="text-xs">
                            {s}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Slot 4: Xuất hủy / Xuất kho (multi-file) */}
        <Card className="py-4 gap-3">
          <CardHeader className="px-4 pb-0 flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle className="text-sm flex items-center gap-2">
                <span className="size-5 rounded-full bg-orange-700 text-white text-[11px] flex items-center justify-center font-semibold">
                  4
                </span>
                Xuất hủy / Xuất kho (hỗ trợ nhiều file)
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                BAO_CAO_TONG_HOP_XUAT_KHO... — Tự động bắt cảnh báo số lượng
                BOM bất thường.
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleSlotPick("xuatHuy", true)}
            >
              <Plus />
              Thêm file
            </Button>
          </CardHeader>
          <CardContent className="px-4 space-y-2">
            {xuatPaths.length === 0 ? (
              <div className="rounded-md border border-dashed py-3.5 text-center text-xs text-muted-foreground">
                Chưa có file xuất hủy (bỏ trống sẽ tính = 0)
              </div>
            ) : (
              xuatPaths.map((p) => {
                const meta = inspectedFiles[p];
                const mismatch = dateMismatch(p);
                return (
                  <div
                    key={p}
                    className="rounded-md border bg-orange-50/40 border-orange-200 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">
                        {getFileName(p)}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-muted-foreground">
                        {meta ? (
                          <span className="tabular-nums">
                            {meta.rowCount} dòng
                          </span>
                        ) : null}
                        {meta?.detectedDate ? (
                          <Badge
                            variant={mismatch ? "destructive" : "outline"}
                            className="h-4 px-1 text-[10px] tabular-nums"
                          >
                            {mismatch
                              ? `Lệch ngày: ${formatDateVn(mismatch)}`
                              : formatDateVn(meta.detectedDate)}
                          </Badge>
                        ) : null}
                      </div>
                      {meta?.warning ? (
                        <div className="text-[11px] text-amber-800 mt-0.5">
                          {meta.warning}
                        </div>
                      ) : null}
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 shrink-0"
                      onClick={() => removeInputFile("xuat", p)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Slot 5: Kiểm kê cuối ngày */}
        <Card className="py-4 gap-3">
          <CardHeader className="px-4 pb-0 flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle className="text-sm flex items-center gap-2">
                <span className="size-5 rounded-full bg-purple-700 text-white text-[11px] flex items-center justify-center font-semibold">
                  5
                </span>
                Kiểm kê cuối ngày
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                FILE_NHAP_MAU_KIEM_KE_DAILY — Tự quét mã mới và dòng trùng.
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleSlotPick("kiemKe", false)}
            >
              <FolderOpen />
              {kiemkePath ? "Đổi" : "Chọn"}
            </Button>
          </CardHeader>
          <CardContent className="px-4 space-y-2">
            {!kiemkePath ? (
              <div className="rounded-md border border-dashed py-3.5 text-center text-xs text-muted-foreground">
                Chưa có file kiểm kê cuối ngày
              </div>
            ) : (
              <div className="rounded-md border bg-purple-50/40 border-purple-200 px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-medium truncate">
                    {getFileName(kiemkePath)}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-muted-foreground">
                    {inspectedFiles[kiemkePath] ? (
                      <span className="tabular-nums">
                        {inspectedFiles[kiemkePath].rowCount} dòng
                      </span>
                    ) : null}
                    {inspectedFiles[kiemkePath]?.detectedDate ? (
                      <Badge
                        variant={
                          dateMismatch(kiemkePath) ? "destructive" : "outline"
                        }
                        className="h-4 px-1 text-[10px] tabular-nums"
                      >
                        {dateMismatch(kiemkePath)
                          ? `Lệch ngày: ${formatDateVn(dateMismatch(kiemkePath))}`
                          : formatDateVn(
                              inspectedFiles[kiemkePath].detectedDate,
                            )}
                      </Badge>
                    ) : null}
                  </div>
                  {inspectedFiles[kiemkePath]?.warning ? (
                    <div className="text-[11px] text-amber-800 mt-0.5">
                      {inspectedFiles[kiemkePath].warning}
                    </div>
                  ) : null}
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 shrink-0"
                  onClick={() => removeInputFile("kiemke")}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Run Action Footer */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 rounded-xl border bg-card px-5 py-3.5">
        <div className="text-xs text-muted-foreground">
          {canRun ? (
            <span className="text-emerald-700 font-medium">
              Sẵn sàng đối chiếu cho ngày {formatDateVn(reconcileDate)}.
            </span>
          ) : (
            <span>
              Vui lòng chọn ít nhất 1 file báo cáo ngày và nguồn Master (
              {sourceMode === "excel"
                ? "file Excel tổng tháng + block ngày"
                : "SQLite đã có Master List"}
              ).
            </span>
          )}
        </div>
        <Button
          size="lg"
          disabled={!canRun}
          onClick={() => void runReconciliation()}
          className="bg-amber-600 hover:bg-amber-700 text-white min-w-48"
        >
          {isLoading ? (
            <Loader2 className="animate-spin" />
          ) : (
            <Play />
          )}
          Chạy đối chiếu
        </Button>
      </div>
    </div>
  );
}
