import { useState } from "react";
import { ArrowRight, Info, Plus, Trash2 } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { extractErrorMessage } from "@/lib/format";
import { useConfigStore } from "@/store/useConfigStore";

export function AliasMappingTab() {
  const aliases = useConfigStore((s) => s.aliases);
  const upsertAlias = useConfigStore((s) => s.upsertAlias);
  const deleteAlias = useConfigStore((s) => s.deleteAlias);

  const [sourceCode, setSourceCode] = useState("");
  const [targetItemId, setTargetItemId] = useState("");
  const [sourceNameHint, setSourceNameHint] = useState("");
  const [appliesTo, setAppliesTo] = useState("ALL");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    if (!sourceCode.trim() || !targetItemId.trim()) return;
    setError(null);
    try {
      await upsertAlias({
        sourceCode: sourceCode.trim().toUpperCase(),
        targetItemId: targetItemId.trim().toUpperCase(),
        sourceNameHint: sourceNameHint.trim() || null,
        appliesTo,
        note: note.trim() || null,
      });
      setSourceCode("");
      setTargetItemId("");
      setSourceNameHint("");
      setNote("");
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  return (
    <div className="space-y-4">
      <Alert className="border-sky-200 bg-sky-50/70">
        <Info className="text-sky-700" />
        <AlertTitle className="text-sky-950 text-xs font-semibold">
          Lưu ý kiểm tra mã POS cho dòng Pound Cake
        </AlertTitle>
        <AlertDescription className="text-xs text-sky-900">
          Mặc định đã cấu hình sẵn{" "}
          <code className="font-semibold">VN102159 → VN201074</code> (Caramel
          Walnut Pound Cake). Vui lòng xác minh thêm xem{" "}
          <code className="font-semibold">VN201075</code>{" "}
          <em>((CK) SEMI CHOCOLATE POUND CAKE)</em> có mã bán POS khác nhau hay
          không để bổ sung kịp thời.
        </AlertDescription>
      </Alert>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <Card className="py-4 gap-3">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="text-sm">
            Bảng ánh xạ SKU tương đương (Alias · {aliases.length} cặp)
          </CardTitle>
          <CardDescription className="text-xs">
            Tự động cộng dồn sản lượng từ mã bán POS / mã phụ về đúng dòng mã
            kho / CK trong Master List.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-3 rounded-lg border bg-muted/30">
            <Input
              className="sm:col-span-2 h-8 text-xs bg-white font-mono uppercase"
              placeholder="Mã nguồn (POS)"
              value={sourceCode}
              onChange={(e) => setSourceCode(e.target.value)}
            />
            <Input
              className="sm:col-span-2 h-8 text-xs bg-white font-mono uppercase"
              placeholder="Mã đích (Master)"
              value={targetItemId}
              onChange={(e) => setTargetItemId(e.target.value)}
            />
            <Input
              className="sm:col-span-3 h-8 text-xs bg-white"
              placeholder="Gợi ý tên bánh..."
              value={sourceNameHint}
              onChange={(e) => setSourceNameHint(e.target.value)}
            />
            <Select value={appliesTo} onValueChange={setAppliesTo}>
              <SelectTrigger size="sm" className="sm:col-span-2 h-8 text-xs bg-white w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Mọi nguồn</SelectItem>
                <SelectItem value="SALES">Chỉ Bán POS</SelectItem>
                <SelectItem value="NHAP">Chỉ Nhập kho</SelectItem>
                <SelectItem value="XUAT">Chỉ Xuất hủy</SelectItem>
                <SelectItem value="KIEMKE">Chỉ Kiểm kê</SelectItem>
              </SelectContent>
            </Select>
            <Input
              className="sm:col-span-2 h-8 text-xs bg-white"
              placeholder="Ghi chú..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <Button
              size="sm"
              className="sm:col-span-1 h-8 text-xs"
              disabled={!sourceCode.trim() || !targetItemId.trim()}
              onClick={() => void handleSave()}
            >
              <Plus />
              Lưu
            </Button>
          </div>

          <div className="rounded-lg border overflow-hidden">
            <Table>
              <TableHeader className="bg-slate-100">
                <TableRow>
                  <TableHead className="text-xs w-44">Ánh xạ</TableHead>
                  <TableHead className="text-xs">Gợi ý tên nguồn</TableHead>
                  <TableHead className="text-xs w-28">Áp dụng</TableHead>
                  <TableHead className="text-xs">Ghi chú</TableHead>
                  <TableHead className="text-xs text-right w-16">Xóa</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {aliases.map((a) => (
                  <TableRow key={a.sourceCode}>
                    <TableCell className="text-xs font-mono">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <span>{a.sourceCode}</span>
                        <ArrowRight className="size-3.5 text-amber-700" />
                        <span className="text-sky-800">{a.targetItemId}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-xs">
                      {a.sourceNameHint ?? "—"}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[10px]">
                        {a.appliesTo}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {a.note ?? "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7 text-muted-foreground hover:text-red-700"
                        onClick={() => void deleteAlias(a.sourceCode)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
