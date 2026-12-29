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
      <Alert variant="info">
        <Info />
        <AlertTitle>Lưu ý kiểm tra mã POS cho dòng Pound Cake</AlertTitle>
        <AlertDescription>
          <span>
            Mặc định đã cấu hình sẵn{" "}
            <code className="font-mono font-semibold">VN102159 → VN201074</code>{" "}
            (Caramel Walnut Pound Cake). Vui lòng xác minh thêm xem{" "}
            <code className="font-mono font-semibold">VN201075</code>{" "}
            <em>((CK) SEMI CHOCOLATE POUND CAKE)</em> có mã bán POS khác nhau hay
            không để bổ sung kịp thời.
          </span>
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
          <CardDescription>
            Tự động cộng dồn sản lượng từ mã bán POS / mã phụ về đúng dòng mã
            kho / CK trong Master List.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2 p-3 rounded-xl border border-border bg-muted/35">
            <Input
              className="lg:col-span-2 h-8 text-xs bg-background font-mono uppercase"
              placeholder="Mã POS"
              value={sourceCode}
              onChange={(e) => setSourceCode(e.target.value)}
            />
            <Input
              className="lg:col-span-2 h-8 text-xs bg-background font-mono uppercase"
              placeholder="Mã Master"
              value={targetItemId}
              onChange={(e) => setTargetItemId(e.target.value)}
            />
            <Input
              className="sm:col-span-2 lg:col-span-4 h-8 text-xs bg-background"
              placeholder="Gợi ý tên bánh..."
              value={sourceNameHint}
              onChange={(e) => setSourceNameHint(e.target.value)}
            />
            <Select value={appliesTo} onValueChange={setAppliesTo}>
              <SelectTrigger
                size="sm"
                className="lg:col-span-2 h-8 text-xs bg-background w-full"
              >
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
            <Button
              size="sm"
              className="lg:col-span-2 h-8 text-xs whitespace-nowrap"
              disabled={!sourceCode.trim() || !targetItemId.trim()}
              onClick={() => void handleSave()}
            >
              <Plus className="size-3.5" />
              Lưu Alias
            </Button>
            <Input
              className="sm:col-span-2 lg:col-span-12 h-8 text-xs bg-background"
              placeholder="Ghi chú tùy chọn (VD: Cặp mã POS và mã kho CK cùng loại bánh)..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div className="rounded-xl border border-border/80 overflow-hidden">
            <Table ariaLabel="Bảng ánh xạ SKU Alias">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-48">Ánh xạ</TableHead>
                  <TableHead>Gợi ý tên nguồn</TableHead>
                  <TableHead className="w-28">Áp dụng</TableHead>
                  <TableHead>Ghi chú</TableHead>
                  <TableHead className="text-right w-16">Xóa</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {aliases.map((a) => (
                  <TableRow key={a.sourceCode}>
                    <TableCell className="text-xs font-mono">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <span>{a.sourceCode}</span>
                        <ArrowRight className="size-3.5 text-brand-gold" />
                        <span className="text-sky-700 dark:text-sky-300">
                          {a.targetItemId}
                        </span>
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
                    <TableCell className="text-xs text-muted-foreground whitespace-normal max-w-64 leading-relaxed">
                      {a.note ?? "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7 text-muted-foreground hover:text-destructive"
                        aria-label={`Xóa alias ${a.sourceCode}`}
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
