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
  { id: 1 as const, label: "Nhập file & Nguồn" },
  { id: 2 as const, label: "Đối chiếu & Xử lý" },
  { id: 3 as const, label: "Chốt & Xuất Excel" },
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
      {/* Draft recovery banner */}
      {hasDraftBanner ? (
        <Alert variant="warning" className="max-w-6xl mx-auto">
          <FileClock />
          <AlertTitle>Phát hiện bản nháp chưa chốt</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2 w-full">
            <span>
              Bạn có muốn tiếp tục làm việc trên phiên đối chiếu đang lưu nháp
              lần trước không?
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                size="sm"
                className="h-7 text-xs bg-amber-700 hover:bg-amber-800 text-white"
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

      {/* Horizontal Stepper */}
      <div className="max-w-3xl mx-auto flex items-center justify-between gap-2">
        {STEPS.map((s, idx) => {
          const isCurrent = step === s.id;
          const isDone = step > s.id;
          const clickable = s.id === 1 || Boolean(result);
          return (
            <div key={s.id} className="flex-1 flex items-center gap-2">
              <button
                type="button"
                disabled={!clickable}
                onClick={() => clickable && setStep(s.id)}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors w-full border",
                  isCurrent &&
                    "bg-slate-900 text-white border-slate-900 shadow-xs",
                  isDone &&
                    !isCurrent &&
                    "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100",
                  !isCurrent &&
                    !isDone &&
                    "bg-card text-muted-foreground border-border",
                  !clickable && "opacity-60 cursor-not-allowed",
                )}
              >
                <span
                  className={cn(
                    "size-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0",
                    isCurrent && "bg-amber-400 text-slate-950",
                    isDone && !isCurrent && "bg-emerald-600 text-white",
                    !isCurrent && !isDone && "bg-muted text-muted-foreground",
                  )}
                >
                  {isDone ? <Check className="size-3" /> : s.id}
                </span>
                <span className="truncate">{s.label}</span>
              </button>
              {idx < STEPS.length - 1 ? (
                <div className="w-4 h-px bg-border shrink-0 hidden sm:block" />
              ) : null}
            </div>
          );
        })}
      </div>

      {step === 1 ? <Step1Import /> : null}
      {step === 2 ? <Step2Workspace /> : null}
      {step === 3 ? <Step3Export /> : null}
    </div>
  );
}
