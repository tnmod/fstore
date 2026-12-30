import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  ArrowDownToLine,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  History,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TRANSITION_FAST } from "@/lib/motion";
import { cn } from "@/lib/utils";
import {
  formatMb,
  formatReleaseDateVn,
  type AppReleaseItem,
  type ReleaseAction,
} from "@/lib/updater";
import { useUpdaterStore } from "@/store/useUpdaterStore";

function getInstallingLabel(
  action: ReleaseAction | null,
  version: string | null,
): string {
  const v = version ? `v${version}` : "phiên bản mới";
  if (action === "downgrade") return `Đang hạ cấp xuống ${v}`;
  if (action === "select") return `Đang chuyển sang ${v}`;
  return `Đang cập nhật lên ${v}`;
}

export function UpdateDialog() {
  const dialogOpen = useUpdaterStore((s) => s.dialogOpen);
  const currentVersion = useUpdaterStore((s) => s.currentVersion);
  const latestVersion = useUpdaterStore((s) => s.latestVersion);
  const hasUpdate = useUpdaterStore((s) => s.hasUpdate);
  const rollbackFloorVersion = useUpdaterStore((s) => s.rollbackFloorVersion);
  const releases = useUpdaterStore((s) => s.releases);
  const isLoadingList = useUpdaterStore((s) => s.isLoadingList);
  const listError = useUpdaterStore((s) => s.listError);
  const lastCheckedAt = useUpdaterStore((s) => s.lastCheckedAt);

  const installStatus = useUpdaterStore((s) => s.installStatus);
  const installingVersion = useUpdaterStore((s) => s.installingVersion);
  const installingAction = useUpdaterStore((s) => s.installingAction);
  const installError = useUpdaterStore((s) => s.installError);
  const downloadedBytes = useUpdaterStore((s) => s.downloadedBytes);
  const totalBytes = useUpdaterStore((s) => s.totalBytes);
  const percent = useUpdaterStore((s) => s.percent);

  const refreshReleases = useUpdaterStore((s) => s.refreshReleases);
  const installRelease = useUpdaterStore((s) => s.installRelease);
  const closeDialog = useUpdaterStore((s) => s.closeDialog);

  const [expandedVersion, setExpandedVersion] = useState<string | null>(null);
  const [confirmDowngradeVersion, setConfirmDowngradeVersion] = useState<
    string | null
  >(null);
  const [showUpToDateCheck, setShowUpToDateCheck] = useState(false);
  const refreshTimerRef = useRef<number | null>(null);

  const isBusy =
    installStatus === "downloading" || installStatus === "installing";

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current != null) {
        window.clearTimeout(refreshTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!dialogOpen) {
      setConfirmDowngradeVersion(null);
      setShowUpToDateCheck(false);
      if (refreshTimerRef.current != null) {
        window.clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
      return;
    }
    if (hasUpdate && latestVersion) {
      setExpandedVersion((prev) => prev ?? latestVersion);
    }
  }, [dialogOpen, hasUpdate, latestVersion]);

  const handleManualRefresh = async () => {
    setShowUpToDateCheck(false);
    if (refreshTimerRef.current != null) {
      window.clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
    const res = await refreshReleases({ manual: true });
    if (res.ok && res.isUpToDate) {
      setShowUpToDateCheck(true);
      refreshTimerRef.current = window.setTimeout(() => {
        setShowUpToDateCheck(false);
        refreshTimerRef.current = null;
      }, 1600);
    }
  };

  const lastCheckedTime = lastCheckedAt
    ? new Date(lastCheckedAt).toLocaleTimeString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : null;

  const progressText =
    installStatus === "installing"
      ? "Đang cài đặt và khởi động lại…"
      : totalBytes && totalBytes > 0
        ? `${formatMb(downloadedBytes)} / ${formatMb(totalBytes)}`
        : downloadedBytes > 0
          ? `Đã tải ${formatMb(downloadedBytes)}`
          : "Đang bắt đầu tải…";

  const handleActionClick = (item: AppReleaseItem) => {
    if (!item.canInstall || isBusy) return;
    if (item.action === "downgrade") {
      setConfirmDowngradeVersion(item.version);
      return;
    }
    setConfirmDowngradeVersion(null);
    void installRelease(item);
  };

  return (
    <Dialog
      open={dialogOpen}
      onOpenChange={(open) => {
        if (!open) closeDialog();
      }}
    >
      <DialogContent
        showCloseButton={!isBusy}
        onEscapeKeyDown={(e) => {
          if (isBusy) e.preventDefault();
        }}
        onPointerDownOutside={(e) => {
          if (isBusy) e.preventDefault();
        }}
        onInteractOutside={(e) => {
          if (isBusy) e.preventDefault();
        }}
        className="sm:max-w-lg gap-3.5"
      >
        <DialogHeader className="pr-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className="size-8 rounded-md border border-border bg-muted flex items-center justify-center shrink-0"
              >
                <History
                  strokeWidth={1.75}
                  className="size-4 text-foreground"
                />
              </span>
              <div className="min-w-0">
                <DialogTitle className="text-[15px]">
                  Phiên bản ứng dụng
                </DialogTitle>
                <DialogDescription className="text-xs font-mono tabular-nums mt-0.5">
                  {isLoadingList
                    ? "Đang kiểm tra phiên bản mới…"
                    : !hasUpdate &&
                        latestVersion &&
                        currentVersion === latestVersion
                      ? `Phiên bản hiện tại v${currentVersion} · Đã là bản mới nhất${lastCheckedTime ? ` · Cập nhật lúc ${lastCheckedTime}` : ""}`
                      : hasUpdate && latestVersion
                        ? `Đang dùng v${currentVersion} · Có bản mới v${latestVersion}${lastCheckedTime ? ` · Cập nhật lúc ${lastCheckedTime}` : ""}`
                        : `Đang dùng v${currentVersion}${lastCheckedTime ? ` · Cập nhật lúc ${lastCheckedTime}` : ""}`}
                </DialogDescription>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className={cn(
                "size-7 shrink-0",
                showUpToDateCheck &&
                  "border-emerald-300 text-emerald-600 dark:border-emerald-800 dark:text-emerald-400",
              )}
              disabled={isLoadingList || isBusy}
              onClick={() => void handleManualRefresh()}
              title={
                isLoadingList
                  ? "Đang kiểm tra…"
                  : showUpToDateCheck
                    ? "Đang dùng phiên bản mới nhất"
                    : "Làm mới danh sách phiên bản"
              }
              aria-label="Làm mới danh sách phiên bản"
            >
              {showUpToDateCheck && !isLoadingList ? (
                <Check
                  strokeWidth={2}
                  className="size-3.5 animate-in zoom-in-75 duration-150"
                />
              ) : (
                <RefreshCw
                  strokeWidth={1.75}
                  className={cn("size-3.5", isLoadingList && "animate-spin")}
                />
              )}
            </Button>
          </div>
        </DialogHeader>

        {/* Active download/install banner */}
        {isBusy ? (
          <div
            aria-live="polite"
            className="rounded-md border border-border bg-muted/40 px-3 py-2.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground inline-flex items-center gap-1.5">
                <Loader2
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="size-3.5 animate-spin"
                />
                {getInstallingLabel(installingAction, installingVersion)}
              </span>
              {percent != null ? (
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {percent}%
                </span>
              ) : null}
            </div>
            <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden border border-border/60">
              <div
                className={
                  percent != null
                    ? "h-full bg-foreground transition-[width] duration-150 ease-out"
                    : "h-full w-1/3 bg-foreground animate-pulse"
                }
                style={percent != null ? { width: `${percent}%` } : undefined}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
              <span>{progressText}</span>
              <span>Không đóng cửa sổ</span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Dữ liệu đã được sao lưu tự động. Vui lòng giữ nguyên cửa sổ cho
              đến khi ứng dụng tự khởi động lại.
            </p>
          </div>
        ) : null}

        {installStatus === "error" && installError ? (
          <Alert variant="destructive">
            <AlertCircle strokeWidth={1.75} aria-hidden="true" />
            <AlertDescription>{installError}</AlertDescription>
          </Alert>
        ) : null}

        {/* Version List */}
        {isLoadingList && releases.length === 0 ? (
          <div className="space-y-2 py-1" aria-label="Đang tải danh sách">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-16 rounded-md border border-border bg-muted/40 animate-pulse"
              />
            ))}
          </div>
        ) : listError && releases.length === 0 ? (
          <div className="rounded-md border border-border bg-background px-4 py-5 space-y-3 text-center">
            <AlertCircle
              strokeWidth={1.75}
              aria-hidden="true"
              className="size-5 text-muted-foreground mx-auto"
            />
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              {listError}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleManualRefresh()}
            >
              <RefreshCw strokeWidth={1.75} className="size-3.5" />
              Thử lại
            </Button>
          </div>
        ) : releases.length === 0 ? (
          <div className="rounded-md border border-border bg-background px-4 py-6 text-center text-xs text-muted-foreground">
            Chưa có phiên bản phát hành nào trên máy chủ cập nhật.
          </div>
        ) : (
          <div
            className={cn(
              "max-h-[380px] overflow-y-auto pr-1 space-y-2 transition-opacity duration-150",
              isLoadingList && "opacity-55 pointer-events-none",
            )}
          >
            {listError ? (
              <Alert variant="destructive" className="py-2">
                <AlertCircle strokeWidth={1.75} aria-hidden="true" />
                <AlertDescription className="text-[11px]">
                  {listError}
                </AlertDescription>
              </Alert>
            ) : null}
            {releases.map((item) => {
              const formattedDate = formatReleaseDateVn(item.publishedAt);
              const isExpanded = expandedVersion === item.version;
              const isConfirming = confirmDowngradeVersion === item.version;
              const hasNotes = item.body.trim().length > 0;
              const isDowngradeBlocked =
                item.action === "downgrade" && !item.canInstall;

              return (
                <div
                  key={item.version}
                  className={cn(
                    "rounded-md border bg-background transition-colors",
                    item.isCurrent
                      ? "border-foreground/30 bg-muted/20"
                      : item.isLatest && item.action === "update"
                        ? "border-emerald-300/90 dark:border-emerald-800/80"
                        : "border-border",
                  )}
                >
                  <div className="px-3 py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center flex-wrap gap-1.5">
                        <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                          v{item.version}
                        </span>
                        {item.isLatest ? (
                          <Badge className="h-4 px-1.5 text-[10px] font-medium bg-emerald-600 text-white hover:bg-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border dark:border-emerald-800">
                            Mới nhất
                          </Badge>
                        ) : null}
                        {formattedDate ? (
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            {formattedDate}
                          </span>
                        ) : null}
                      </div>

                      {isDowngradeBlocked && item.blockedReason ? (
                        <p className="text-[11px] text-muted-foreground leading-snug">
                          {item.blockedReason}
                        </p>
                      ) : null}

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedVersion(isExpanded ? null : item.version)
                        }
                        className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 rounded"
                      >
                        {isExpanded ? (
                          <ChevronUp strokeWidth={1.75} className="size-3" />
                        ) : (
                          <ChevronDown strokeWidth={1.75} className="size-3" />
                        )}
                        <span>{isExpanded ? "Ẩn" : "Xem thay đổi"}</span>
                      </button>
                    </div>

                    {/* Exact required action labels */}
                    <div className="shrink-0 pt-0.5">
                      {item.action === "current" ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/60 text-foreground text-[11px] font-medium px-2.5 h-7">
                          <Check
                            strokeWidth={2}
                            aria-hidden="true"
                            className="size-3 text-emerald-600 dark:text-emerald-400"
                          />
                          Đang dùng
                        </span>
                      ) : item.action === "update" ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleActionClick(item)}
                          className="h-7 px-2.5 text-xs"
                        >
                          <Download strokeWidth={1.75} className="size-3" />
                          Cập nhật
                        </Button>
                      ) : item.action === "select" ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleActionClick(item)}
                          className="h-7 px-2.5 text-xs"
                        >
                          Chọn
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isBusy || !item.canInstall}
                          onClick={() => handleActionClick(item)}
                          className="h-7 px-2.5 text-xs"
                          title={item.blockedReason ?? undefined}
                        >
                          {item.canInstall ? (
                            <ArrowDownToLine
                              strokeWidth={1.75}
                              className="size-3"
                            />
                          ) : (
                            <Lock strokeWidth={1.75} className="size-3" />
                          )}
                          Hạ cấp
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Inline Downgrade Confirmation */}
                  <AnimatePresence initial={false}>
                    {isConfirming && !isBusy ? (
                      <motion.div
                        key={`confirm-${item.version}`}
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={TRANSITION_FAST}
                        className="mx-3 mb-2.5 rounded-md border border-[var(--diff-surplus-border)] bg-[var(--diff-surplus-bg)] px-2.5 py-2 flex items-center justify-between gap-2"
                      >
                        <span className="text-[11px] text-[var(--diff-surplus-fg)] leading-snug">
                          Sao lưu dữ liệu và hạ cấp xuống{" "}
                          <strong className="font-mono tabular-nums">
                            v{item.version}
                          </strong>
                          ?
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-6 px-2 text-[11px]"
                            onClick={() => setConfirmDowngradeVersion(null)}
                          >
                            Hủy
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            className="h-6 px-2 text-[11px]"
                            onClick={() => {
                              setConfirmDowngradeVersion(null);
                              void installRelease(item);
                            }}
                          >
                            Xác nhận
                          </Button>
                        </div>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>

                  {/* Expandable Release Notes */}
                  <AnimatePresence initial={false}>
                    {isExpanded ? (
                      <motion.div
                        key={`notes-${item.version}`}
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={TRANSITION_FAST}
                        className="border-t border-border px-3 py-2 bg-muted/20 text-[11px] text-foreground whitespace-pre-wrap leading-relaxed select-text"
                      >
                        {hasNotes
                          ? item.body.trim()
                          : "Cải thiện hiệu năng và sửa một số lỗi nhỏ."}
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        )}

        <DialogFooter className="sm:justify-between items-center gap-2 border-t border-border pt-2.5">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground leading-tight">
            <ShieldCheck
              strokeWidth={1.75}
              aria-hidden="true"
              className="size-3.5 shrink-0"
            />
            <span>
              Tự động sao lưu dữ liệu trước khi đổi phiên bản · Hỗ trợ hạ cấp từ{" "}
              <span className="font-mono tabular-nums">
                v{rollbackFloorVersion}
              </span>
            </span>
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isBusy}
            onClick={closeDialog}
          >
            Đóng
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
