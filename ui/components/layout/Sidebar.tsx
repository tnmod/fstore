import {
  AlertTriangle,
  ClipboardCheck,
  Database,
  History,
  FileWarning,
  Trash2,
  Croissant,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { useNavigationStore, type AppRoute } from "@/store/useNavigationStore";
import { useReconcileStore } from "@/store/useReconcileStore";

interface NavItem {
  id: AppRoute;
  label: string;
  description: string;
  icon: typeof ClipboardCheck;
}

const ACTIVE_NAV_ITEMS: NavItem[] = [
  {
    id: "reconcile",
    label: "Đối chiếu hàng ngày",
    description: "Nhập file, kiểm lệch, xuất Excel",
    icon: ClipboardCheck,
  },
  {
    id: "config",
    label: "Danh mục & Quy tắc SKU",
    description: "Master List, Alias & Loại trừ",
    icon: Database,
  },
  {
    id: "history",
    label: "Lịch sử đối chiếu",
    description: "Xem lại, xuất lại & mở sửa",
    icon: History,
  },
];

const UPCOMING_ITEMS = [
  { label: "Bắt lỗi POS", phase: "Phase 2", icon: AlertTriangle },
  { label: "Note lệch tổng hợp", phase: "Phase 2", icon: FileWarning },
  { label: "Hủy bánh bếp", phase: "Phase 3", icon: Trash2 },
];

export function Sidebar() {
  const { activeRoute, setActiveRoute } = useNavigationStore();
  const discrepancyCount = useReconcileStore(
    (s) => s.result?.summary.discrepancyCount ?? 0,
  );
  const warningCount = useReconcileStore(
    (s) => s.result?.summary.warningCount ?? 0,
  );

  return (
    <aside className="w-64 shrink-0 border-r bg-slate-950 text-slate-100 flex flex-col">
      <div className="px-4 py-4 flex items-center gap-3">
        <div className="size-9 rounded-lg bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
          <Croissant className="size-5" />
        </div>
        <div className="min-w-0">
          <div className="font-semibold text-sm tracking-tight text-white">
            fstore
          </div>
          <div className="text-[11px] text-slate-400 truncate">
            Paris Baguette · Sky Garden
          </div>
        </div>
      </div>

      <Separator className="bg-slate-800" />

      <nav className="flex-1 px-2.5 py-3 space-y-1 overflow-y-auto">
        <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          Chức năng chính
        </div>

        {ACTIVE_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeRoute === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveRoute(item.id)}
              className={cn(
                "w-full text-left rounded-lg px-3 py-2.5 flex items-start gap-2.5 transition-colors",
                isActive
                  ? "bg-amber-500/15 text-amber-100 border border-amber-400/30"
                  : "text-slate-300 hover:bg-slate-900 hover:text-white border border-transparent",
              )}
            >
              <Icon
                className={cn(
                  "size-4 mt-0.5 shrink-0",
                  isActive ? "text-amber-300" : "text-slate-400",
                )}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-sm font-medium truncate">
                    {item.label}
                  </span>
                  {item.id === "reconcile" && discrepancyCount > 0 ? (
                    <Badge className="bg-red-600 text-white hover:bg-red-600 h-5 px-1.5 text-[10px] tabular-nums">
                      {discrepancyCount}
                    </Badge>
                  ) : null}
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  {item.description}
                </div>
              </div>
            </button>
          );
        })}

        {warningCount > 0 && activeRoute !== "reconcile" ? (
          <div className="mx-1 mt-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
            Phiên đang mở có <strong>{warningCount}</strong> cảnh báo cần xem.
          </div>
        ) : null}

        <div className="px-2 pt-5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          Sắp ra mắt
        </div>
        {UPCOMING_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className="w-full rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-slate-500 cursor-not-allowed select-none"
              title="Tính năng sẽ triển khai ở phiên bản tiếp theo"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon className="size-4 shrink-0 opacity-60" />
                <span className="text-xs truncate">{item.label}</span>
              </div>
              <Badge
                variant="outline"
                className="border-slate-700 text-slate-500 text-[10px] px-1.5 h-4 shrink-0"
              >
                {item.phase}
              </Badge>
            </div>
          );
        })}
      </nav>

      <Separator className="bg-slate-800" />
      <div className="px-4 py-3 text-[11px] text-slate-500">
        Đối chiếu bán hàng v1.0 · Offline
      </div>
    </aside>
  );
}
