import {
  CheckCircle2,
  Loader2,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Sun,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatDateTimeVn, formatDateVn } from "@/lib/format";
import { useNavigationStore } from "@/store/useNavigationStore";
import { useReconcileStore } from "@/store/useReconcileStore";
import { useThemeStore } from "@/store/useThemeStore";

const ROUTE_TITLES = {
  reconcile: {
    title: "Đối chiếu chênh lệch hàng bán",
    subtitle: "Tồn trước + Tổng hợp nhập − Bán POS − Xuất hủy − Tồn cuối ngày",
  },
  config: {
    title: "Danh mục & Quy tắc SKU",
    subtitle:
      "Master List, ánh xạ mã tương đương (Alias) và quy tắc lọc tự động",
  },
  history: {
    title: "Lịch sử đối chiếu",
    subtitle:
      "Xem lại các phiên đã chốt, xuất lại báo cáo hoặc mở lại để chỉnh sửa",
  },
} as const;

export function Header() {
  const { activeRoute, sidebarCollapsed, toggleSidebar } = useNavigationStore();
  const reconcileDate = useReconcileStore((s) => s.reconcileDate);
  const sourceMode = useReconcileStore((s) => s.sourceMode);
  const isSavingDraft = useReconcileStore((s) => s.isSavingDraft);
  const draftSavedAt = useReconcileStore((s) => s.draftSavedAt);
  const result = useReconcileStore((s) => s.result);
  const resetSession = useReconcileStore((s) => s.resetSession);
  const { resolvedTheme, toggleTheme } = useThemeStore();

  const meta = ROUTE_TITLES[activeRoute];

  return (
    <header className="h-14 shrink-0 border-b border-border/80 bg-card/85 backdrop-blur-sm px-4 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-8 shrink-0 text-muted-foreground hover:text-foreground"
              onClick={toggleSidebar}
              aria-label={
                sidebarCollapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên"
              }
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="size-4" />
              ) : (
                <PanelLeftClose className="size-4" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {sidebarCollapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên"}
          </TooltipContent>
        </Tooltip>

        <div className="min-w-0">
          <h1 className="text-[15px] font-semibold tracking-tight leading-tight truncate">
            {meta.title}
          </h1>
          <p className="text-[11px] text-muted-foreground truncate hidden sm:block leading-tight mt-0.5">
            {meta.subtitle}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {activeRoute === "reconcile" ? (
          <>
            <Badge
              variant="outline"
              className="tabular-nums font-medium h-7 px-2.5 hidden md:inline-flex"
            >
              {formatDateVn(reconcileDate)}
            </Badge>
            <Badge
              variant="secondary"
              className="h-7 px-2.5 font-medium hidden lg:inline-flex"
            >
              {sourceMode === "excel" ? "Excel tháng" : "SQLite"}
            </Badge>

            {isSavingDraft ? (
              <span className="hidden xl:inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                <Loader2 className="size-3 animate-spin" />
                Đang lưu...
              </span>
            ) : draftSavedAt ? (
              <span className="hidden xl:inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="size-3" />
                {formatDateTimeVn(draftSavedAt)}
              </span>
            ) : null}

            {result ? (
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => {
                  if (
                    window.confirm(
                      "Bắt đầu phiên đối chiếu mới? Dữ liệu chưa chốt sẽ được xóa khỏi màn hình hiện tại.",
                    )
                  ) {
                    resetSession();
                  }
                }}
              >
                <RotateCcw className="size-3.5" />
                <span className="hidden sm:inline">Phiên mới</span>
              </Button>
            ) : null}
          </>
        ) : null}

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              size="icon"
              className="size-8 shrink-0"
              onClick={toggleTheme}
              aria-label={
                resolvedTheme === "dark"
                  ? "Chuyển sang chế độ sáng"
                  : "Chuyển sang chế độ tối"
              }
            >
              {resolvedTheme === "dark" ? (
                <Sun className="size-4 text-brand-gold" />
              ) : (
                <Moon className="size-4 text-primary" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {resolvedTheme === "dark"
              ? "Chuyển sang giao diện sáng"
              : "Chuyển sang giao diện tối"}
          </TooltipContent>
        </Tooltip>
      </div>
    </header>
  );
}
