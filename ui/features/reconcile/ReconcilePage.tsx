import { Check, FileClock, X } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Step1Import } from "@/features/reconcile/Step1Import";
import { Step2Workspace } from "@/features/reconcile/Step2Workspace";
import { Step3Export } from "@/features/reconcile/Step3Export";
import { api } from "@/lib/tauri";
import { cn } from "@/lib/utils";
import { useReconcileStore } from "@/store/useReconcileStore";

const STEPS = [
  { id: 1 as const, label: "Nhập file & Nguồn", sub: "5 đầu vào báo cáo" },
  { id: 2 as const, label: "Đối chiếu & Xử lý", sub: "Sửa tay & Cảnh báo" },
  { id: 3 as const, label: "Chốt & Xuất Excel", sub: "Lưu SQLite & File" },
];

export function ReconcilePage() {
  const step = useReconcileStore((s) => s.step);
  const setStep = useReconcileStore((s) => s.setStep);
  const result = useReconcileStore((s) => s.result);
  const hasDraftBanner = useReconcileStore((s) => s.hasDraftBanner);
  const hydrateFromDraft = useReconcileStore((s) => s.hydrateFromDraft);
  const clearDraftBanner = useReconcileStore((s) => s.clearDraftBanner);

  const handleRestoreDraft = async () => {
    const draft = await api.loadLatestDraft();
    if (draft) await hydrateFromDraft(draft);
  };

  return (
    <div className="space-y-4">
      {hasDraftBanner ? (
        <Alert variant="warning" className="max-w-6xl mx-auto">
          <FileClock />
          <AlertTitle>Phát hiện bản nháp chưa chốt</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2 w-full">
            <span>
              Tiếp tục làm việc trên phiên đối chiếu đang lưu nháp lần trước?
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                size="sm"
                className="h-7 text-xs bg-brand-gold text-white hover:opacity-90"
                onClick={() => void handleRestoreDraft()}
              >
                Khôi phục bản nháp
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={clearDraftBanner}
              >
                <X className="size-3.5" />
                Bỏ qua
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}

      {/* Sleek Segmented Stepper */}
      <nav
        aria-label="Quy trình đối chiếu 3 bước"
        className="max-w-3xl mx-auto rounded-xl border border-border/80 bg-card p-1.5 shadow-xs flex items-center gap-1.5"
      >
        {STEPS.map((s, idx) => {
          const isCurrent = step === s.id;
          const isDone = step > s.id;
          const clickable = s.id === 1 || Boolean(result);
          return (
            <div key={s.id} className="flex-1 flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                disabled={!clickable}
                onClick={() => clickable && setStep(s.id)}
                aria-current={isCurrent ? "step" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-left transition-all w-full min-w-0 border",
                  isCurrent &&
                    "bg-primary text-primary-foreground border-primary shadow-xs",
                  isDone &&
                    !isCurrent &&
                    "bg-emerald-50/80 text-emerald-900 border-emerald-200 hover:bg-emerald-100/80 dark:bg-emerald-950/35 dark:text-emerald-200 dark:border-emerald-800/60 dark:hover:bg-emerald-950/55",
                  !isCurrent &&
                    !isDone &&
                    "bg-transparent text-muted-foreground border-transparent hover:bg-muted/70",
                  !clickable && "opacity-50 cursor-not-allowed hover:bg-transparent",
                )}
              >
                <span
                  className={cn(
                    "size-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 tabular-nums",
                    isCurrent && "bg-brand-gold text-white",
                    isDone &&
                      !isCurrent &&
                      "bg-emerald-600 text-white dark:bg-emerald-500",
                    !isCurrent &&
                      !isDone &&
                      "bg-muted text-muted-foreground border border-border",
                  )}
                >
                  {isDone ? <Check className="size-3.5" /> : s.id}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold leading-tight truncate">
                    {s.label}
                  </div>
                  <div
                    className={cn(
                      "text-[10px] leading-tight truncate mt-0.5 hidden sm:block",
                      isCurrent
                        ? "text-primary-foreground/75"
                        : isDone
                          ? "text-emerald-800/80 dark:text-emerald-300/80"
                          : "text-muted-foreground",
                    )}
                  >
                    {s.sub}
                  </div>
                </div>
              </button>
              {idx < STEPS.length - 1 ? (
                <div
                  aria-hidden="true"
                  className={cn(
                    "w-4 h-px shrink-0 hidden sm:block",
                    step > s.id ? "bg-emerald-400" : "bg-border",
                  )}
                />
              ) : null}
            </div>
          );
        })}
      </nav>

      {step === 1 ? <Step1Import /> : null}
      {step === 2 ? <Step2Workspace /> : null}
      {step === 3 ? <Step3Export /> : null}
    </div>
  );
}
