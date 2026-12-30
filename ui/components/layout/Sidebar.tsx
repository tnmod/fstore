import { motion } from "motion/react";
import {
  AlertTriangle,
  ClipboardCheck,
  Database,
  FileWarning,
  History,
  Loader2,
  Monitor,
  Moon,
  RefreshCw,
  Sun,
  Trash2,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { SPRING_TAB } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useNavigationStore, type AppRoute } from "@/store/useNavigationStore";
import { useReconcileStore } from "@/store/useReconcileStore";
import { useThemeStore, type ThemePreference } from "@/store/useThemeStore";
import { useUpdaterStore } from "@/store/useUpdaterStore";

interface NavItem {
  id: AppRoute;
  label: string;
  icon: typeof ClipboardCheck;
}

const ACTIVE_NAV_ITEMS: NavItem[] = [
  {
    id: "reconcile",
    label: "Đối chiếu",
    icon: ClipboardCheck,
  },
  {
    id: "config",
    label: "Danh mục",
    icon: Database,
  },
  {
    id: "history",
    label: "Lịch sử",
    icon: History,
  },
];

const UPCOMING_ITEMS = [
  { label: "Kiểm tra bán hàng", phase: "Sắp có", icon: AlertTriangle },
  { label: "Tổng hợp lệch", phase: "Sắp có", icon: FileWarning },
  { label: "Báo cáo hủy bánh", phase: "Sắp có", icon: Trash2 },
];

const THEME_OPTIONS: { id: ThemePreference; label: string; icon: typeof Sun }[] = [
  { id: "light", label: "Sáng", icon: Sun },
  { id: "dark", label: "Tối", icon: Moon },
  { id: "system", label: "Tự động", icon: Monitor },
];

export function Sidebar() {
  const { activeRoute, setActiveRoute, sidebarCollapsed } = useNavigationStore();
  const discrepancyCount = useReconcileStore(
    (s) => s.result?.summary.discrepancyCount ?? 0,
  );
  const warningCount = useReconcileStore(
    (s) => s.result?.summary.warningCount ?? 0,
  );
  const { theme, setTheme, resolvedTheme, systemTheme, toggleTheme } =
    useThemeStore();
  const currentVersion = useUpdaterStore((s) => s.currentVersion);
  const hasUpdate = useUpdaterStore((s) => s.hasUpdate);
  const latestVersion = useUpdaterStore((s) => s.latestVersion);
  const isLoadingList = useUpdaterStore((s) => s.isLoadingList);
  const installStatus = useUpdaterStore((s) => s.installStatus);
  const openVersionModal = useUpdaterStore((s) => s.openVersionModal);
  const isUpdaterBusy =
    installStatus === "downloading" || installStatus === "installing";
  const isChecking = isLoadingList && !isUpdaterBusy;

  return (
    <aside
      className={cn(
        "shrink-0 border-r border-sidebar-border bg-sidebar text-sidebar-foreground flex flex-col transition-[width] duration-150 ease-out select-none",
        sidebarCollapsed ? "w-[60px]" : "w-[228px]",
      )}
    >
      {/* Compact 48px Brand Header */}
      <div
        className={cn(
          "h-12 shrink-0 flex items-center gap-2.5 border-b border-sidebar-border",
          sidebarCollapsed ? "justify-center px-2" : "px-3.5",
        )}
      >
        <div
          aria-hidden="true"
          className="size-6 rounded-md bg-foreground text-background flex items-center justify-center shrink-0 text-[11px] font-bold font-mono"
        >
          F
        </div>
        {!sidebarCollapsed ? (
          <span
            translate="no"
            className="font-semibold text-[13px] tracking-tight text-foreground"
          >
            fstore
          </span>
        ) : null}
      </div>

      {/* Navigation */}
      <nav
        aria-label="Điều hướng chính"
        className="flex-1 px-2 py-2.5 space-y-0.5 overflow-y-auto overflow-x-hidden"
      >
        {!sidebarCollapsed ? (
          <div className="px-2 pb-1.5 text-[11px] font-medium text-muted-foreground">
            Menu chính
          </div>
        ) : null}

        {ACTIVE_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeRoute === item.id;
          const btn = (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveRoute(item.id)}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "relative w-full text-left rounded-md flex items-center gap-2.5 transition-[color,background-color] duration-150 border border-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
                sidebarCollapsed
                  ? "justify-center size-9 mx-auto p-0"
                  : "h-8 px-2.5",
                isActive
                  ? "text-sidebar-active-foreground font-medium"
                  : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
              )}
            >
              {isActive ? (
                <motion.span
                  layoutId="sidebar-nav-pill"
                  transition={SPRING_TAB}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-md bg-sidebar-active border border-border pointer-events-none"
                />
              ) : null}
              <Icon
                strokeWidth={1.75}
                aria-hidden="true"
                className={cn(
                  "relative z-10 size-4 shrink-0",
                  isActive ? "text-foreground" : "text-muted-foreground",
                )}
              />
              {!sidebarCollapsed ? (
                <div className="relative z-10 min-w-0 flex-1 flex items-center justify-between gap-2">
                  <span className="text-[13px] truncate">{item.label}</span>
                  {item.id === "reconcile" && discrepancyCount > 0 ? (
                    <span className="inline-flex items-center justify-center h-4.5 min-w-4.5 px-1 rounded-full border border-[var(--diff-missing-border)] bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)] text-[10px] font-semibold tabular-nums leading-none">
                      {discrepancyCount}
                    </span>
                  ) : null}
                </div>
              ) : item.id === "reconcile" && discrepancyCount > 0 ? (
                <span
                  aria-label={`${discrepancyCount} mã lệch`}
                  className="z-10 absolute top-1 right-1 size-2 rounded-full bg-[#dc2626] ring-2 ring-sidebar"
                />
              ) : null}
            </button>
          );

          if (sidebarCollapsed) {
            return (
              <Tooltip key={item.id}>
                <TooltipTrigger asChild>{btn}</TooltipTrigger>
                <TooltipContent side="right">
                  {item.label}
                  {item.id === "reconcile" && discrepancyCount > 0
                    ? ` (${discrepancyCount} mã lệch)`
                    : ""}
                </TooltipContent>
              </Tooltip>
            );
          }
          return btn;
        })}

        {!sidebarCollapsed && warningCount > 0 && activeRoute !== "reconcile" ? (
          <button
            type="button"
            onClick={() => setActiveRoute("reconcile")}
            className="w-full text-left mt-2 rounded-md border border-[var(--diff-surplus-border)] bg-[var(--diff-surplus-bg)] px-2.5 py-1.5 text-[11px] text-[var(--diff-surplus-fg)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            Có <strong className="tabular-nums">{warningCount}</strong> mục cần
            kiểm tra.
          </button>
        ) : null}

        <Separator className="my-3 bg-sidebar-border" />

        {!sidebarCollapsed ? (
          <div className="px-2 pb-1 text-[11px] font-medium text-muted-foreground">
            Sắp tới
          </div>
        ) : null}

        {UPCOMING_ITEMS.map((item) => {
          const Icon = item.icon;
          const node = (
            <div
              key={item.label}
              aria-disabled="true"
              className={cn(
                "w-full rounded-md flex items-center text-muted-foreground/65 cursor-not-allowed",
                sidebarCollapsed
                  ? "justify-center size-8 mx-auto"
                  : "h-7 px-2.5 justify-between gap-2",
              )}
              title="Sẽ triển khai ở phiên bản tiếp theo"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="size-3.5 shrink-0"
                />
                {!sidebarCollapsed ? (
                  <span className="text-xs truncate">{item.label}</span>
                ) : null}
              </div>
              {!sidebarCollapsed ? (
                <Badge
                  variant="outline"
                  className="border-sidebar-border text-muted-foreground/70 font-mono text-[10px] px-1 py-0 h-4 shrink-0 font-normal"
                >
                  {item.phase}
                </Badge>
              ) : null}
            </div>
          );

          if (sidebarCollapsed) {
            return (
              <Tooltip key={item.label}>
                <TooltipTrigger asChild>{node}</TooltipTrigger>
                <TooltipContent side="right">
                  {item.label} ({item.phase})
                </TooltipContent>
              </Tooltip>
            );
          }
          return node;
        })}
      </nav>

      {/* Compact Theme Switcher & Version Footer */}
      <div className="border-t border-sidebar-border p-2 space-y-1.5">
        {!sidebarCollapsed ? (
          <>
            <div
              role="radiogroup"
              aria-label="Chọn giao diện"
              className="grid grid-cols-3 gap-0.5 rounded-md bg-muted border border-border p-0.5"
            >
              {THEME_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setTheme(opt.id)}
                    title={
                      opt.id === "system"
                        ? `Theo hệ thống (${systemTheme === "dark" ? "Tối" : "Sáng"})`
                        : `Giao diện ${opt.label}`
                    }
                    className={cn(
                      "relative flex items-center justify-center gap-1 rounded-[5px] py-1 text-[11px] font-medium transition-[color] duration-150 border border-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
                      active
                        ? "text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {active ? (
                      <motion.span
                        layoutId="sidebar-theme-pill"
                        transition={SPRING_TAB}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-[5px] bg-card border border-border pointer-events-none"
                      />
                    ) : null}
                    <Icon
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="relative z-10 size-3 shrink-0"
                    />
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-2 px-1 pt-0.5 text-[10px] text-muted-foreground">
              <span className="font-mono tabular-nums" translate="no">
                v{currentVersion}
              </span>
              <button
                type="button"
                disabled={isUpdaterBusy}
                onClick={openVersionModal}
                className={cn(
                  "relative inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[10px] font-medium border transition-[color,background-color,border-color,transform] duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-60",
                  hasUpdate
                    ? "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950/70"
                    : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted",
                )}
                title={
                  hasUpdate && latestVersion
                    ? `Có phiên bản mới v${latestVersion}. Bấm để xem danh sách phiên bản.`
                    : "Mở danh sách phiên bản ứng dụng"
                }
              >
                {isUpdaterBusy || isChecking ? (
                  <Loader2
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="size-2.5 animate-spin"
                  />
                ) : (
                  <RefreshCw
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="size-2.5"
                  />
                )}
                <span>Cập nhật</span>
                {hasUpdate ? (
                  <span
                    aria-label="Có bản cập nhật mới"
                    className="size-2 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.75)] shrink-0"
                  />
                ) : null}
              </button>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center gap-1.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  disabled={isUpdaterBusy}
                  onClick={openVersionModal}
                  aria-label="Cập nhật"
                  className={cn(
                    "relative size-8 mx-auto rounded-md border bg-card hover:bg-muted flex items-center justify-center transition-[color,background-color,border-color,transform] duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-60",
                    hasUpdate
                      ? "border-emerald-400 text-emerald-600 dark:border-emerald-700 dark:text-emerald-400"
                      : "border-border text-foreground",
                  )}
                >
                  {isUpdaterBusy || isChecking ? (
                    <Loader2
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="size-3.5 animate-spin"
                    />
                  ) : (
                    <RefreshCw
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="size-3.5"
                    />
                  )}
                  {hasUpdate ? (
                    <span
                      aria-label="Có bản cập nhật mới"
                      className="absolute top-0.5 right-0.5 size-2 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.75)] ring-1 ring-card"
                    />
                  ) : null}
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {hasUpdate && latestVersion
                  ? `Có bản mới v${latestVersion} (đang dùng v${currentVersion})`
                  : `Cập nhật (v${currentVersion})`}
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={
                    resolvedTheme === "dark"
                      ? "Chuyển sang giao diện sáng"
                      : "Chuyển sang giao diện tối"
                  }
                  className="size-8 mx-auto rounded-md border border-border bg-card hover:bg-muted flex items-center justify-center text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                >
                  {resolvedTheme === "dark" ? (
                    <Sun
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="size-3.5"
                    />
                  ) : (
                    <Moon
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="size-3.5"
                    />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {resolvedTheme === "dark"
                  ? "Chuyển sang giao diện sáng"
                  : "Chuyển sang giao diện tối"}
              </TooltipContent>
            </Tooltip>
          </div>
        )}
      </div>
    </aside>
  );
}
