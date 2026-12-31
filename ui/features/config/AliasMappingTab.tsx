import { useState } from "react";
import { ArrowRight, Info, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { extractErrorMessage, sourceShortLabel } from "@/lib/format";
import { useConfigStore } from "@/store/useConfigStore";

export function AliasMappingTab() {
  const aliases = useConfigStore((s) => s.aliases);
  const masterItems = useConfigStore((s) => s.masterItems);
  const upsertAlias = useConfigStore((s) => s.upsertAlias);
  const deleteAlias = useConfigStore((s) => s.deleteAlias);

  const [sourceCode, setSourceCode] = useState("");
  const [targetItemId, setTargetItemId] = useState("");
  const [sourceNameHint, setSourceNameHint] = useState("");
  const [appliesTo, setAppliesTo] = useState("ALL");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const src = sourceCode.trim().toUpperCase();
    const tgt = targetItemId.trim().toUpperCase();
    if (!src || !tgt) {
      const msg = "Vui lòng nhập đầy đủ mã phụ và mã chính.";
      setError(msg);
      toast.error(msg);
      return;
    }
    if (src === tgt) {
      const msg = `Mã '${src}' không thể tự gộp vào chính nó.`;
      setError(msg);
      toast.error(msg);
      return;
    }
    const isActiveMaster = masterItems.some(
      (m) => m.isActive && m.itemId.trim().toUpperCase() === src,
    );
    if (isActiveMaster) {
      const msg = `Mã '${src}' đang có trong danh mục chính — không thể đặt làm mã phụ.`;
      setError(msg);
      toast.error(msg);
      return;
    }
    setError(null);
    try {
      await upsertAlias({
        sourceCode: src,
        targetItemId: tgt,
        sourceNameHint: sourceNameHint.trim() || null,
        appliesTo,
        note: note.trim() || null,
      });
      setSourceCode("");
      setTargetItemId("");
      setSourceNameHint("");
      setNote("");
      toast.success(`Đã gộp mã ${src} → ${tgt}`);
    } catch (err) {
      const msg = extractErrorMessage(err);
      setError(msg);
      toast.error(msg);
    }
  };

  const handleDelete = async (code: string) => {
    try {
      await deleteAlias(code);
      toast.success(`Đã xóa cặp mã ${code}`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    }
  };

  return (
    <div className="space-y-3">
      <Alert variant="info">
        <Info strokeWidth={1.75} aria-hidden="true" />
        <AlertTitle>Lưu ý mã bán hàng cho dòng Pound Cake</AlertTitle>
        <AlertDescription>
          Hệ thống đã gộp sẵn{" "}
          <code translate="no" className="font-mono font-semibold text-foreground">
            VN102159 → VN201074
          </code>{" "}
          <em>(Caramel Walnut Pound Cake)</em> và{" "}
          <code translate="no" className="font-mono font-semibold text-foreground">
            VN102160 → VN201075
          </code>{" "}
          <em>(Chocolate Pound Cake)</em>. Bạn có thể thêm cặp mã mới ngay bên dưới nếu phát sinh mã bán khác mã kho.
        </AlertDescription>
      </Alert>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <section className="rounded-lg border border-border bg-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border">
          <h2 className="text-xs font-semibold text-foreground">
            Mã gộp chung (
            <span className="font-mono tabular-nums">{aliases.length}</span> cặp)
          </h2>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Dùng khi một loại bánh có mã bán hàng khác mã kho — số lượng sẽ tự
            cộng dồn về đúng một dòng.
          </p>
        </div>

        <form
          onSubmit={(e) => void handleSave(e)}
          className="px-4 py-3 border-b border-border bg-sidebar grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2"
        >
          <Input
            className="lg:col-span-2 bg-card font-mono uppercase"
            placeholder="Mã phụ"
            aria-label="Mã phụ cần gộp"
            autoComplete="off"
            spellCheck={false}
            value={sourceCode}
            onChange={(e) => setSourceCode(e.target.value)}
          />
          <Input
            className="lg:col-span-2 bg-card font-mono uppercase"
            placeholder="Mã chính"
            aria-label="Mã chính trong danh mục"
            autoComplete="off"
            spellCheck={false}
            value={targetItemId}
            onChange={(e) => setTargetItemId(e.target.value)}
          />
          <Input
            className="sm:col-span-2 lg:col-span-4 bg-card"
            placeholder="Tên bánh (không bắt buộc)…"
            aria-label="Tên bánh"
            autoComplete="off"
            value={sourceNameHint}
            onChange={(e) => setSourceNameHint(e.target.value)}
          />
          <Select value={appliesTo} onValueChange={setAppliesTo}>
            <SelectTrigger
              aria-label="Áp dụng cho file nào"
              className="lg:col-span-2 bg-card w-full"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Tất cả file</SelectItem>
              <SelectItem value="SALES">Chỉ Bán hàng</SelectItem>
              <SelectItem value="NHAP">Chỉ Nhập kho</SelectItem>
              <SelectItem value="XUAT">Chỉ Xuất hủy</SelectItem>
              <SelectItem value="KIEMKE">Chỉ Kiểm kê</SelectItem>
            </SelectContent>
          </Select>
          <Button
            type="submit"
            className="lg:col-span-2 whitespace-nowrap"
            disabled={!sourceCode.trim() || !targetItemId.trim()}
          >
            <Plus strokeWidth={1.75} aria-hidden="true" />
            Thêm cặp mã
          </Button>
          <Input
            className="sm:col-span-2 lg:col-span-12 bg-card"
            placeholder="Ghi chú thêm (nếu có)…"
            aria-label="Ghi chú"
            autoComplete="off"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </form>

        <Table ariaLabel="Danh sách mã gộp chung">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-52">Mã gộp</TableHead>
              <TableHead>Tên sản phẩm</TableHead>
              <TableHead className="w-24">Áp dụng</TableHead>
              <TableHead>Ghi chú</TableHead>
              <TableHead className="text-right w-14">Xóa</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {aliases.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="text-center py-8 text-xs text-muted-foreground"
                >
                  Chưa có cặp mã nào được gộp chung.
                </TableCell>
              </TableRow>
            ) : (
              aliases.map((a) => (
                <TableRow key={a.sourceCode}>
                  <TableCell className="text-xs font-mono select-text">
                    <div className="flex items-center gap-1.5 font-medium">
                      <span translate="no">{a.sourceCode}</span>
                      <ArrowRight
                        strokeWidth={1.75}
                        aria-hidden="true"
                        className="size-3 text-muted-foreground"
                      />
                      <span translate="no" className="font-semibold">
                        {a.targetItemId}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-xs select-text">
                    {a.sourceNameHint ?? "—"}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-[10px]">
                      {sourceShortLabel(a.appliesTo)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground whitespace-normal max-w-64 leading-relaxed">
                    {a.note ?? "—"}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 hover:text-destructive"
                      aria-label={`Xóa cặp mã ${a.sourceCode}`}
                      onClick={() => void handleDelete(a.sourceCode)}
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
    </div>
  );
}
