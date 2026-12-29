import {
  AlertTriangle,
  ClipboardCheck,
  Croissant,
  Database,
  FileWarning,
  History,
  Monitor,
  Moon,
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
import { cn } from "@/lib/utils";
import { useNavigationStore, type AppRoute } from "@/store/useNavigationStore";
import { useReconcileStore } from "@/store/useReconcileStore";
import { useThemeStore, type ThemePreference } from "@/store/useThemeStore";

interface NavItem {
  id: AppRoute;
  label: string;
  description: string;
  icon: typeof ClipboardCheck;
}

const ACTIVE_NAV_ITEMS: NavItem[] = [
  {
    id: "reconcile",
    label: "Đối chiếu ngày",
    description: "Nhập file, kiểm lệch, xuất Excel",
    icon: ClipboardCheck,
  },
  {
    id: "config",
    label: "Danh mục SKU",
    description: "Master List, Alias & Loại trừ",
    icon: Database,
  },
  {
    id: "history",
    label: "Lịch sử chốt",
    description: "Xem lại, xuất lại & mở sửa",
    icon: History,
  },
];

const UPCOMING_ITEMS = [
  { label: "Bắt lỗi POS", phase: "P2", icon: AlertTriangle },
  { label: "Note lệch tổng hợp", phase: "P2", icon: FileWarning },
  { label: "Hủy bánh bếp", phase: "P3", icon: Trash2 },
];

const THEME_OPTIONS: { id: ThemePreference; label: string; icon: typeof Sun }[] = [
  { id: "light", label: "Sáng", icon: Sun },
  { id: "dark", label: "Tối", icon: Moon },
  { id: "system", label: "Hệ thống", icon: Monitor },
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

  return (
    <aside
      className={cn(
        "shrink-0 border-r border-sidebar-border bg-sidebar text-sidebar-foreground flex flex-col transition-[width] duration-200 ease-out select-none",
        sidebarCollapsed ? "w-[68px]" : "w-[244px]",
      )}
    >
      {/* Brand header */}
      <div
        className={cn(
          "h-14 flex items-center gap-3 border-b border-sidebar-border/80",
          sidebarCollapsed ? "justify-center px-2" : "px-4",
        )}
      >
        <div className="size-8 rounded-lg bg-brand-gold-soft border border-brand-gold/30 flex items-center justify-center text-brand-gold shrink-0 shadow-xs">
          <Croissant className="size-4.5" />
        </div>
        {!sidebarCollapsed ? (
          <div className="min-w-0">
            <div className="font-bold text-sm tracking-tight leading-tight text-sidebar-foreground">
              fstore
            </div>
            <div className="text-[11px] text-sidebar-muted truncate leading-tight mt-0.5">
              Paris Baguette · Sky Garden
            </div>
          </div>
        ) : null}
      </div>

      {/* Navigation */}
      <nav
        aria-label="Điều hướng chính"
        className="flex-1 px-2.5 py-3 space-y-1 overflow-y-auto overflow-x-hidden"
      >
        {!sidebarCollapsed ? (
          <div className="px-2 pb-1.5 text-[11px] font-medium text-sidebar-muted">
            Chức năng chính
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
                "relative w-full text-left rounded-lg flex items-center gap-2.5 transition-all border",
                sidebarCollapsed
                  ? "justify-center size-10 mx-auto p-0"
                  : "px-3 py-2.5",
                isActive
                  ? "bg-sidebar-active text-sidebar-active-foreground border-sidebar-border shadow-xs font-medium"
                  : "text-sidebar-foreground/80 border-transparent hover:bg-sidebar-active/55 hover:text-sidebar-foreground",
              )}
            >
              {isActive && !sidebarCollapsed ? (
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-brand-gold"
                />
              ) : null}
              <Icon
                className={cn(
                  "size-4 shrink-0",
                  isActive ? "text-brand-gold" : "text-sidebar-muted",
                )}
              />
              {!sidebarCollapsed ? (
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[13px] truncate">{item.label}</span>
                    {item.id === "reconcile" && discrepancyCount > 0 ? (
                      <Badge className="bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)] hover:bg-[var(--diff-missing-bg)] h-5 min-w-5 px-1.5 text-[10px] font-semibold tabular-nums rounded-full">
                        {discrepancyCount}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="text-[11px] text-sidebar-muted truncate leading-tight mt-0.5 font-normal">
                    {item.description}
                  </div>
                </div>
              ) : item.id === "reconcile" && discrepancyCount > 0 ? (
                <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-[var(--diff-missing-bg)] ring-2 ring-sidebar" />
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
            className="w-full text-left mt-2 rounded-lg border border-amber-300/70 bg-amber-50/80 dark:border-amber-700/60 dark:bg-amber-950/35 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200 hover:opacity-90 transition-opacity"
          >
            Phiên đang mở có <strong>{warningCount}</strong> cảnh báo cần xem.
          </button>
        ) : null}

        <Separator className="my-3 bg-sidebar-border/80" />

        {!sidebarCollapsed ? (
          <div className="px-2 pb-1 text-[11px] font-medium text-sidebar-muted">
            Lộ trình mở rộng
          </div>
        ) : null}

        {UPCOMING_ITEMS.map((item) => {
          const Icon = item.icon;
          const node = (
            <div
              key={item.label}
              aria-disabled="true"
              className={cn(
                "w-full rounded-lg flex items-center text-sidebar-muted/75 cursor-not-allowed",
                sidebarCollapsed
                  ? "justify-center size-9 mx-auto"
                  : "px-3 py-1.5 justify-between gap-2",
              )}
              title="Sẽ triển khai ở phiên bản tiếp theo"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon className="size-3.5 shrink-0 opacity-75" />
                {!sidebarCollapsed ? (
                  <span className="text-xs truncate">{item.label}</span>
                ) : null}
              </div>
              {!sidebarCollapsed ? (
                <Badge
                  variant="outline"
                  className="border-sidebar-border text-sidebar-muted text-[10px] px-1.5 h-4 shrink-0 font-normal"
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

      {/* Theme Switcher & Version Footer */}
      <div className="border-t border-sidebar-border/80 p-2.5 space-y-2">
        {!sidebarCollapsed ? (
          <div className="space-y-1.5">
            <div
              role="radiogroup"
              aria-label="Chọn giao diện"
              className="grid grid-cols-3 gap-0.5 rounded-lg bg-background/60 border border-sidebar-border p-0.5"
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
                        ? `Theo hệ thống (hiện tại: ${systemTheme === "dark" ? "Tối" : "Sáng"})`
                        : `Giao diện ${opt.label}`
                    }
                    className={cn(
                      "flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-medium transition-all",
                      active
                        ? "bg-card text-foreground shadow-xs border border-border/70"
                        : "text-sidebar-muted hover:text-sidebar-foreground border border-transparent",
                    )}
                  >
                    <Icon className="size-3.5 shrink-0" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between px-1 text-[10px] text-sidebar-muted">
              <span>Offline SQLite v1.0</span>
              <span>
                {theme === "system"
                  ? `Auto (${resolvedTheme === "dark" ? "Tối" : "Sáng"})`
                  : resolvedTheme === "dark"
                    ? "Chế độ tối"
                    : "Chế độ sáng"}
              </span>
            </div>
          </div>
        ) : (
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
                className="size-9 mx-auto rounded-lg border border-sidebar-border bg-card/70 hover:bg-card flex items-center justify-center text-sidebar-foreground transition-colors"
              >
                {resolvedTheme === "dark" ? (
                  <Sun className="size-4 text-brand-gold" />
                ) : (
                  <Moon className="size-4" />
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">
              {resolvedTheme === "dark"
                ? "Chuyển sang giao diện sáng"
                : "Chuyển sang giao diện tối"}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    </aside>
  );
}
