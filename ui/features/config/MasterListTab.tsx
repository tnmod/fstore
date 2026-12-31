import { useMemo, useState } from "react";
import { FileSpreadsheet, Loader2, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { extractErrorMessage, formatProductGroupVn } from "@/lib/format";
import { pickExcelFiles } from "@/lib/tauri";
import { useConfigStore } from "@/store/useConfigStore";

export function MasterListTab() {
  const masterItems = useConfigStore((s) => s.masterItems);
  const upsertMasterItem = useConfigStore((s) => s.upsertMasterItem);
  const deleteMasterItem = useConfigStore((s) => s.deleteMasterItem);
  const syncMasterFromWorkbook = useConfigStore(
    (s) => s.syncMasterFromWorkbook,
  );

  const [query, setQuery] = useState("");
  const [itemId, setItemId] = useState("");
  const [itemName, setItemName] = useState("");
  const [unitId, setUnitId] = useState("CAI");
  const [productGroup, setProductGroup] = useState("BREAD");
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    itemId: string;
    itemName: string;
  } | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return masterItems;
    return masterItems.filter(
      (m) =>
        m.itemId.toLowerCase().includes(q) ||
        m.itemName.toLowerCase().includes(q) ||
        m.productGroup.toLowerCase().includes(q) ||
        formatProductGroupVn(m.productGroup).toLowerCase().includes(q),
    );
  }, [masterItems, query]);

  const handleAdd = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!itemId.trim() || !itemName.trim()) return;
    setError(null);
    const code = itemId.trim().toUpperCase();
    try {
      await upsertMasterItem({
        itemId: code,
        itemName: itemName.trim(),
        unitId: unitId.trim().toUpperCase() || "CAI",
        productGroup: productGroup.trim().toUpperCase() || "OTHER",
        sortOrder: masterItems.length,
        isActive: true,
      });
      setItemId("");
      setItemName("");
      toast.success(`Đã thêm ${code} vào danh mục`);
    } catch (err) {
      const msg = extractErrorMessage(err);
      setError(msg);
      toast.error(msg);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteMasterItem(id);
      toast.success(`Đã xóa ${id}`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    }
  };

  const handleSyncFromExcel = async () => {
    const paths = await pickExcelFiles(false);
    if (!paths[0]) return;
    setSyncing(true);
    setError(null);
    try {
      const count = await syncMasterFromWorkbook(paths[0], null);
      toast.success(`Đã đồng bộ ${count} sản phẩm từ file tổng tháng`);
    } catch (err) {
      const msg = extractErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-3">
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <section className="rounded-lg border border-border bg-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-semibold text-foreground">
              Danh mục sản phẩm (
              <span className="font-mono tabular-nums">
                {masterItems.length}
              </span>{" "}
              món)
            </h2>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Chỉ các sản phẩm trong danh sách này mới được đưa vào bảng đối
              chiếu. Tự cập nhật khi lưu file tổng tháng.
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={syncing}
            onClick={() => void handleSyncFromExcel()}
          >
            {syncing ? (
              <Loader2
                strokeWidth={1.75}
                aria-hidden="true"
                className="animate-spin"
              />
            ) : (
              <FileSpreadsheet strokeWidth={1.75} aria-hidden="true" />
            )}
            Lấy từ file tháng
          </Button>
        </div>

        <form
          onSubmit={(e) => void handleAdd(e)}
          className="px-4 py-3 border-b border-border bg-sidebar grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2"
        >
          <Input
            className="lg:col-span-2 bg-card font-mono uppercase"
            placeholder="Mã: VN102476"
            aria-label="Mã sản phẩm mới"
            autoComplete="off"
            spellCheck={false}
            value={itemId}
            onChange={(e) => setItemId(e.target.value)}
          />
          <Input
            className="lg:col-span-4 bg-card"
            placeholder="Tên sản phẩm chuẩn…"
            aria-label="Tên sản phẩm chuẩn"
            autoComplete="off"
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
          />
          <Input
            className="lg:col-span-2 bg-card uppercase"
            placeholder="Đơn vị (CAI)"
            aria-label="Đơn vị tính"
            autoComplete="off"
            spellCheck={false}
            value={unitId}
            onChange={(e) => setUnitId(e.target.value)}
          />
          <Input
            className="lg:col-span-2 bg-card uppercase"
            placeholder="Nhóm hàng"
            aria-label="Nhóm hàng"
            autoComplete="off"
            spellCheck={false}
            value={productGroup}
            onChange={(e) => setProductGroup(e.target.value)}
          />
          <Button
            type="submit"
            size="default"
            className="sm:col-span-2 lg:col-span-2 whitespace-nowrap"
            disabled={!itemId.trim() || !itemName.trim()}
          >
            <Plus strokeWidth={1.75} aria-hidden="true" />
            Lưu mã
          </Button>
        </form>

        <div className="px-4 py-2 border-b border-border flex items-center justify-between gap-2">
          <div className="relative w-64">
            <Search
              strokeWidth={1.75}
              aria-hidden="true"
              className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <Input
              className="h-7 pl-8 text-xs bg-background"
              placeholder="Tìm mã, tên hoặc nhóm…"
              aria-label="Tìm sản phẩm"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
            {filtered.length} / {masterItems.length}
          </span>
        </div>

        <Table
          ariaLabel="Danh mục sản phẩm"
          containerClassName="max-h-[calc(100vh-310px)]"
        >
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-16 text-center">Dùng</TableHead>
              <TableHead className="w-28">Mã hàng</TableHead>
              <TableHead className="min-w-52">Tên sản phẩm</TableHead>
              <TableHead className="w-16 text-center">Đơn vị</TableHead>
              <TableHead className="w-36">Nhóm</TableHead>
              <TableHead className="w-14 text-right">Xóa</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="text-center py-10 text-xs text-muted-foreground"
                >
                  {masterItems.length === 0
                    ? "Chưa có sản phẩm nào trong danh mục. Bấm “Lấy từ file tháng” ở góc trên hoặc chạy đối chiếu ngày đầu tiên để tự động đồng bộ."
                    : "Không tìm thấy sản phẩm nào khớp bộ lọc."}
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((m) => (
                <TableRow key={m.itemId}>
                  <TableCell className="text-center">
                    <Checkbox
                      checked={m.isActive}
                      aria-label={`Kích hoạt ${m.itemId}`}
                      onCheckedChange={(v) =>
                        void upsertMasterItem({
                          ...m,
                          isActive: Boolean(v),
                        })
                      }
                    />
                  </TableCell>
                  <TableCell
                    translate="no"
                    className="font-mono text-xs font-medium select-text"
                  >
                    {m.itemId}
                  </TableCell>
                  <TableCell className="text-xs select-text">{m.itemName}</TableCell>
                  <TableCell className="text-center text-[11px] text-muted-foreground">
                    {m.unitId}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-[10px]">
                      {formatProductGroupVn(m.productGroup)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 hover:text-destructive"
                      aria-label={`Xóa ${m.itemId}`}
                      onClick={() =>
                        setDeleteTarget({
                          itemId: m.itemId,
                          itemName: m.itemName,
                        })
                      }
                    >
                      <Trash2 strokeWidth={1.75} aria-hidden="true" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </section>

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Xóa sản phẩm khỏi danh mục?</DialogTitle>
            <DialogDescription>
              Bạn sắp xóa{" "}
              <strong className="font-mono text-foreground">
                {deleteTarget?.itemId}
              </strong>{" "}
              ({deleteTarget?.itemName}) và các mã gộp chung liên quan. Lịch sử
              đối chiếu các ngày cũ vẫn được giữ nguyên.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Hủy
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (deleteTarget) {
                  const id = deleteTarget.itemId;
                  setDeleteTarget(null);
                  void handleDelete(id);
                }
              }}
            >
              Xóa sản phẩm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
