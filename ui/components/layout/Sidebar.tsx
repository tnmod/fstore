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
import { splitWarningsByTier } from "@/lib/format";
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
  const warnings = useReconcileStore((s) => s.result?.warnings);
  const { dataAlerts, unmappedInfo } = splitWarningsByTier(warnings ?? []);
  const warningCount = dataAlerts.length + unmappedInfo.length;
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

  const activeNavIndex = Math.max(
    0,
    ACTIVE_NAV_ITEMS.findIndex((item) => item.id === activeRoute),
  );
  const activeThemeIndex = Math.max(
    0,
    THEME_OPTIONS.findIndex((opt) => opt.id === theme),
  );

  return (
    <aside
      className={cn(
        "shrink-0 overflow-hidden border-r border-sidebar-border bg-sidebar text-sidebar-foreground flex flex-col select-none transition-[width] duration-[190ms] ease-[var(--ease-snappy)]",
        sidebarCollapsed ? "w-[60px]" : "w-[228px]",
      )}
    >
      {/* Compact 48px Brand Header — F badge pinned at x=18px (exact center of 60px collapsed width) */}
      <div className="h-12 shrink-0 flex items-center gap-2.5 border-b border-sidebar-border pl-[18px] pr-3 overflow-hidden">
        <div
          aria-hidden="true"
          className="size-6 rounded-md bg-foreground text-background flex items-center justify-center shrink-0 text-[11px] font-bold font-mono"
        >
          F
        </div>
        <span
          translate="no"
          aria-hidden={sidebarCollapsed || undefined}
          className={cn(
            "font-semibold text-[13px] tracking-tight text-foreground whitespace-nowrap transition-opacity duration-[120ms] ease-[var(--ease-out)]",
            sidebarCollapsed ? "opacity-0 pointer-events-none" : "opacity-100",
          )}
        >
          fstore
        </span>
      </div>

      {/* Navigation */}
      <nav
        aria-label="Điều hướng chính"
        className="flex-1 px-2 py-2.5 overflow-y-auto overflow-x-hidden"
      >
        <div
          aria-hidden={sidebarCollapsed || undefined}
          className={cn(
            "px-2 pb-1.5 text-[11px] font-medium text-muted-foreground whitespace-nowrap transition-opacity duration-[120ms] ease-[var(--ease-out)]",
            sidebarCollapsed ? "opacity-0 h-0 pb-0 overflow-hidden" : "opacity-100",
          )}
        >
          Menu chính
        </div>

        <div className="relative space-y-0.5">
          <span
            aria-hidden="true"
            style={{
              transform: `translate3d(0, ${activeNavIndex * 34}px, 0)`,
            }}
            className="absolute inset-x-0 top-0 h-8 rounded-md bg-sidebar-active border border-border pointer-events-none transition-transform duration-[180ms] ease-[var(--ease-out)]"
          />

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
                  "relative z-10 h-8 w-full pl-[14px] pr-2.5 text-left rounded-md flex items-center gap-2.5 overflow-hidden transition-[color,background-color] duration-[120ms] ease-[var(--ease-out)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
                  isActive
                    ? "text-sidebar-active-foreground font-medium"
                    : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                )}
              >
                <Icon
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className={cn(
                    "size-4 shrink-0 transition-colors duration-[120ms] ease-[var(--ease-out)]",
                    isActive ? "text-foreground" : "text-muted-foreground",
                  )}
                />
                <div
                  className={cn(
                    "min-w-0 flex-1 flex items-center justify-between gap-2 transition-opacity duration-[120ms] ease-[var(--ease-out)]",
                    sidebarCollapsed ? "opacity-0 pointer-events-none" : "opacity-100",
                  )}
                >
                  <span className="text-[13px] truncate whitespace-nowrap">
                    {item.label}
                  </span>
                  {item.id === "reconcile" && discrepancyCount > 0 ? (
                    <span className="inline-flex items-center justify-center h-4.5 min-w-4.5 px-1 rounded-full border border-[var(--diff-missing-border)] bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)] text-[10px] font-semibold tabular-nums leading-none shrink-0">
                      {discrepancyCount}
                    </span>
                  ) : null}
                </div>
                {sidebarCollapsed &&
                item.id === "reconcile" &&
                discrepancyCount > 0 ? (
                  <span
                    aria-label={`${discrepancyCount} mã lệch`}
                    className="absolute top-1 right-1 size-2 rounded-full bg-[#dc2626] ring-2 ring-sidebar"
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
        </div>

        {!sidebarCollapsed && warningCount > 0 && activeRoute !== "reconcile" ? (
          <button
            type="button"
            onClick={() => setActiveRoute("reconcile")}
            className={cn(
              "motion-item-enter w-full text-left mt-2 rounded-md border px-2.5 py-1.5 text-[11px] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
              dataAlerts.length > 0
                ? "border-[var(--diff-surplus-border)] bg-[var(--diff-surplus-bg)] text-[var(--diff-surplus-fg)]"
                : "border-border bg-muted/60 text-muted-foreground hover:text-foreground",
            )}
          >
            {dataAlerts.length > 0 ? (
              <>
                Có <strong className="tabular-nums">{dataAlerts.length}</strong>{" "}
                cảnh báo dữ liệu
                {unmappedInfo.length > 0 ? (
                  <>
                    {" "}
                    · <strong className="tabular-nums">{unmappedInfo.length}</strong>{" "}
                    mã mới
                  </>
                ) : null}
                .
              </>
            ) : (
              <>
                <strong className="tabular-nums">{unmappedInfo.length}</strong>{" "}
                mã ngoài danh mục (không chặn xuất).
              </>
            )}
          </button>
        ) : null}

        <Separator className="my-3 bg-sidebar-border" />

        <div
          aria-hidden={sidebarCollapsed || undefined}
          className={cn(
            "px-2 pb-1 text-[11px] font-medium text-muted-foreground whitespace-nowrap transition-opacity duration-[120ms] ease-[var(--ease-out)]",
            sidebarCollapsed ? "opacity-0 h-0 pb-0 overflow-hidden" : "opacity-100",
          )}
        >
          Sắp tới
        </div>

        <div className="space-y-0.5">
          {UPCOMING_ITEMS.map((item) => {
            const Icon = item.icon;
            const node = (
              <div
                key={item.label}
                aria-disabled="true"
                className="h-7 w-full pl-[15px] pr-2.5 rounded-md flex items-center justify-between gap-2 text-muted-foreground/65 cursor-not-allowed overflow-hidden"
                title="Sẽ triển khai ở phiên bản tiếp theo"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="size-3.5 shrink-0"
                  />
                  <span
                    className={cn(
                      "text-xs truncate whitespace-nowrap transition-opacity duration-[120ms] ease-[var(--ease-out)]",
                      sidebarCollapsed ? "opacity-0" : "opacity-100",
                    )}
                  >
                    {item.label}
                  </span>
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
        </div>
      </nav>

      {/* Compact Theme Switcher & Version Footer */}
      <div className="border-t border-sidebar-border p-2 space-y-1.5">
        {!sidebarCollapsed ? (
          <>
            <div
              role="radiogroup"
              aria-label="Chọn giao diện"
              className="relative grid grid-cols-3 rounded-md bg-muted border border-border p-0.5"
            >
              <span
                aria-hidden="true"
                style={{
                  transform: `translate3d(${activeThemeIndex * 100}%, 0, 0)`,
                }}
                className="absolute top-0.5 bottom-0.5 left-0.5 w-[calc((100%-4px)/3)] rounded-[5px] bg-card border border-border pointer-events-none transition-transform duration-[170ms] ease-[var(--ease-out)]"
              />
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
                      "relative z-10 flex items-center justify-center gap-1 rounded-[5px] py-1 text-[11px] font-medium transition-colors duration-[120ms] ease-[var(--ease-out)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 whitespace-nowrap",
                      active
                        ? "text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Icon
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="size-3 shrink-0"
                    />
                    <span>{opt.label}</span>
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
