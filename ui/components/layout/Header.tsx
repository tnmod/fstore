import { CheckCircle2, Loader2, RotateCcw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTimeVn, formatDateVn } from "@/lib/format";
import { useNavigationStore } from "@/store/useNavigationStore";
import { useReconcileStore } from "@/store/useReconcileStore";

const ROUTE_TITLES = {
  reconcile: {
    title: "Đối chiếu chênh lệch hàng bán",
    subtitle:
      "Tồn trước + Tổng hợp nhập − Bán POS − Xuất hủy − Tồn cuối ngày",
  },
  config: {
    title: "Danh mục & Quy tắc SKU",
    subtitle:
      "Quản lý Master List, bảng ánh xạ mã tương đương (Alias) và quy tắc lọc tự động",
  },
  history: {
    title: "Lịch sử đối chiếu",
    subtitle:
      "Xem lại các phiên đã chốt, xuất lại báo cáo hoặc mở lại để chỉnh sửa",
  },
} as const;

export function Header() {
  const activeRoute = useNavigationStore((s) => s.activeRoute);
  const reconcileDate = useReconcileStore((s) => s.reconcileDate);
  const sourceMode = useReconcileStore((s) => s.sourceMode);
  const isSavingDraft = useReconcileStore((s) => s.isSavingDraft);
  const draftSavedAt = useReconcileStore((s) => s.draftSavedAt);
  const result = useReconcileStore((s) => s.result);
  const resetSession = useReconcileStore((s) => s.resetSession);

  const meta = ROUTE_TITLES[activeRoute];

  return (
    <header className="h-16 shrink-0 border-b bg-card px-6 flex items-center justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-base font-semibold tracking-tight truncate">
          {meta.title}
        </h1>
        <p className="text-xs text-muted-foreground truncate">{meta.subtitle}</p>
      </div>

      {activeRoute === "reconcile" ? (
        <div className="flex items-center gap-2.5 shrink-0">
          <Badge variant="outline" className="tabular-nums font-medium">
            Ngày: {formatDateVn(reconcileDate)}
          </Badge>
          <Badge variant="secondary">
            {sourceMode === "excel" ? "Nguồn: Excel tháng" : "Nguồn: SQLite"}
          </Badge>

          {isSavingDraft ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              Đang lưu nháp...
            </span>
          ) : draftSavedAt ? (
            <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
              <CheckCircle2 className="size-3.5" />
              Đã lưu {formatDateTimeVn(draftSavedAt)}
            </span>
          ) : null}

          {result ? (
            <Button
              variant="outline"
              size="sm"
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
              <RotateCcw />
              Phiên mới
            </Button>
          ) : null}
        </div>
      ) : null}
    </header>
  );
}
