import { useRef, useState } from "react";
import {
  Check,
  ChevronRight,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { VnDateInput } from "@/components/ui/vn-date-input";
import { formatDateTimeVn } from "@/lib/format";
import { useSlidingIndicator } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useNavigationStore } from "@/store/useNavigationStore";
import { useReconcileStore } from "@/store/useReconcileStore";

const ROUTE_TITLES = {
  reconcile: "Đối chiếu hàng bán",
  config: "Danh mục",
  history: "Lịch sử",
} as const;

const STEPS = [
  { id: 1 as const, label: "Chọn file" },
  { id: 2 as const, label: "Đối chiếu" },
  { id: 3 as const, label: "Xuất dữ liệu" },
];

export function Header() {
  const { activeRoute, sidebarCollapsed, toggleSidebar } = useNavigationStore();
  const reconcileDate = useReconcileStore((s) => s.reconcileDate);
  const setReconcileDate = useReconcileStore((s) => s.setReconcileDate);
  const step = useReconcileStore((s) => s.step);
  const setStep = useReconcileStore((s) => s.setStep);
  const isSavingDraft = useReconcileStore((s) => s.isSavingDraft);
  const draftSavedAt = useReconcileStore((s) => s.draftSavedAt);
  const result = useReconcileStore((s) => s.result);
  const resetSession = useReconcileStore((s) => s.resetSession);

  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const { containerRef: stepNavRef, indicatorStyle: stepPillStyle } =
    useSlidingIndicator(activeRoute === "reconcile" ? step : null);
  const prevStepRef = useRef(step);
  const stepChangedRef = useRef(false);
  if (step !== prevStepRef.current) {
    stepChangedRef.current = true;
    prevStepRef.current = step;
  }

  const handleConfirmReset = () => {
    resetSession();
    setConfirmResetOpen(false);
    toast.info("Đã bắt đầu lượt đối chiếu mới");
  };

  return (
    <>
      <header className="h-12 shrink-0 border-b border-border bg-card px-3.5 flex items-center justify-between gap-3">
        {/* Left: Sidebar Toggle + Store + Date / Title */}
        <div className="flex items-center gap-2.5 min-w-0">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 shrink-0"
                onClick={toggleSidebar}
                aria-label={
                  sidebarCollapsed ? "Mở menu" : "Thu gọn menu"
                }
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="size-4"
                  />
                ) : (
                  <PanelLeftClose
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="size-4"
                  />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {sidebarCollapsed ? "Mở menu" : "Thu gọn menu"}
            </TooltipContent>
          </Tooltip>

          <span
            aria-hidden="true"
            className="h-4 w-px bg-border shrink-0 hidden sm:block"
          />

          {activeRoute === "reconcile" ? (
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-[13px] font-semibold tracking-tight truncate">
                {ROUTE_TITLES.reconcile}
              </h1>
              <span
                aria-hidden="true"
                className="text-border hidden sm:inline"
              >
                /
              </span>
              <label className="sr-only" htmlFor="header-reconcile-date">
                Ngày đối chiếu
              </label>
              <VnDateInput
                id="header-reconcile-date"
                value={reconcileDate}
                onChange={setReconcileDate}
                disabled={step !== 1}
                title={
                  step !== 1
                    ? "Quay lại Bước 1 để thay đổi ngày đối chiếu"
                    : undefined
                }
                ariaLabel="Ngày đối chiếu (DD/MM/YYYY)"
              />
            </div>
          ) : (
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-[13px] font-semibold tracking-tight truncate">
                {ROUTE_TITLES[activeRoute]}
              </h1>
            </div>
          )}
        </div>

        {/* Center: Inline 3-step Progress Indicator */}
        {activeRoute === "reconcile" ? (
          <nav
            ref={stepNavRef}
            aria-label="Quy trình đối chiếu 3 bước"
            className="relative hidden md:flex items-center gap-0.5 lg:gap-1 shrink-0"
          >
            <span
              aria-hidden="true"
              style={stepPillStyle}
              className="absolute top-0 left-0 rounded-md bg-muted pointer-events-none"
            />
            {STEPS.map((s, idx) => {
              const isCurrent = step === s.id;
              const isDone = step > s.id;
              const clickable = s.id === 1 || Boolean(result);

              return (
                <div key={s.id} className="z-10 flex items-center gap-1">
                  <button
                    type="button"
                    disabled={!clickable}
                    data-indicator-active={isCurrent ? "true" : undefined}
                    onClick={() => clickable && setStep(s.id)}
                    aria-current={isCurrent ? "step" : undefined}
                    className={cn(
                      "relative inline-flex items-center gap-1.5 rounded-md px-1.5 lg:px-2 py-1 text-xs transition-colors duration-[120ms] ease-[var(--ease-out)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
                      isCurrent && "text-foreground font-medium",
                      isDone &&
                        !isCurrent &&
                        "text-muted-foreground hover:text-foreground hover:bg-muted/60",
                      !isCurrent &&
                        !isDone &&
                        "text-muted-foreground hover:text-foreground hover:bg-muted/60",
                      !clickable &&
                        "opacity-45 cursor-not-allowed hover:bg-transparent hover:text-muted-foreground",
                    )}
                  >
                    <span
                      className={cn(
                        "relative z-10 size-4 rounded-full inline-flex items-center justify-center text-[10px] font-semibold tabular-nums leading-none transition-colors duration-[120ms] ease-[var(--ease-out)]",
                        isCurrent && "bg-foreground text-background",
                        isDone &&
                          !isCurrent &&
                          "bg-[var(--diff-ok-fg)] text-white",
                        !isCurrent &&
                          !isDone &&
                          "border border-border text-muted-foreground bg-card",
                      )}
                    >
                      {isDone ? (
                        <Check
                          strokeWidth={2.5}
                          aria-hidden="true"
                          className={cn(
                            "size-2.5",
                            stepChangedRef.current && "motion-icon-pop",
                          )}
                        />
                      ) : (
                        s.id
                      )}
                    </span>
                    <span className="relative z-10 whitespace-nowrap">
                      {s.label}
                    </span>
                  </button>
                  {idx < STEPS.length - 1 ? (
                    <ChevronRight
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="size-3.5 text-muted-foreground/50 shrink-0"
                    />
                  ) : null}
                </div>
              );
            })}
          </nav>
        ) : null}

        {/* Right: Save Status + Reset + Theme */}
        <div className="flex items-center gap-1.5 shrink-0">
          {activeRoute === "reconcile" ? (
            <>
              {isSavingDraft ? (
                <span
                  aria-live="polite"
                  className="hidden xl:inline-flex items-center gap-1 text-[11px] text-muted-foreground px-1.5"
                >
                  <Loader2
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="size-3 animate-spin"
                  />
                  Đang lưu…
                </span>
              ) : draftSavedAt ? (
                <span
                  aria-live="polite"
                  className="hidden xl:inline-flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums px-1.5"
                >
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-[var(--diff-ok-fg)]"
                  />
                  Đã lưu nháp · {formatDateTimeVn(draftSavedAt)}
                </span>
              ) : null}

              {result ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs px-2.5"
                  onClick={() => setConfirmResetOpen(true)}
                >
                  <RotateCcw
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="size-3"
                  />
                  <span className="hidden sm:inline">Làm mới</span>
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      </header>

      <Dialog open={confirmResetOpen} onOpenChange={setConfirmResetOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Bắt đầu lượt đối chiếu mới?</DialogTitle>
            <DialogDescription>
              Dữ liệu chưa xuất trên màn hình sẽ được xóa để bạn chọn bộ file
              khác. Các ngày đã lưu trong <strong>Lịch sử</strong> vẫn được giữ
              nguyên.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setConfirmResetOpen(false)}
            >
              Hủy
            </Button>
            <Button onClick={handleConfirmReset}>Bắt đầu mới</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
