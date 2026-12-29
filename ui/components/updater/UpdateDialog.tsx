import {
  AlertCircle,
  ArrowRight,
  Download,
  Loader2,
  Sparkles,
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
import { formatMb, formatReleaseDateVn } from "@/lib/updater";
import { useUpdaterStore } from "@/store/useUpdaterStore";

export function UpdateDialog() {
  const dialogOpen = useUpdaterStore((s) => s.dialogOpen);
  const currentVersion = useUpdaterStore((s) => s.currentVersion);
  const availableVersion = useUpdaterStore((s) => s.availableVersion);
  const releaseDate = useUpdaterStore((s) => s.releaseDate);
  const releaseNotes = useUpdaterStore((s) => s.releaseNotes);
  const status = useUpdaterStore((s) => s.status);
  const downloadedBytes = useUpdaterStore((s) => s.downloadedBytes);
  const totalBytes = useUpdaterStore((s) => s.totalBytes);
  const percent = useUpdaterStore((s) => s.percent);
  const errorMessage = useUpdaterStore((s) => s.errorMessage);
  const downloadAndInstallUpdate = useUpdaterStore(
    (s) => s.downloadAndInstallUpdate,
  );
  const closeDialog = useUpdaterStore((s) => s.closeDialog);

  const isBusy = status === "downloading" || status === "installing";
  const formattedDate = formatReleaseDateVn(releaseDate);

  const progressText =
    status === "installing"
      ? "Đang cài đặt và khởi động lại…"
      : totalBytes && totalBytes > 0
        ? `${formatMb(downloadedBytes)} / ${formatMb(totalBytes)}`
        : downloadedBytes > 0
          ? `Đã tải ${formatMb(downloadedBytes)}`
          : "Đang bắt đầu tải…";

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
        className="sm:max-w-md"
      >
        <DialogHeader>
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-7 rounded-md border border-border bg-muted flex items-center justify-center shrink-0"
            >
              <Sparkles strokeWidth={1.75} className="size-3.5 text-foreground" />
            </span>
            <div className="min-w-0">
              <DialogTitle>Có bản cập nhật mới</DialogTitle>
              <DialogDescription>
                {formattedDate
                  ? `Phát hành ngày ${formattedDate}`
                  : "Phiên bản mới đã sẵn sàng để cài đặt."}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Version transition strip */}
        <div className="rounded-md border border-border bg-background px-3 py-2 flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">Phiên bản</span>
          <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
            <Badge variant="outline" className="font-mono font-normal">
              v{currentVersion}
            </Badge>
            <ArrowRight
              strokeWidth={1.75}
              aria-hidden="true"
              className="size-3 text-muted-foreground"
            />
            <Badge className="font-mono font-semibold bg-foreground text-background hover:bg-foreground">
              v{availableVersion ?? "?"}
            </Badge>
          </div>
        </div>

        {/* Changelog */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-muted-foreground">
            Nội dung thay đổi
          </div>
          <div className="max-h-44 overflow-y-auto rounded-md border border-border bg-background px-3 py-2.5 text-xs text-foreground whitespace-pre-wrap leading-relaxed">
            {releaseNotes?.trim()
              ? releaseNotes.trim()
              : "Cải thiện hiệu năng và sửa một số lỗi nhỏ."}
          </div>
        </div>

        {/* Progress Bar */}
        {isBusy ? (
          <div className="space-y-1.5" aria-live="polite">
            <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
              <span className="text-muted-foreground inline-flex items-center gap-1.5">
                <Loader2
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="size-3 animate-spin"
                />
                {progressText}
              </span>
              {percent != null ? (
                <span className="font-mono font-semibold text-foreground">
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
            <p className="text-[10px] text-muted-foreground">
              Vui lòng giữ nguyên cửa sổ cho đến khi ứng dụng tự khởi động lại.
            </p>
          </div>
        ) : null}

        {status === "error" && errorMessage ? (
          <Alert variant="destructive">
            <AlertCircle strokeWidth={1.75} aria-hidden="true" />
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        ) : null}

        <DialogFooter>
          <Button
            variant="outline"
            disabled={isBusy}
            onClick={closeDialog}
          >
            Để sau
          </Button>
          <Button
            disabled={isBusy}
            onClick={() => void downloadAndInstallUpdate()}
          >
            {isBusy ? (
              <Loader2
                strokeWidth={1.75}
                aria-hidden="true"
                className="animate-spin"
              />
            ) : (
              <Download strokeWidth={1.75} aria-hidden="true" />
            )}
            {status === "installing"
              ? "Đang cài đặt…"
              : status === "downloading"
                ? "Đang tải về…"
                : "Cập nhật ngay"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
