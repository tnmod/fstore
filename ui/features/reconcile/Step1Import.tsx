import { useEffect, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  AlertCircle,
  AlertTriangle,
  CalendarPlus,
  Check,
  ClipboardList,
  Database,
  FileSpreadsheet,
  FolderOpen,
  Flame,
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
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Collapse, PresenceList } from "@/components/ui/motion";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { VnDateInput } from "@/components/ui/vn-date-input";
import { SAMPLE_DEMO_PATHS } from "@/lib/devPreviewMock";
import {
  extractErrorMessage,
  formatDateVn,
  getFileName,
  inputFileTypeLabel,
} from "@/lib/format";
import { useSlidingIndicator } from "@/lib/motion";
import {
  api,
  isTauriRuntime,
  pickExcelFiles,
  pickSaveExcelPath,
} from "@/lib/tauri";
import { cn } from "@/lib/utils";
import { useConfigStore } from "@/store/useConfigStore";
import { useReconcileStore } from "@/store/useReconcileStore";
import type { InputFileType, RolloverMonthPreview } from "@/types/fstore";

export function Step1Import() {
  const [isDragging, setIsDragging] = useState(false);
  const showDemoButton = import.meta.env.DEV && !isTauriRuntime();

  const reconcileDate = useReconcileStore((s) => s.reconcileDate);
  const setReconcileDate = useReconcileStore((s) => s.setReconcileDate);
  const sourceMode = useReconcileStore((s) => s.sourceMode);
  const setSourceMode = useReconcileStore((s) => s.setSourceMode);
  const { containerRef: sourceTrackRef, indicatorStyle: sourcePillStyle } =
    useSlidingIndicator(sourceMode);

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
  const kitchenLossPaths = useReconcileStore((s) => s.kitchenLossPaths);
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
  const moveFileToDetectedSlot = useReconcileStore(
    (s) => s.moveFileToDetectedSlot,
  );
  const runReconciliation = useReconcileStore((s) => s.runReconciliation);
  const isLoading = useReconcileStore((s) => s.isLoading);
  const error = useReconcileStore((s) => s.error);
  const setError = useReconcileStore((s) => s.setError);

  const masterItemsCount = useConfigStore((s) => s.masterItems.length);
  const setMasterWorkbook = useReconcileStore((s) => s.setMasterWorkbook);
  const clearReconciliationResult = useReconcileStore(
    (s) => s.clearReconciliationResult,
  );

  // Phase 4: One-click next-month rollover state
  const [rolloverOpen, setRolloverOpen] = useState(false);
  const [rolloverPreview, setRolloverPreview] =
    useState<RolloverMonthPreview | null>(null);
  const [rolloverLoading, setRolloverLoading] = useState(false);
  const [rolloverSaving, setRolloverSaving] = useState(false);
  const [rolloverInPlace, setRolloverInPlace] = useState(false);
  const [rolloverOutputPath, setRolloverOutputPath] = useState("");
  const [rolloverError, setRolloverError] = useState<string | null>(null);

  const recParts = reconcileDate.split("-").map(Number);
  const recYear = recParts[0] || new Date().getFullYear();
  const recMonth = recParts[1] || 1;
  const hasMonthSheetForRecDate = Boolean(
    masterPreview?.monthSheets.some((s) => {
      const m = s.match(/\d+/);
      return m ? Number(m[0]) === recMonth : false;
    }),
  );
  const shouldSuggestRollover =
    sourceMode === "excel" &&
    Boolean(masterWorkbookPath && masterPreview) &&
    !hasMonthSheetForRecDate;

  const openRolloverModal = async (
    targetMonth?: number,
    targetYear?: number,
  ) => {
    if (!masterWorkbookPath) return;
    setRolloverError(null);
    setRolloverOpen(true);
    setRolloverLoading(true);
    setRolloverInPlace(false);
    try {
      const preview = await api.previewRolloverMonth(
        masterWorkbookPath,
        masterSheetName ?? null,
        targetMonth ?? null,
        targetYear ?? null,
      );
      setRolloverPreview(preview);
      setRolloverOutputPath("");
    } catch (err) {
      setRolloverPreview(null);
      setRolloverError(extractErrorMessage(err));
    } finally {
      setRolloverLoading(false);
    }
  };

  const handlePickRolloverOutput = async () => {
    if (!rolloverPreview) return;
    const suggested = `PHIEU_CHENH_LECH_SP_BAN_T${rolloverPreview.targetMonth}_${rolloverPreview.targetYear}.xlsx`;
    const chosen = await pickSaveExcelPath(suggested);
    if (chosen) {
      setRolloverOutputPath(chosen);
      setRolloverInPlace(false);
    }
  };

  const handleConfirmRollover = async () => {
    if (!masterWorkbookPath || !rolloverPreview) return;
    const outPath = rolloverInPlace
      ? masterWorkbookPath
      : rolloverOutputPath.trim();
    if (!outPath) {
      setRolloverError(
        "Vui lòng chọn nơi lưu file mới hoặc tick lưu trực tiếp vào file hiện tại.",
      );
      return;
    }
    setRolloverSaving(true);
    setRolloverError(null);
    try {
      const res = await api.rolloverMonthWorkbook({
        sourceWorkbookPath: masterWorkbookPath,
        outputPath: outPath,
        sourceSheetName: rolloverPreview.sourceSheetName,
        targetMonth: rolloverPreview.targetMonth,
        targetYear: rolloverPreview.targetYear,
        allowOverwriteSource: rolloverInPlace,
        useSqliteClosing: false,
      });
      await setMasterWorkbook(res.outputPath, res.targetSheetName);
      clearReconciliationResult();
      setRolloverOpen(false);
      toast.success(
        `Đã tạo bộ sheet ${res.targetSheetName}, ${res.targetNoteSheetName} và ${res.targetKitchenSheetName} (${res.skuCount} mã)`,
      );
    } catch (err) {
      const msg = extractErrorMessage(err);
      setRolloverError(msg);
      toast.error(msg);
    } finally {
      setRolloverSaving(false);
    }
  };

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
              void ingestFiles(excelPaths, null).then((ok) => {
                if (ok) {
                  toast.success(`Đã nhận diện ${excelPaths.length} file Excel`);
                } else {
                  toast.error(
                    useReconcileStore.getState().error ??
                      "Không thể đọc file Excel.",
                  );
                }
              });
            } else {
              const msg =
                "Vui lòng thả các file Excel (.xlsx, .xlsm, .xls) để tự phân loại.";
              setError(msg);
              toast.error(msg);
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
    if (paths.length > 0) {
      const ok = await ingestFiles(paths, null);
      if (ok) {
        toast.success(`Đã quét ${paths.length} file Excel`);
      } else {
        toast.error(
          useReconcileStore.getState().error ?? "Không thể đọc file Excel.",
        );
      }
    }
  };

  const handleLoadDemo = async () => {
    const ok = await ingestFiles(SAMPLE_DEMO_PATHS, null);
    if (!ok) {
      toast.error(
        useReconcileStore.getState().error ?? "Không thể nạp dữ liệu mẫu.",
      );
      return;
    }
    useReconcileStore.setState({
      overrides: {
        VN102416: {
          nhap: 4,
          closingStock: 3,
          reason: "Lỗi BOM xuất kho 48,000 — nhập lại theo phiếu thực tế",
        },
      },
    });
    toast.success("Đã nạp 5 file mẫu ngày 28/12");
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

  const masterReady =
    sourceMode === "sqlite"
      ? masterItemsCount > 0
      : Boolean(masterWorkbookPath && masterSheetName && prevBlockStartCol);

  const loadedSlotEntries: {
    slot: "master" | "nhap" | "sales" | "xuat" | "kitchenLoss" | "kiemke";
    path: string;
  }[] = [
    ...(masterWorkbookPath
      ? [{ slot: "master" as const, path: masterWorkbookPath }]
      : []),
    ...nhapPaths.map((path) => ({ slot: "nhap" as const, path })),
    ...(salesPath ? [{ slot: "sales" as const, path: salesPath }] : []),
    ...xuatPaths.map((path) => ({ slot: "xuat" as const, path })),
    ...kitchenLossPaths.map((path) => ({ slot: "kitchenLoss" as const, path })),
    ...(kiemkePath ? [{ slot: "kiemke" as const, path: kiemkePath }] : []),
  ];

  const mismatchedEntries = loadedSlotEntries.filter(
    (e) => inspectedFiles[e.path]?.typeMismatch,
  );
  const hasTypeMismatch = mismatchedEntries.length > 0;

  const dailyDates = Array.from(
    new Set(
      [
        ...nhapPaths,
        ...(salesPath ? [salesPath] : []),
        ...xuatPaths,
        ...kitchenLossPaths,
        ...(kiemkePath ? [kiemkePath] : []),
      ]
        .map((p) => inspectedFiles[p]?.detectedDate)
        .filter((d): d is string => Boolean(d)),
    ),
  ).sort();
  const hasConflictingDailyDates = dailyDates.length > 1;

  const selectedPrevBlock = masterPreview?.dayBlocks.find(
    (b) => b.startCol === prevBlockStartCol,
  );
  const parseIsoDayMs = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const masterDateGapDays =
    sourceMode === "excel" && selectedPrevBlock?.date && reconcileDate
      ? Math.round(
          (parseIsoDayMs(reconcileDate) - parseIsoDayMs(selectedPrevBlock.date)) /
            86_400_000,
        )
      : null;
  const masterPrevOnOrAfterReconcile =
    masterDateGapDays != null && masterDateGapDays <= 0;
  const masterPrevGapWarning =
    masterDateGapDays != null && masterDateGapDays > 1;
  const matchingPriorBlock =
    masterPrevOnOrAfterReconcile && masterPreview
      ? [...masterPreview.dayBlocks]
          .reverse()
          .find((b) => b.date != null && b.date < reconcileDate) ?? null
      : null;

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
    kitchenLossPaths.length > 0 ||
    Boolean(kiemkePath);

  const missingEssentialReports: string[] = [
    ...(!salesPath ? ["Bán hàng"] : []),
    ...(!kiemkePath ? ["Kiểm kê cuối ngày"] : []),
  ];

  const canRun = !isLoading && hasAnyDailyFile && masterReady && !hasTypeMismatch;

  const salesMeta = salesPath ? inspectedFiles[salesPath] : undefined;
  const masterMeta = masterWorkbookPath
    ? inspectedFiles[masterWorkbookPath]
    : undefined;

  const autoChips = [
    {
      label: "File tháng",
      ready: sourceMode === "sqlite" ? masterItemsCount > 0 : Boolean(masterWorkbookPath),
      count: null as number | null,
    },
    { label: "Nhập kho", ready: nhapPaths.length > 0, count: nhapPaths.length || null },
    { label: "Bán hàng", ready: Boolean(salesPath), count: null },
    { label: "Xuất hủy", ready: xuatPaths.length > 0, count: xuatPaths.length || null },
    {
      label: "Hủy bếp (XH)",
      ready: kitchenLossPaths.length > 0,
      count: kitchenLossPaths.length || null,
    },
    { label: "Kiểm kê", ready: Boolean(kiemkePath), count: null },
  ];

  const renderFileItem = (
    slot: "nhap" | "xuat" | "kitchenLoss" | "kiemke",
    p: string,
    onRemove: () => void,
    removeLabel: string,
  ) => {
    const meta = inspectedFiles[p];
    const mismatch = dateMismatch(p);
    const isTypeMismatch = Boolean(meta?.typeMismatch);
    return (
      <div
        key={p}
        className={cn(
          "flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5",
          isTypeMismatch
            ? "border-[var(--diff-missing-border)] bg-[var(--diff-missing-bg)]/50"
            : "border-border bg-background",
        )}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="text-xs font-medium text-foreground truncate" title={getFileName(p)}>
            {getFileName(p)}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {meta?.voucherCode ? (
              <Badge variant="outline" className="font-mono text-[10px] py-0.5">
                {meta.voucherCode}
              </Badge>
            ) : null}
            {meta?.voucherReason ? (
              <Badge variant="secondary" className="text-[10px] py-0.5 font-normal">
                {meta.voucherReason}
              </Badge>
            ) : null}
            {meta ? (
              <span className="inline-flex items-center rounded border border-border bg-card px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-muted-foreground leading-none">
                {meta.rowCount} dòng
              </span>
            ) : null}
            {meta?.detectedDate ? (
              <Badge
                variant={mismatch ? "destructive" : "outline"}
                className="font-mono text-[10px] tabular-nums py-0.5"
              >
                {mismatch
                  ? `Lệch ngày: ${formatDateVn(mismatch)}`
                  : formatDateVn(meta.detectedDate)}
              </Badge>
            ) : null}
          </div>
          {meta?.warning ? (
            <div
              className={cn(
                "text-[11px] leading-snug",
                isTypeMismatch
                  ? "text-[var(--diff-missing-fg)] font-medium"
                  : "text-[var(--diff-surplus-fg)]",
              )}
            >
              {meta.warning}
            </div>
          ) : null}
          {isTypeMismatch && meta?.detectedFileType !== "unknown" ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-6 px-2 text-[11px] mt-0.5"
              onClick={() => void moveFileToDetectedSlot(slot, p)}
            >
              Chuyển đúng ô
            </Button>
          ) : null}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 shrink-0 hover:text-destructive"
          onClick={onRemove}
          aria-label={removeLabel}
        >
          <Trash2 strokeWidth={1.75} aria-hidden="true" className="size-3.5" />
        </Button>
      </div>
    );
  };

  return (
    <div className="space-y-3 max-w-5xl mx-auto w-full">
      <Collapse open={Boolean(error)}>
        <div className="pb-0.5">
          <Alert variant="destructive">
            <AlertCircle strokeWidth={1.75} aria-hidden="true" />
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
        </div>
      </Collapse>

      {/* Hero Unified Multi-File Drop Zone */}
      <section
        aria-label="Vùng kéo thả tự phân loại file"
        className={cn(
          "rounded-lg border border-dashed bg-card px-5 py-4 transition-[border-color,background-color,box-shadow] duration-[140ms] ease-[var(--ease-out)] flex flex-col lg:flex-row lg:items-center justify-between gap-4",
          isDragging
            ? "border-foreground bg-muted/80 ring-2 ring-foreground/10"
            : "border-border hover:border-foreground/40",
        )}
      >
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <div
            aria-hidden="true"
            className={cn(
              "size-9 rounded-md border flex items-center justify-center shrink-0 transition-[transform,background-color,color,border-color] duration-[160ms] ease-[var(--ease-out)]",
              isDragging
                ? "bg-foreground text-background border-foreground scale-105 -translate-y-0.5"
                : "bg-background text-foreground border-border",
            )}
          >
            <UploadCloud strokeWidth={1.75} className="size-4.5" />
          </div>
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-semibold tracking-tight text-foreground">
                Kéo thả toàn bộ file báo cáo ngày
              </h2>
              <span className="text-[11px] text-muted-foreground font-mono">
                .xlsx · .xlsm · .xls
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Tự nhận diện và xếp đúng từng file vào 6 mục (gồm cả phiếu hủy bếp và phiếu kiểm kê).
            </p>
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {autoChips.map((chip) => (
                <span
                  key={chip.label}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-[color,background-color,border-color] duration-[140ms] ease-[var(--ease-out)]",
                    chip.ready
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/35 dark:text-emerald-300"
                      : "border-border bg-background text-muted-foreground",
                  )}
                >
                  {chip.ready ? (
                    <Check
                      strokeWidth={2.25}
                      aria-hidden="true"
                      className="size-3 motion-icon-pop"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="size-1.5 rounded-full bg-muted-foreground/40"
                    />
                  )}
                  <span>{chip.label}</span>
                  {chip.count && chip.count > 1 ? (
                    <span className="font-mono tabular-nums text-[10px]">
                      ×{chip.count}
                    </span>
                  ) : null}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {showDemoButton ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void handleLoadDemo()}
              disabled={isLoading}
              className="text-muted-foreground hover:text-foreground"
            >
              <Sparkles strokeWidth={1.75} aria-hidden="true" />
              <span>Nạp dữ liệu mẫu 28/12</span>
              <span className="ml-0.5 rounded border border-border px-1 py-0 text-[9px] font-mono leading-tight text-muted-foreground">
                DEV
              </span>
            </Button>
          ) : null}
          <Button
            onClick={() => void handleDropZonePick()}
            disabled={isLoading}
          >
            {isLoading ? (
              <Loader2
                strokeWidth={1.75}
                aria-hidden="true"
                className="animate-spin"
              />
            ) : (
              <FolderOpen strokeWidth={1.75} aria-hidden="true" />
            )}
            Chọn nhiều file…
          </Button>
        </div>
      </section>

      {/* Unclassified files reassignment strip */}
      <Collapse open={unclassifiedFiles.length > 0}>
        <div className="pb-0.5">
          <Alert variant="warning">
            <AlertTriangle strokeWidth={1.75} aria-hidden="true" />
            <AlertTitle>
              Có {unclassifiedFiles.length} file chưa tự nhận diện được loại
            </AlertTitle>
            <AlertDescription className="w-full space-y-2 mt-1.5">
              {unclassifiedFiles.map((f) => (
                <div
                  key={f.path}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--diff-surplus-border)] bg-card px-3 py-2 w-full"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-foreground truncate">
                      {f.fileName}
                    </div>
                    {f.warning ? (
                      <div className="text-[11px] text-[var(--diff-surplus-fg)]">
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
                      <SelectTrigger
                        size="sm"
                        className="w-52 bg-background"
                        aria-label={`Chọn loại cho ${f.fileName}`}
                      >
                        <SelectValue placeholder="Gán vào ô…" />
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
                        <SelectItem value="kitchenLoss">
                          {inputFileTypeLabel("kitchenLoss")}
                        </SelectItem>
                        <SelectItem value="kiemKe">
                          {inputFileTypeLabel("kiemKe")}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 hover:text-destructive"
                      onClick={() => removeUnclassifiedFile(f.path)}
                      aria-label={`Bỏ file ${f.fileName}`}
                    >
                      <Trash2 strokeWidth={1.75} aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ))}
            </AlertDescription>
          </Alert>
        </div>
      </Collapse>

      {/* Compact Master Source Switcher Bar */}
      <section
        aria-label="Danh mục sản phẩm và tồn đầu"
        className="rounded-lg border border-border bg-card p-3.5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap min-w-0">
            <div
              ref={sourceTrackRef}
              role="radiogroup"
              aria-label="Chọn nguồn danh mục và tồn đầu"
              className="relative inline-flex items-center gap-0.5 p-0.5 bg-muted rounded-md border border-border shrink-0"
            >
              <span
                aria-hidden="true"
                style={sourcePillStyle}
                className="absolute top-0 left-0 rounded-[5px] bg-card border border-border pointer-events-none"
              />
              <button
                type="button"
                role="radio"
                data-indicator-active={sourceMode === "excel" ? "true" : undefined}
                aria-checked={sourceMode === "excel"}
                onClick={() => setSourceMode("excel")}
                className={cn(
                  "relative z-10 px-2.5 py-1 rounded-[5px] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors duration-[120ms] ease-[var(--ease-out)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
                  sourceMode === "excel"
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <FileSpreadsheet
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="size-3.5"
                />
                <span>File tổng tháng</span>
              </button>
              <button
                type="button"
                role="radio"
                data-indicator-active={sourceMode === "sqlite" ? "true" : undefined}
                aria-checked={sourceMode === "sqlite"}
                onClick={() => setSourceMode("sqlite")}
                className={cn(
                  "relative z-10 px-2.5 py-1 rounded-[5px] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors duration-[120ms] ease-[var(--ease-out)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
                  sourceMode === "sqlite"
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Database
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="size-3.5"
                />
                <span>Dữ liệu đã lưu</span>
              </button>
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-foreground">
                  {sourceMode === "excel"
                    ? "Danh mục bánh & Tồn đầu từ file tháng"
                    : "Tồn đầu từ dữ liệu đã lưu"}
                </span>
                {sourceMode === "excel" && masterPreview ? (
                  <Badge variant="outline" className="font-mono tabular-nums">
                    {masterPreview.masterItemCount} mã
                  </Badge>
                ) : null}
                {sourceMode === "sqlite" ? (
                  <Badge variant="outline" className="font-mono tabular-nums">
                    {masterItemsCount} mã
                  </Badge>
                ) : null}
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {sourceMode === "excel"
                  ? "Tự lấy danh sách sản phẩm và số tồn cuối của ngày gần nhất."
                  : "Tự lấy số tồn cuối của ngày chốt gần nhất từ dữ liệu đã lưu."}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <div className="flex items-center gap-1.5 sm:hidden">
              <label
                htmlFor="step1-reconcile-date"
                className="text-[11px] text-muted-foreground"
              >
                Ngày
              </label>
              <VnDateInput
                id="step1-reconcile-date"
                value={reconcileDate}
                onChange={setReconcileDate}
                ariaLabel="Ngày đối chiếu (DD/MM/YYYY)"
              />
            </div>

            {sourceMode === "excel" ? (
              <>
                {masterWorkbookPath && masterPreview ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void openRolloverModal()}
                  >
                    <CalendarPlus strokeWidth={1.75} aria-hidden="true" />
                    Tạo tháng mới…
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void handleSlotPick("masterWorkbook", false)}
                >
                  <FolderOpen strokeWidth={1.75} aria-hidden="true" />
                  {masterWorkbookPath ? "Đổi file" : "Chọn file"}
                </Button>
                {masterWorkbookPath ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-7 hover:text-destructive"
                    onClick={() => removeInputFile("master")}
                    aria-label="Gỡ file tổng tháng"
                  >
                    <Trash2 strokeWidth={1.75} aria-hidden="true" />
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        </div>

        {sourceMode === "excel" ? (
          masterWorkbookPath && masterPreview ? (
            <div className="space-y-2.5 pt-2.5 border-t border-border">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                <div className="md:col-span-5 space-y-1 min-w-0">
                  <span className="text-[11px] font-medium text-muted-foreground block">
                    File đã chọn
                  </span>
                  <div className="h-8 rounded-md border border-border bg-background px-2.5 flex items-center gap-2 min-w-0">
                    <span
                      aria-hidden="true"
                      className="size-1.5 rounded-full bg-[var(--diff-ok-fg)] shrink-0"
                    />
                    <span
                      className="text-xs font-medium truncate"
                      title={getFileName(masterWorkbookPath)}
                    >
                      {getFileName(masterWorkbookPath)}
                    </span>
                  </div>
                </div>

                <div className="md:col-span-3 space-y-1">
                  <label
                    htmlFor="master-sheet-select"
                    className="text-[11px] font-medium text-muted-foreground block"
                  >
                    Trang tháng nguồn
                  </label>
                  <Select
                    value={masterSheetName ?? masterPreview.selectedSheet}
                    onValueChange={(v) => void setMasterSheet(v)}
                  >
                    <SelectTrigger
                      id="master-sheet-select"
                      className="w-full bg-background"
                    >
                      <SelectValue placeholder="Chọn trang…" />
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

                <div className="md:col-span-4 space-y-1">
                  <label
                    htmlFor="master-block-select"
                    className="text-[11px] font-medium text-muted-foreground block"
                  >
                    Ngày lấy Tồn cuối (làm Tồn đầu)
                  </label>
                  <Select
                    value={prevBlockStartCol ? String(prevBlockStartCol) : ""}
                    onValueChange={(v) => setPrevBlockStartCol(Number(v))}
                  >
                    <SelectTrigger
                      id="master-block-select"
                      className="w-full bg-background font-mono tabular-nums"
                    >
                      <SelectValue placeholder="Chọn ngày…" />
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
                              <AlertTriangle
                                strokeWidth={1.75}
                                aria-hidden="true"
                                className="size-3 text-[var(--diff-surplus-fg)] shrink-0"
                              />
                            ) : null}
                            {blk.label}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {masterMeta?.warning ? (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--diff-missing-fg)] font-medium">
                  <span>{masterMeta.warning}</span>
                  {masterMeta.typeMismatch &&
                  masterMeta.detectedFileType !== "unknown" &&
                  masterWorkbookPath ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-6 px-2 text-[11px]"
                      onClick={() =>
                        void moveFileToDetectedSlot("master", masterWorkbookPath)
                      }
                    >
                      Chuyển đúng ô
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {masterPrevOnOrAfterReconcile && selectedPrevBlock?.date ? (
                <Alert variant="destructive">
                  <AlertCircle strokeWidth={1.75} aria-hidden="true" />
                  <AlertTitle>
                    Lệch ngày giữa File tổng tháng và báo cáo ngày
                  </AlertTitle>
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2 w-full">
                    <span>
                      Cột tồn đầu đang chọn là ngày{" "}
                      <strong className="font-mono tabular-nums">
                        {formatDateVn(selectedPrevBlock.date)}
                      </strong>{" "}
                      (cùng ngày hoặc sau ngày đối chiếu{" "}
                      <strong className="font-mono tabular-nums">
                        {formatDateVn(reconcileDate)}
                      </strong>
                      ). Có thể bạn đã chọn nhầm bộ file ngày cũ hoặc nhầm cột tồn đầu.
                    </span>
                    {matchingPriorBlock ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="shrink-0"
                        onClick={() =>
                          setPrevBlockStartCol(matchingPriorBlock.startCol)
                        }
                      >
                        Dùng cột {matchingPriorBlock.label}
                      </Button>
                    ) : null}
                  </AlertDescription>
                </Alert>
              ) : masterPrevGapWarning && selectedPrevBlock?.date ? (
                <Alert variant="warning">
                  <AlertTriangle strokeWidth={1.75} aria-hidden="true" />
                  <AlertTitle>Khoảng cách ngày tồn đầu lớn</AlertTitle>
                  <AlertDescription>
                    Cột tồn đầu đang chọn là ngày{" "}
                    <strong className="font-mono tabular-nums">
                      {formatDateVn(selectedPrevBlock.date)}
                    </strong>{" "}
                    (cách ngày đối chiếu{" "}
                    <strong className="font-mono tabular-nums">
                      {formatDateVn(reconcileDate)}
                    </strong>{" "}
                    <strong className="font-mono tabular-nums">
                      {masterDateGapDays}
                    </strong>{" "}
                    ngày). Vui lòng kiểm tra kỹ trước khi đối chiếu.
                  </AlertDescription>
                </Alert>
              ) : null}

              {hasConflictingDailyDates ? (
                <Alert variant="warning">
                  <AlertTriangle strokeWidth={1.75} aria-hidden="true" />
                  <AlertTitle>Các file báo cáo ngày không cùng ngày</AlertTitle>
                  <AlertDescription>
                    Phát hiện nhiều ngày khác nhau trong các file đã nạp:{" "}
                    <strong className="font-mono tabular-nums">
                      {dailyDates.map((d) => formatDateVn(d)).join(", ")}
                    </strong>
                    . Vui lòng kiểm tra lại để tránh gộp nhầm số liệu.
                  </AlertDescription>
                </Alert>
              ) : null}

              {masterPreview.trailingNoteColumns.length > 0 ? (
                <div className="text-[11px] text-[var(--diff-surplus-fg)] rounded-md border border-[var(--diff-surplus-border)] bg-[var(--diff-surplus-bg)] px-2.5 py-1.5">
                  File có cột ghi chú cuối bảng (
                  <strong className="font-mono">
                    {masterPreview.trailingNoteColumns.join(", ")}
                  </strong>
                  ), hệ thống sẽ giữ nguyên khi xuất.
                </div>
              ) : null}
            </div>
          ) : (
            <div className="rounded-md border border-dashed border-border bg-background px-3 py-2.5 text-xs text-muted-foreground">
              Chưa chọn file Excel tổng tháng (ví dụ:{" "}
              <code className="font-mono text-[11px]">
                PHIẾU CHÊNH LỆCH SP BÁN.xlsx
              </code>
              ).
            </div>
          )
        ) : masterItemsCount === 0 ? (
          <div className="rounded-md border border-[var(--diff-missing-border)] bg-[var(--diff-missing-bg)] px-3 py-2 text-xs text-[var(--diff-missing-fg)]">
            Trên máy chưa có danh mục sản phẩm. Hãy chọn{" "}
            <strong>File tổng tháng</strong> ở lần đầu, hoặc vào mục{" "}
            <strong>Danh mục</strong> để lấy từ file Excel.
          </div>
        ) : null}
      </section>

      {/* Clean 2x2 Grid for 4 Daily Reports */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* Nhập kho */}
        <section
          aria-label="Nhập kho"
          className="rounded-lg border border-border bg-card p-3.5 flex flex-col gap-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className="size-7 rounded-md border border-border bg-background flex items-center justify-center shrink-0 mt-0.5"
              >
                <PackagePlus strokeWidth={1.75} className="size-3.5" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className="text-xs font-semibold text-foreground">
                    Nhập kho
                  </h3>
                  <Badge variant="outline" className="text-[10px] py-0.5 font-normal">
                    Nhiều file
                  </Badge>
                  {nhapPaths.length > 0 ? (
                    <span
                      aria-label="Đã nạp"
                      className="size-1.5 rounded-full bg-[var(--diff-ok-fg)] shrink-0"
                    />
                  ) : null}
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Tự cộng gộp số lượng nếu có nhiều phiếu nhập trong ngày.
                </p>
              </div>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              onClick={() => void handleSlotPick("nhapKho", true)}
            >
              <Plus strokeWidth={1.75} aria-hidden="true" />
              Thêm
            </Button>
          </div>
          <div className="space-y-1">
            {nhapPaths.length === 0 ? (
              <div className="rounded-md border border-dashed border-border bg-background py-3 text-center text-[11px] text-muted-foreground">
                Chưa có file (để trống tính = 0)
              </div>
            ) : (
              <PresenceList
                items={nhapPaths}
                getKey={(p) => p}
                className="space-y-1.5"
                renderItem={(p) =>
                  renderFileItem(
                    "nhap",
                    p,
                    () => removeInputFile("nhap", p),
                    `Xóa file nhập kho ${getFileName(p)}`,
                  )
                }
              />
            )}
          </div>
        </section>

        {/* Bán hàng */}
        <section
          aria-label="Bán hàng"
          className="rounded-lg border border-border bg-card p-3.5 flex flex-col gap-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className="size-7 rounded-md border border-border bg-background flex items-center justify-center shrink-0 mt-0.5"
              >
                <ReceiptText strokeWidth={1.75} className="size-3.5" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className="text-xs font-semibold text-foreground">
                    Bán hàng
                  </h3>
                  {salesPath ? (
                    <span
                      aria-label="Đã nạp"
                      className="size-1.5 rounded-full bg-[var(--diff-ok-fg)] shrink-0"
                    />
                  ) : null}
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Tự gộp cả đơn bán thường và hàng tặng 0₫.
                </p>
              </div>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              onClick={() => void handleSlotPick("salesPos", false)}
            >
              <FolderOpen strokeWidth={1.75} aria-hidden="true" />
              {salesPath ? "Đổi" : "Chọn"}
            </Button>
          </div>
          <div className="space-y-1">
            {!salesPath ? (
              <div className="rounded-md border border-dashed border-border bg-background py-3 text-center text-[11px] text-muted-foreground">
                Chưa có file bán hàng
              </div>
            ) : (
              <div
                key={salesPath}
                className={cn(
                  "motion-item-enter rounded-md border px-2.5 py-1.5 space-y-2",
                  salesMeta?.typeMismatch
                    ? "border-[var(--diff-missing-border)] bg-[var(--diff-missing-bg)]/50"
                    : "border-border bg-background",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div
                      className="text-xs font-medium text-foreground truncate"
                      title={getFileName(salesPath)}
                    >
                      {getFileName(salesPath)}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {salesMeta ? (
                        <span className="inline-flex items-center rounded border border-border bg-card px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-muted-foreground leading-none">
                          {salesMeta.rowCount} dòng
                        </span>
                      ) : null}
                      {salesMeta?.detectedDate ? (
                        <Badge
                          variant={
                            dateMismatch(salesPath) ? "destructive" : "outline"
                          }
                          className="font-mono text-[10px] tabular-nums py-0.5"
                        >
                          {dateMismatch(salesPath)
                            ? `Lệch ngày: ${formatDateVn(dateMismatch(salesPath))}`
                            : formatDateVn(salesMeta.detectedDate)}
                        </Badge>
                      ) : null}
                    </div>
                    {salesMeta?.warning ? (
                      <div
                        className={cn(
                          "text-[11px] leading-snug",
                          salesMeta.typeMismatch
                            ? "text-[var(--diff-missing-fg)] font-medium"
                            : "text-[var(--diff-surplus-fg)]",
                        )}
                      >
                        {salesMeta.warning}
                      </div>
                    ) : null}
                    {salesMeta?.typeMismatch &&
                    salesMeta.detectedFileType !== "unknown" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[11px] mt-0.5"
                        onClick={() =>
                          void moveFileToDetectedSlot("sales", salesPath)
                        }
                      >
                        Chuyển đúng ô
                      </Button>
                    ) : null}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 shrink-0 hover:text-destructive"
                    onClick={() => removeInputFile("sales")}
                    aria-label="Xóa file bán hàng"
                  >
                    <Trash2 strokeWidth={1.75} aria-hidden="true" />
                  </Button>
                </div>

                {salesMeta && salesMeta.sheets.length > 1 ? (
                  <div className="flex items-center gap-2 pt-1 border-t border-border/70">
                    <label
                      htmlFor="sales-sheet-select"
                      className="text-[11px] text-muted-foreground shrink-0"
                    >
                      Trang tính
                    </label>
                    <Select
                      value={salesSheetName ?? salesMeta.selectedSheet ?? ""}
                      onValueChange={setSalesSheetName}
                    >
                      <SelectTrigger
                        id="sales-sheet-select"
                        size="sm"
                        className="bg-card flex-1"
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
          </div>
        </section>

        {/* Xuất hủy / Xuất kho */}
        <section
          aria-label="Xuất hủy và xuất kho"
          className="rounded-lg border border-border bg-card p-3.5 flex flex-col gap-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className="size-7 rounded-md border border-border bg-background flex items-center justify-center shrink-0 mt-0.5"
              >
                <ClipboardList strokeWidth={1.75} className="size-3.5" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className="text-xs font-semibold text-foreground">
                    Xuất hủy / Xuất kho
                  </h3>
                  <Badge variant="outline" className="text-[10px] py-0.5 font-normal">
                    Nhiều file
                  </Badge>
                  {xuatPaths.length > 0 ? (
                    <span
                      aria-label="Đã nạp"
                      className="size-1.5 rounded-full bg-[var(--diff-ok-fg)] shrink-0"
                    />
                  ) : null}
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Tự cảnh báo số lẻ hoặc lỗi nhập sai định lượng.
                </p>
              </div>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              onClick={() => void handleSlotPick("xuatHuy", true)}
            >
              <Plus strokeWidth={1.75} aria-hidden="true" />
              Thêm
            </Button>
          </div>
          <div className="space-y-1">
            {xuatPaths.length === 0 ? (
              <div className="rounded-md border border-dashed border-border bg-background py-3 text-center text-[11px] text-muted-foreground">
                Chưa có file (để trống tính = 0)
              </div>
            ) : (
              <PresenceList
                items={xuatPaths}
                getKey={(p) => p}
                className="space-y-1.5"
                renderItem={(p) =>
                  renderFileItem(
                    "xuat",
                    p,
                    () => removeInputFile("xuat", p),
                    `Xóa file xuất hủy ${getFileName(p)}`,
                  )
                }
              />
            )}
          </div>
        </section>

        {/* Kiểm kê cuối ngày */}
        <section
          aria-label="Kiểm kê cuối ngày"
          className="rounded-lg border border-border bg-card p-3.5 flex flex-col gap-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className="size-7 rounded-md border border-border bg-background flex items-center justify-center shrink-0 mt-0.5"
              >
                <PackageCheck strokeWidth={1.75} className="size-3.5" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className="text-xs font-semibold text-foreground">
                    Kiểm kê cuối ngày
                  </h3>
                  {kiemkePath ? (
                    <span
                      aria-label="Đã nạp"
                      className="size-1.5 rounded-full bg-[var(--diff-ok-fg)] shrink-0"
                    />
                  ) : null}
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Tự báo bánh mới chưa có trong danh mục và dòng kiểm trùng.
                </p>
              </div>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              onClick={() => void handleSlotPick("kiemKe", false)}
            >
              <FolderOpen strokeWidth={1.75} aria-hidden="true" />
              {kiemkePath ? "Đổi" : "Chọn"}
            </Button>
          </div>
          <div className="space-y-1">
            {!kiemkePath ? (
              <div className="rounded-md border border-dashed border-border bg-background py-3 text-center text-[11px] text-muted-foreground">
                Chưa có file kiểm kê cuối ngày
              </div>
            ) : (
              <div key={kiemkePath} className="motion-item-enter">
                {renderFileItem(
                  "kiemke",
                  kiemkePath,
                  () => removeInputFile("kiemke"),
                  "Xóa file kiểm kê",
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Optional Kitchen Loss (XH...) Vouchers Strip */}
      <section
        aria-label="Phiếu xuất hủy bếp"
        className="rounded-lg border border-border bg-card p-3.5 flex flex-col gap-2.5"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5 min-w-0">
            <span
              aria-hidden="true"
              className="size-7 rounded-md border border-border bg-background flex items-center justify-center shrink-0 mt-0.5"
            >
              <Flame strokeWidth={1.75} className="size-3.5" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h3 className="text-xs font-semibold text-foreground">
                  Phiếu xuất hủy bếp (tùy chọn — tự trừ khỏi Xuất hủy)
                </h3>
                <Badge variant="outline" className="text-[10px] py-0.5 font-normal">
                  Nhiều file
                </Badge>
                {kitchenLossPaths.length > 0 ? (
                  <span
                    aria-label="Đã nạp"
                    className="size-1.5 rounded-full bg-[var(--diff-ok-fg)] shrink-0"
                  />
                ) : null}
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Nạp các phiếu hủy bếp (XH…, lý do Loss Kitchen / hủy bếp) để tự trừ ra khỏi tổng xuất kho.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="shrink-0"
            onClick={() => void handleSlotPick("kitchenLoss", true)}
          >
            <Plus strokeWidth={1.75} aria-hidden="true" />
            Thêm phiếu
          </Button>
        </div>

        <Collapse open={kitchenLossPaths.length > 0 && xuatPaths.length === 0}>
          <div className="pb-0.5">
            <Alert variant="warning">
              <AlertTriangle strokeWidth={1.75} aria-hidden="true" />
              <AlertTitle>Thiếu file Báo cáo tổng hợp xuất kho</AlertTitle>
              <AlertDescription>
                Bạn đã nạp phiếu hủy bếp nhưng chưa có file Xuất hủy / Xuất kho trong ngày. Chưa thể trừ hủy bếp — vui lòng bổ sung file Xuất kho (cột Xuất hủy sẽ tạm giữ mức 0).
              </AlertDescription>
            </Alert>
          </div>
        </Collapse>

        <div className="space-y-1">
          {kitchenLossPaths.length === 0 ? (
            <div className="rounded-md border border-dashed border-border bg-background py-2.5 text-center text-[11px] text-muted-foreground">
              Không có phiếu hủy bếp (không bắt buộc)
            </div>
          ) : (
            <PresenceList
              items={kitchenLossPaths}
              getKey={(p) => p}
              className="space-y-1.5"
              renderItem={(p) =>
                renderFileItem(
                  "kitchenLoss",
                  p,
                  () => removeInputFile("kitchenLoss", p),
                  `Xóa phiếu hủy bếp ${getFileName(p)}`,
                )
              }
            />
          )}
        </div>
      </section>

      <Collapse open={shouldSuggestRollover}>
        <div className="pb-0.5">
          <Alert variant="info">
            <CalendarPlus strokeWidth={1.75} aria-hidden="true" />
            <AlertTitle>
              File tổng chưa có bộ sheet Tháng {recMonth}/{recYear}
            </AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2 w-full">
              <span>
                Tạo tự động và chuyển tồn cuối{" "}
                <strong>{masterPreview?.selectedSheet}</strong> sang tồn đầu
                mùng 1?
              </span>
              <Button
                size="sm"
                className="shrink-0"
                onClick={() => void openRolloverModal(recMonth, recYear)}
              >
                Khởi tạo Tháng {recMonth}
              </Button>
            </AlertDescription>
          </Alert>
        </div>
      </Collapse>

      <Collapse open={hasAnyDailyFile && missingEssentialReports.length > 0 && !hasTypeMismatch}>
        <div className="pb-0.5">
          <Alert variant="warning">
            <AlertTriangle strokeWidth={1.75} aria-hidden="true" />
            <AlertTitle>
              Chưa chọn file {missingEssentialReports.join(" và ")}
            </AlertTitle>
            <AlertDescription>
              Nếu đối chiếu ngay, số liệu{" "}
              <strong>{missingEssentialReports.join(" và ")}</strong> sẽ tạm
              tính bằng <strong>0</strong> và có thể gây chênh lệch giả. Bạn vẫn
              có thể tiếp tục nếu hôm nay thực sự không có báo cáo này.
            </AlertDescription>
          </Alert>
        </div>
      </Collapse>

      {/* Compact Action Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs flex-wrap">
          <Badge variant="outline" className="font-mono tabular-nums">
            {loadedCount}/5 file
          </Badge>
          {kitchenLossPaths.length > 0 ? (
            <Badge variant="secondary" className="font-mono tabular-nums">
              +{kitchenLossPaths.length} hủy bếp
            </Badge>
          ) : null}
          {hasTypeMismatch ? (
            <span className="text-[var(--diff-missing-fg)] font-medium">
              Có {mismatchedEntries.length} file đặt nhầm ô — bấm “Chuyển đúng ô” hoặc xóa file để tiếp tục.
            </span>
          ) : canRun ? (
            <span className="text-foreground font-medium">
              Sẵn sàng đối chiếu ngày{" "}
              <span className="font-mono tabular-nums">
                {formatDateVn(reconcileDate)}
              </span>
            </span>
          ) : (
            <span className="text-muted-foreground">
              {sourceMode === "sqlite"
                ? "Chọn ít nhất 1 báo cáo trong ngày để bắt đầu."
                : "Chọn file tổng tháng và ít nhất 1 báo cáo trong ngày để bắt đầu."}
            </span>
          )}
        </div>
        <Button
          size="lg"
          disabled={!canRun}
          onClick={() => void runReconciliation()}
          className="min-w-44"
        >
          {isLoading ? (
            <Loader2
              strokeWidth={1.75}
              aria-hidden="true"
              className="animate-spin"
            />
          ) : (
            <Play strokeWidth={1.75} aria-hidden="true" />
          )}
          Bắt đầu đối chiếu
        </Button>
      </div>

      {/* Phase 4: Next-Month Rollover Confirmation Modal */}
      <Dialog
        open={rolloverOpen}
        onOpenChange={(o) => !o && !rolloverSaving && setRolloverOpen(false)}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarPlus strokeWidth={1.75} aria-hidden="true" className="size-4" />
              Khởi tạo bộ sheet tháng mới
            </DialogTitle>
            <DialogDescription>
              Giữ nguyên toàn bộ các tháng cũ, Sheet2 và liên kết ngoài. Tạo bộ 3
              sheet mới và chuyển tồn cuối kỳ sang tồn đầu mùng 1.
            </DialogDescription>
          </DialogHeader>

          {rolloverLoading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Đang kiểm tra file tổng tháng…
            </div>
          ) : rolloverPreview ? (
            <div className="space-y-3 text-xs">
              {rolloverPreview.alreadyExists ? (
                <Alert variant="warning">
                  <AlertTriangle strokeWidth={1.75} aria-hidden="true" />
                  <AlertTitle>Tháng mới đã tồn tại</AlertTitle>
                  <AlertDescription>
                    File đã có: {rolloverPreview.existingSheets.join(", ")}.
                    Không tạo đè để tránh mất dữ liệu cũ.
                  </AlertDescription>
                </Alert>
              ) : null}

              <dl className="rounded-md border border-border divide-y divide-border bg-sidebar/50">
                <div className="px-3 py-2 flex justify-between gap-2">
                  <dt className="text-muted-foreground">Chuyển từ → sang</dt>
                  <dd className="font-mono font-semibold text-foreground">
                    {rolloverPreview.sourceSheetName} ({rolloverPreview.sourceYear})
                    → {rolloverPreview.targetSheetName} ({rolloverPreview.targetYear})
                  </dd>
                </div>
                <div className="px-3 py-2 flex justify-between gap-2">
                  <dt className="text-muted-foreground">3 sheet sẽ tạo</dt>
                  <dd className="font-mono text-right text-foreground">
                    {rolloverPreview.targetSheetName} ·{" "}
                    {rolloverPreview.targetNoteSheetName} ·{" "}
                    {rolloverPreview.targetKitchenSheetName}
                  </dd>
                </div>
                <div className="px-3 py-2 flex justify-between gap-2">
                  <dt className="text-muted-foreground">Số sản phẩm chuyển tiếp</dt>
                  <dd className="font-mono font-semibold tabular-nums text-foreground">
                    {rolloverPreview.skuCount} mã
                  </dd>
                </div>
                <div className="px-3 py-2 flex justify-between gap-2">
                  <dt className="text-muted-foreground">Tồn cuối lấy từ ngày</dt>
                  <dd className="font-mono tabular-nums text-foreground">
                    {rolloverPreview.closingSourceDate
                      ? formatDateVn(rolloverPreview.closingSourceDate)
                      : "Không tìm thấy block ngày (mặc định 0)"}
                  </dd>
                </div>
              </dl>

              <label className="flex items-start gap-2 text-xs text-muted-foreground cursor-pointer">
                <Checkbox
                  checked={rolloverInPlace}
                  onCheckedChange={(v) => setRolloverInPlace(Boolean(v))}
                  className="mt-0.5"
                />
                <span>
                  Lưu trực tiếp vào file hiện tại (khuyên dùng xuất bản sao mới
                  để an toàn)
                </span>
              </label>

              {!rolloverInPlace ? (
                <div className="flex gap-2">
                  <Input
                    value={rolloverOutputPath}
                    onChange={(e) => setRolloverOutputPath(e.target.value)}
                    placeholder="Bấm “Chọn nơi lưu…” để tạo file mới…"
                    autoComplete="off"
                    spellCheck={false}
                    className="font-mono text-xs bg-background"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="shrink-0"
                    onClick={() => void handlePickRolloverOutput()}
                  >
                    <FolderOpen strokeWidth={1.75} aria-hidden="true" />
                    Chọn nơi lưu…
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          {rolloverError ? (
            <Alert variant="destructive">
              <AlertCircle strokeWidth={1.75} aria-hidden="true" />
              <AlertDescription>{rolloverError}</AlertDescription>
            </Alert>
          ) : null}

          <DialogFooter>
            <Button
              variant="outline"
              disabled={rolloverSaving}
              onClick={() => setRolloverOpen(false)}
            >
              Hủy
            </Button>
            <Button
              disabled={
                rolloverLoading ||
                rolloverSaving ||
                !rolloverPreview ||
                rolloverPreview.alreadyExists
              }
              onClick={() => void handleConfirmRollover()}
            >
              {rolloverSaving ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <CalendarPlus strokeWidth={1.75} aria-hidden="true" />
              )}
              Xác nhận tạo tháng {rolloverPreview?.targetMonth ?? ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
