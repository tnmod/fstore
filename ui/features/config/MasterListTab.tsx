import { useMemo, useState } from "react";
import { FileSpreadsheet, Loader2, Plus, Search, Trash2 } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { extractErrorMessage } from "@/lib/format";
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
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return masterItems;
    return masterItems.filter(
      (m) =>
        m.itemId.toLowerCase().includes(q) ||
        m.itemName.toLowerCase().includes(q) ||
        m.productGroup.toLowerCase().includes(q),
    );
  }, [masterItems, query]);

  const handleAdd = async () => {
    if (!itemId.trim() || !itemName.trim()) return;
    setError(null);
    setStatusMsg(null);
    try {
      await upsertMasterItem({
        itemId: itemId.trim().toUpperCase(),
        itemName: itemName.trim(),
        unitId: unitId.trim().toUpperCase() || "CAI",
        productGroup: productGroup.trim().toUpperCase() || "OTHER",
        sortOrder: masterItems.length,
        isActive: true,
      });
      setItemId("");
      setItemName("");
      setStatusMsg("Đã lưu sản phẩm vào Master List.");
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleSyncFromExcel = async () => {
    const paths = await pickExcelFiles(false);
    if (!paths[0]) return;
    setSyncing(true);
    setError(null);
    setStatusMsg(null);
    try {
      const count = await syncMasterFromWorkbook(paths[0], null);
      setStatusMsg(`Đã đồng bộ ${count} sản phẩm từ file Excel tổng tháng.`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-4">
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {statusMsg ? (
        <Alert variant="success">
          <AlertDescription>{statusMsg}</AlertDescription>
        </Alert>
      ) : null}

      <Card className="py-4 gap-3">
        <CardHeader className="px-4 pb-0 flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-sm">
              Danh mục sản phẩm chuẩn (Master List · {masterItems.length} mã)
            </CardTitle>
            <CardDescription>
              Dùng làm gốc cho Left Join trước khi áp dụng mọi quy tắc loại trừ.
              Tự động đồng bộ khi chốt Chế độ A.
            </CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={syncing}
            onClick={() => void handleSyncFromExcel()}
          >
            {syncing ? (
              <Loader2 className="animate-spin" />
            ) : (
              <FileSpreadsheet className="size-3.5 text-brand-gold" />
            )}
            Đồng bộ từ Excel tổng tháng
          </Button>
        </CardHeader>

        <CardContent className="px-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2 p-3 rounded-xl border border-border bg-muted/35">
            <Input
              className="lg:col-span-2 h-8 text-xs bg-background font-mono uppercase"
              placeholder="Mã: VN102476"
              value={itemId}
              onChange={(e) => setItemId(e.target.value)}
            />
            <Input
              className="lg:col-span-4 h-8 text-xs bg-background"
              placeholder="Tên sản phẩm chuẩn..."
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
            />
            <Input
              className="lg:col-span-2 h-8 text-xs bg-background uppercase"
              placeholder="ĐVT (CAI)"
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
            />
            <Input
              className="lg:col-span-2 h-8 text-xs bg-background uppercase"
              placeholder="Nhóm hàng"
              value={productGroup}
              onChange={(e) => setProductGroup(e.target.value)}
            />
            <Button
              size="sm"
              className="sm:col-span-2 lg:col-span-2 h-8 text-xs whitespace-nowrap"
              disabled={!itemId.trim() || !itemName.trim()}
              onClick={() => void handleAdd()}
            >
              <Plus className="size-3.5" />
              Lưu mã
            </Button>
          </div>

          <div className="relative w-72">
            <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
            <Input
              className="h-8 pl-8 text-xs bg-background"
              placeholder="Tìm mã, tên hoặc nhóm..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div className="rounded-xl border border-border/80 overflow-hidden">
            <Table
              ariaLabel="Danh mục Master List"
              containerClassName="max-h-[50vh]"
            >
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-20 text-center">Hoạt động</TableHead>
                  <TableHead className="w-28">Mã hàng</TableHead>
                  <TableHead className="min-w-52">Tên chuẩn</TableHead>
                  <TableHead className="w-16 text-center">ĐVT</TableHead>
                  <TableHead className="w-36">Nhóm</TableHead>
                  <TableHead className="w-16 text-right">Xóa</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="text-center py-8 text-xs text-muted-foreground"
                    >
                      Chưa có sản phẩm nào trong Master List SQLite.
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((m) => (
                    <TableRow key={m.itemId}>
                      <TableCell className="text-center">
                        <Checkbox
                          checked={m.isActive}
                          onCheckedChange={(v) =>
                            void upsertMasterItem({
                              ...m,
                              isActive: Boolean(v),
                            })
                          }
                        />
                      </TableCell>
                      <TableCell className="font-mono text-xs font-semibold">
                        {m.itemId}
                      </TableCell>
                      <TableCell className="text-xs">{m.itemName}</TableCell>
                      <TableCell className="text-center text-xs text-muted-foreground">
                        {m.unitId}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px]">
                          {m.productGroup}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7 text-muted-foreground hover:text-destructive"
                          aria-label={`Xóa ${m.itemId}`}
                          onClick={() => void deleteMasterItem(m.itemId)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
