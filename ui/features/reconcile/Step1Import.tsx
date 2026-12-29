import { useEffect, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Database,
  FileSpreadsheet,
  FolderOpen,
  Loader2,
  PackageCheck,
  PackagePlus,
  Play,
  Plus,
  ReceiptText,
  Sparkles,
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
import { SAMPLE_DEMO_PATHS } from "@/lib/devPreviewMock";
import { formatDateVn, getFileName, inputFileTypeLabel } from "@/lib/format";
import { isTauriRuntime, pickExcelFiles } from "@/lib/tauri";
import { cn } from "@/lib/utils";
import { useConfigStore } from "@/store/useConfigStore";
import { useReconcileStore } from "@/store/useReconcileStore";
import type { InputFileType } from "@/types/fstore";

const AUTO_DETECT_CHIPS = [
  "Master tháng",
  "Nhập kho",
  "Bán POS",
  "Xuất hủy",
  "Kiểm kê",
];

export function Step1Import() {
  const [isDragging, setIsDragging] = useState(false);
  const showDemoButton = import.meta.env.DEV && !isTauriRuntime();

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
        // Browser dev mode without Tauri runtime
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

  const handleLoadDemo = async () => {
    await ingestFiles(SAMPLE_DEMO_PATHS, null);
    useReconcileStore.setState({
      overrides: {
        VN102416: {
          nhap: 4,
          closingStock: 3,
          reason: "Lỗi BOM xuất kho 48,000 — nhập lại theo phiếu thực tế",
        },
      },
    });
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

  const loadedCount =
    (sourceMode === "sqlite"
      ? masterItemsCount > 0
        ? 1
        : 0
      : masterWorkbookPath
        ? 1
        : 0) +
    (nhapPaths.length > 0 ? 1 : 0) +
    (salesPath ? 1 : 0) +
    (xuatPaths.length > 0 ? 1 : 0) +
    (kiemkePath ? 1 : 0);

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

      {/* Unified Multi-File Drop Zone Hero */}
      <div
        className={cn(
          "rounded-2xl border-2 border-dashed p-4 transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-card shadow-xs",
          isDragging
            ? "border-brand-gold bg-brand-gold-soft/60 ring-4 ring-brand-gold/20"
            : "border-border hover:border-brand-gold/60",
        )}
      >
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <div
            className={cn(
              "size-11 rounded-xl flex items-center justify-center shrink-0 transition-colors border",
              isDragging
                ? "bg-brand-gold text-white border-brand-gold"
                : "bg-brand-gold-soft text-brand-gold border-brand-gold/25",
            )}
          >
            <UploadCloud className="size-5.5" />
          </div>
          <div className="space-y-1 min-w-0">
            <div className="font-semibold text-sm tracking-tight">
              Kéo thả tất cả file báo cáo ngày vào đây
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Tự động đọc tiêu đề và xếp đúng vào 5 ô bên dưới.
            </p>
            <div className="flex flex-wrap gap-1 pt-0.5">
              {AUTO_DETECT_CHIPS.map((label) => (
                <span
                  key={label}
                  className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground border border-border/60 whitespace-nowrap"
                >
                  {label}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {showDemoButton ? (
            <Button
              variant="outline"
              onClick={() => void handleLoadDemo()}
              disabled={isLoading}
              className="border-brand-gold/40 text-brand-gold-foreground hover:bg-brand-gold-soft/60"
            >
              <Sparkles className="size-4 text-brand-gold" />
              Nạp dữ liệu mẫu 28/12
            </Button>
          ) : null}
          <Button
            onClick={() => void handleDropZonePick()}
            disabled={isLoading}
          >
            {isLoading ? (
              <Loader2 className="animate-spin" />
            ) : (
              <FolderOpen />
            )}
            Chọn nhiều file...
          </Button>
        </div>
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
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300/70 dark:border-amber-800/60 bg-card px-3 py-2 w-full"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-foreground truncate">
                    {f.fileName}
                  </div>
                  {f.warning ? (
                    <div className="text-[11px] text-amber-700 dark:text-amber-300">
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
                    <SelectTrigger size="sm" className="w-52 bg-background">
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
                    className="size-7 text-muted-foreground hover:text-destructive"
                    onClick={() => removeUnclassifiedFile(f.path)}
                    aria-label="Bỏ file này"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </AlertDescription>
        </Alert>
      ) : null}

      {/* Reconcile Date & Source Mode + Master Slot */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="lg:col-span-4 py-4 gap-3">
          <CardHeader className="px-4 pb-0">
            <CardTitle className="text-sm flex items-center gap-2">
              <CalendarDays className="size-4 text-brand-gold" />
              Ngày đối chiếu
            </CardTitle>
            <CardDescription>
              Tự điền theo ngày nhận diện từ file báo cáo.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 space-y-3">
            <Input
              type="date"
              value={reconcileDate}
              onChange={(e) => setReconcileDate(e.target.value)}
              className="tabular-nums font-medium bg-background"
            />
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-muted-foreground">
                Nguồn Tồn trước &amp; Master List
              </div>
              <div className="grid grid-cols-2 gap-1 p-1 bg-muted rounded-lg border border-border/60">
                <button
                  type="button"
                  onClick={() => setSourceMode("excel")}
                  className={cn(
                    "px-2 py-1.5 rounded-md text-[11px] font-medium transition-all flex items-center justify-center gap-1 whitespace-nowrap",
                    sourceMode === "excel"
                      ? "bg-card shadow-xs text-foreground border border-border/70"
                      : "text-muted-foreground hover:text-foreground border border-transparent",
                  )}
                >
                  <FileSpreadsheet className="size-3.5 shrink-0" />
                  Excel tháng
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode("sqlite")}
                  className={cn(
                    "px-2 py-1.5 rounded-md text-[11px] font-medium transition-all flex items-center justify-center gap-1 whitespace-nowrap",
                    sourceMode === "sqlite"
                      ? "bg-card shadow-xs text-foreground border border-border/70"
                      : "text-muted-foreground hover:text-foreground border border-transparent",
                  )}
                >
                  <Database className="size-3.5 shrink-0" />
                  SQLite
                </button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Slot 1: Master Workbook / SQLite */}
        <Card className="lg:col-span-8 py-4 gap-3">
          <CardHeader className="px-4 pb-0 flex flex-row items-start justify-between gap-2">
            <div className="min-w-0">
              <CardTitle className="text-sm flex items-center gap-2">
                <span className="size-6 rounded-md bg-muted border border-border text-foreground flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="size-3.5 text-brand-gold" />
                </span>
                <span className="truncate">
                  {sourceMode === "excel"
                    ? "Excel tổng tháng (Master & Tồn trước)"
                    : "Nguồn dữ liệu nối tiếp từ SQLite"}
                </span>
                {(sourceMode === "excel"
                  ? Boolean(masterWorkbookPath)
                  : masterItemsCount > 0) ? (
                  <span
                    aria-label="Đã sẵn sàng"
                    className="size-2 rounded-full bg-emerald-500 shrink-0"
                  />
                ) : null}
              </CardTitle>
              <CardDescription className="mt-0.5">
                {sourceMode === "excel"
                  ? "Ưu tiên đọc ngày block từ Dòng 2 (cột thứ 2 của block 6 cột)."
                  : "Tự động lấy Tồn cuối của phiên đã chốt gần nhất trước ngày đối chiếu."}
              </CardDescription>
            </div>
            {sourceMode === "excel" ? (
              <div className="flex items-center gap-1 shrink-0">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs"
                  onClick={() => void handleSlotPick("masterWorkbook", false)}
                >
                  <FolderOpen className="size-3.5" />
                  {masterWorkbookPath ? "Đổi file" : "Chọn file"}
                </Button>
                {masterWorkbookPath ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8 text-muted-foreground hover:text-destructive"
                    onClick={() => removeInputFile("master")}
                    aria-label="Gỡ file Master"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                ) : null}
              </div>
            ) : null}
          </CardHeader>

          <CardContent className="px-4 space-y-3">
            {sourceMode === "excel" ? (
              masterWorkbookPath && masterPreview ? (
                <>
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="text-xs font-medium truncate">
                        {getFileName(masterWorkbookPath)}
                      </span>
                    </div>
                    <Badge variant="secondary" className="tabular-nums shrink-0">
                      {masterPreview.masterItemCount} sản phẩm
                    </Badge>
                  </div>

                  {inspectedFiles[masterWorkbookPath]?.warning ? (
                    <div className="text-[11px] text-amber-800 dark:text-amber-200 bg-amber-50/80 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/50 rounded-lg px-3 py-1.5">
                      {inspectedFiles[masterWorkbookPath].warning}
                    </div>
                  ) : null}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-muted-foreground">
                        Sheet tháng nguồn
                      </label>
                      <Select
                        value={masterSheetName ?? masterPreview.selectedSheet}
                        onValueChange={(v) => void setMasterSheet(v)}
                      >
                        <SelectTrigger className="w-full bg-background h-9 text-xs">
                          <SelectValue placeholder="Chọn sheet..." />
                        </SelectTrigger>
                        <SelectContent>
                          {masterPreview.sheets.map((sh) => (
                            <SelectItem key={sh} value={sh} className="text-xs">
                              {sh}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-muted-foreground">
                        Block lấy Tồn cuối (làm Tồn trước)
                      </label>
                      <Select
                        value={prevBlockStartCol ? String(prevBlockStartCol) : ""}
                        onValueChange={(v) => setPrevBlockStartCol(Number(v))}
                      >
                        <SelectTrigger className="w-full bg-background h-9 text-xs tabular-nums">
                          <SelectValue placeholder="Chọn block ngày..." />
                        </SelectTrigger>
                        <SelectContent className="max-h-64">
                          {[...masterPreview.dayBlocks].reverse().map((blk) => (
                            <SelectItem
                              key={blk.startCol}
                              value={String(blk.startCol)}
                              className="text-xs"
                            >
                              <span className="inline-flex items-center gap-1.5">
                                {blk.isDuplicateDate ? (
                                  <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                ) : null}
                                {blk.label}
                              </span>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {masterPreview.trailingNoteColumns.length > 0 ? (
                    <div className="text-[11px] text-amber-800 dark:text-amber-200 bg-amber-50/80 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/50 rounded-lg px-3 py-1.5">
                      Phát hiện cột ghi chú cuối bảng (
                      <strong>
                        {masterPreview.trailingNoteColumns.join(", ")}
                      </strong>
                      ). Xuất Chế độ A sẽ bảo toàn nguyên vẹn cột này.
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="rounded-lg border border-dashed border-border bg-muted/35 px-4 py-6 text-center text-xs text-muted-foreground">
                  Chưa chọn file Excel tổng tháng (ví dụ:{" "}
                  <code className="font-mono text-[11px]">
                    PHIẾU CHÊNH LỆCH SP BÁN.xlsx
                  </code>
                  ).
                </div>
              )
            ) : (
              <div className="rounded-lg border border-border bg-muted/35 px-4 py-3.5 text-xs space-y-1">
                <div className="font-medium text-foreground">
                  Danh mục Master trong SQLite hiện có{" "}
                  <span className="tabular-nums text-brand-gold font-bold">
                    {masterItemsCount}
                  </span>{" "}
                  sản phẩm
                </div>
                {masterItemsCount === 0 ? (
                  <p className="text-destructive">
                    SQLite chưa có Master List. Hãy chạy 1 lần ở chế độ{" "}
                    <strong>Excel tháng</strong> hoặc vào Danh mục SKU để đồng
                    bộ từ file Excel.
                  </p>
                ) : (
                  <p className="text-muted-foreground">
                    Nếu phiên chốt trước đó cách hơn 1 ngày, Bước 2 sẽ hiển thị
                    cảnh báo kiểm tra ngày nguồn.
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 2x2 Daily Report Slots (Restrained tonal aesthetic) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Nhập kho */}
        <Card className="py-4 gap-3">
          <CardHeader className="px-4 pb-0 flex flex-row items-start justify-between gap-2">
            <div className="min-w-0">
              <CardTitle className="text-sm flex items-center gap-2">
                <span className="size-6 rounded-md bg-muted border border-border flex items-center justify-center shrink-0">
                  <PackagePlus className="size-3.5 text-primary" />
                </span>
                Nhập kho
                <Badge variant="outline" className="text-[10px] h-4 px-1.5 font-normal">
                  Nhiều file
                </Badge>
                {nhapPaths.length > 0 ? (
                  <span className="size-2 rounded-full bg-emerald-500 shrink-0" />
                ) : null}
              </CardTitle>
              <CardDescription className="mt-0.5">
                Tự cộng dồn số lượng theo mã hàng từ mọi phiếu nhập.
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs shrink-0"
              onClick={() => void handleSlotPick("nhapKho", true)}
            >
              <Plus className="size-3.5" />
              Thêm
            </Button>
          </CardHeader>
          <CardContent className="px-4 space-y-2">
            {nhapPaths.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border py-4 text-center text-xs text-muted-foreground bg-muted/25">
                Chưa có file nhập kho (bỏ trống tính = 0)
              </div>
            ) : (
              nhapPaths.map((p) => {
                const meta = inspectedFiles[p];
                const mismatch = dateMismatch(p);
                return (
                  <div
                    key={p}
                    className="rounded-lg border border-border/80 bg-muted/35 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">
                        {getFileName(p)}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] text-muted-foreground">
                        {meta ? (
                          <span className="tabular-nums">
                            {meta.rowCount} dòng
                          </span>
                        ) : null}
                        {meta?.detectedDate ? (
                          <Badge
                            variant={mismatch ? "destructive" : "outline"}
                            className="h-4 px-1.5 text-[10px] tabular-nums"
                          >
                            {mismatch
                              ? `Lệch ngày: ${formatDateVn(mismatch)}`
                              : formatDateVn(meta.detectedDate)}
                          </Badge>
                        ) : null}
                      </div>
                      {meta?.warning ? (
                        <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">
                          {meta.warning}
                        </div>
                      ) : null}
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
                      onClick={() => removeInputFile("nhap", p)}
                      aria-label="Xóa file nhập kho"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Bán hàng POS */}
        <Card className="py-4 gap-3">
          <CardHeader className="px-4 pb-0 flex flex-row items-start justify-between gap-2">
            <div className="min-w-0">
              <CardTitle className="text-sm flex items-center gap-2">
                <span className="size-6 rounded-md bg-muted border border-border flex items-center justify-center shrink-0">
                  <ReceiptText className="size-3.5 text-primary" />
                </span>
                Bán hàng POS
                {salesPath ? (
                  <span className="size-2 rounded-full bg-emerald-500 shrink-0" />
                ) : null}
              </CardTitle>
              <CardDescription className="mt-0.5">
                Tự dò cột Giá bán (K/L) và gộp đủ cả dòng 0₫.
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs shrink-0"
              onClick={() => void handleSlotPick("salesPos", false)}
            >
              <FolderOpen className="size-3.5" />
              {salesPath ? "Đổi" : "Chọn"}
            </Button>
          </CardHeader>
          <CardContent className="px-4 space-y-2">
            {!salesPath ? (
              <div className="rounded-lg border border-dashed border-border py-4 text-center text-xs text-muted-foreground bg-muted/25">
                Chưa có file bán hàng POS
              </div>
            ) : (
              <div className="rounded-lg border border-border/80 bg-muted/35 px-3 py-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">
                      {getFileName(salesPath)}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] text-muted-foreground">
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
                          className="h-4 px-1.5 text-[10px] tabular-nums"
                        >
                          {dateMismatch(salesPath)
                            ? `Lệch ngày: ${formatDateVn(dateMismatch(salesPath))}`
                            : formatDateVn(salesMeta.detectedDate)}
                        </Badge>
                      ) : null}
                    </div>
                    {salesMeta?.warning ? (
                      <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">
                        {salesMeta.warning}
                      </div>
                    ) : null}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
                    onClick={() => removeInputFile("sales")}
                    aria-label="Xóa file bán hàng POS"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>

                {salesMeta && salesMeta.sheets.length > 1 ? (
                  <div className="flex items-center gap-2 pt-0.5">
                    <span className="text-[11px] text-muted-foreground shrink-0">
                      Sheet:
                    </span>
                    <Select
                      value={salesSheetName ?? salesMeta.selectedSheet ?? ""}
                      onValueChange={setSalesSheetName}
                    >
                      <SelectTrigger
                        size="sm"
                        className="h-7 bg-background text-xs flex-1"
                      >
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

        {/* Xuất hủy / Xuất kho */}
        <Card className="py-4 gap-3">
          <CardHeader className="px-4 pb-0 flex flex-row items-start justify-between gap-2">
            <div className="min-w-0">
              <CardTitle className="text-sm flex items-center gap-2">
                <span className="size-6 rounded-md bg-muted border border-border flex items-center justify-center shrink-0">
                  <ClipboardList className="size-3.5 text-primary" />
                </span>
                Xuất hủy / Xuất kho
                <Badge variant="outline" className="text-[10px] h-4 px-1.5 font-normal">
                  Nhiều file
                </Badge>
                {xuatPaths.length > 0 ? (
                  <span className="size-2 rounded-full bg-emerald-500 shrink-0" />
                ) : null}
              </CardTitle>
              <CardDescription className="mt-0.5">
                Tự động cảnh báo số lượng bung BOM bất thường.
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs shrink-0"
              onClick={() => void handleSlotPick("xuatHuy", true)}
            >
              <Plus className="size-3.5" />
              Thêm
            </Button>
          </CardHeader>
          <CardContent className="px-4 space-y-2">
            {xuatPaths.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border py-4 text-center text-xs text-muted-foreground bg-muted/25">
                Chưa có file xuất hủy (bỏ trống tính = 0)
              </div>
            ) : (
              xuatPaths.map((p) => {
                const meta = inspectedFiles[p];
                const mismatch = dateMismatch(p);
                return (
                  <div
                    key={p}
                    className="rounded-lg border border-border/80 bg-muted/35 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">
                        {getFileName(p)}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] text-muted-foreground">
                        {meta ? (
                          <span className="tabular-nums">
                            {meta.rowCount} dòng
                          </span>
                        ) : null}
                        {meta?.detectedDate ? (
                          <Badge
                            variant={mismatch ? "destructive" : "outline"}
                            className="h-4 px-1.5 text-[10px] tabular-nums"
                          >
                            {mismatch
                              ? `Lệch ngày: ${formatDateVn(mismatch)}`
                              : formatDateVn(meta.detectedDate)}
                          </Badge>
                        ) : null}
                      </div>
                      {meta?.warning ? (
                        <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">
                          {meta.warning}
                        </div>
                      ) : null}
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
                      onClick={() => removeInputFile("xuat", p)}
                      aria-label="Xóa file xuất hủy"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Kiểm kê cuối ngày */}
        <Card className="py-4 gap-3">
          <CardHeader className="px-4 pb-0 flex flex-row items-start justify-between gap-2">
            <div className="min-w-0">
              <CardTitle className="text-sm flex items-center gap-2">
                <span className="size-6 rounded-md bg-muted border border-border flex items-center justify-center shrink-0">
                  <PackageCheck className="size-3.5 text-primary" />
                </span>
                Kiểm kê cuối ngày
                {kiemkePath ? (
                  <span className="size-2 rounded-full bg-emerald-500 shrink-0" />
                ) : null}
              </CardTitle>
              <CardDescription className="mt-0.5">
                Tự quét mã bánh mới và phát hiện dòng bị lặp.
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs shrink-0"
              onClick={() => void handleSlotPick("kiemKe", false)}
            >
              <FolderOpen className="size-3.5" />
              {kiemkePath ? "Đổi" : "Chọn"}
            </Button>
          </CardHeader>
          <CardContent className="px-4 space-y-2">
            {!kiemkePath ? (
              <div className="rounded-lg border border-dashed border-border py-4 text-center text-xs text-muted-foreground bg-muted/25">
                Chưa có file kiểm kê cuối ngày
              </div>
            ) : (
              <div className="rounded-lg border border-border/80 bg-muted/35 px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-medium truncate">
                    {getFileName(kiemkePath)}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] text-muted-foreground">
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
                        className="h-4 px-1.5 text-[10px] tabular-nums"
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
                    <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">
                      {inspectedFiles[kiemkePath].warning}
                    </div>
                  ) : null}
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
                  onClick={() => removeInputFile("kiemke")}
                  aria-label="Xóa file kiểm kê"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Action Footer (non-overlapping flow) */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 rounded-xl border border-border/90 bg-card px-5 py-3 shadow-xs">
        <div className="flex items-center gap-3 text-xs">
          <Badge variant="outline" className="tabular-nums font-medium">
            {loadedCount}/5 nguồn
          </Badge>
          {canRun ? (
            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
              Sẵn sàng đối chiếu cho ngày {formatDateVn(reconcileDate)}.
            </span>
          ) : (
            <span className="text-muted-foreground">
              Chọn ít nhất 1 file báo cáo ngày và nguồn Master để bắt đầu.
            </span>
          )}
        </div>
        <Button
          size="lg"
          disabled={!canRun}
          onClick={() => void runReconciliation()}
          className="bg-brand-gold hover:opacity-90 text-white min-w-48 h-10 font-semibold shadow-xs"
        >
          {isLoading ? <Loader2 className="animate-spin" /> : <Play />}
          Chạy đối chiếu
        </Button>
      </div>
    </div>
  );
}
