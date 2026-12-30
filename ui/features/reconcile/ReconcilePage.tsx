import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { FileClock, X } from "lucide-react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Step1Import } from "@/features/reconcile/Step1Import";
import { Step2Workspace } from "@/features/reconcile/Step2Workspace";
import { Step3Export } from "@/features/reconcile/Step3Export";
import { extractErrorMessage } from "@/lib/format";
import { TRANSITION_BASE, TRANSITION_FAST } from "@/lib/motion";
import { api } from "@/lib/tauri";
import { cn } from "@/lib/utils";
import { useReconcileStore } from "@/store/useReconcileStore";

export function ReconcilePage() {
  const step = useReconcileStore((s) => s.step);
  const hasDraftBanner = useReconcileStore((s) => s.hasDraftBanner);
  const hydrateFromDraft = useReconcileStore((s) => s.hydrateFromDraft);
  const clearDraftBanner = useReconcileStore((s) => s.clearDraftBanner);

  const prevStepRef = useRef(step);
  const dir = step >= prevStepRef.current ? 1 : -1;

  useEffect(() => {
    prevStepRef.current = step;
  }, [step]);

  const handleRestoreDraft = async () => {
    try {
      const draft = await api.loadLatestDraft();
      if (draft) {
        await hydrateFromDraft(draft);
        toast.success("Đã khôi phục bản nháp gần nhất");
      } else {
        clearDraftBanner();
        toast.info("Không tìm thấy bản nháp nào");
      }
    } catch (err) {
      toast.error(extractErrorMessage(err));
    }
  };

  return (
    <div
      className={cn(
        "flex flex-col gap-3",
        step === 2 && "flex-1 min-h-0",
      )}
    >
      <AnimatePresence initial={false}>
        {hasDraftBanner ? (
          <motion.div
            key="draft-banner"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={TRANSITION_FAST}
            className="w-full max-w-5xl mx-auto shrink-0"
          >
            <Alert variant="warning">
              <FileClock strokeWidth={1.75} aria-hidden="true" />
              <AlertTitle>Bạn có bản nháp chưa hoàn tất</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2 w-full">
                <span>Tiếp tục làm việc từ lần trước?</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    size="sm"
                    onClick={() => void handleRestoreDraft()}
                  >
                    Tiếp tục làm
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={clearDraftBanner}
                  >
                    <X strokeWidth={1.75} aria-hidden="true" />
                    Để sau
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={step}
          initial={{ opacity: 0, x: dir * 8 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: dir * -6 }}
          transition={TRANSITION_BASE}
          className={cn("w-full", step === 2 && "flex-1 min-h-0 flex flex-col")}
        >
          {step === 1 ? <Step1Import /> : null}
          {step === 2 ? <Step2Workspace /> : null}
          {step === 3 ? <Step3Export /> : null}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
