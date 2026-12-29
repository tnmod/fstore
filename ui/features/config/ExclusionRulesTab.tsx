import { useState } from "react";
import { Plus, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import type { ExclusionRuleType } from "@/types/fstore";

const RULE_TYPE_LABELS: Record<ExclusionRuleType, string> = {
  GROUP: "Nhóm hàng",
  CATEGORY: "Phân loại",
  NAME_CONTAINS: "Tên có chứa",
  CODE_PREFIX: "Mã bắt đầu bằng",
  CODE_EXACT: "Đúng mã này",
};

export function ExclusionRulesTab() {
  const exclusionRules = useConfigStore((s) => s.exclusionRules);
  const upsertRule = useConfigStore((s) => s.upsertRule);
  const deleteRule = useConfigStore((s) => s.deleteRule);

  const [ruleType, setRuleType] = useState<ExclusionRuleType>("CODE_PREFIX");
  const [pattern, setPattern] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleAdd = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!pattern.trim()) return;
    setError(null);
    const val = pattern.trim();
    try {
      await upsertRule({
        ruleType,
        pattern: val,
        isActive: true,
      });
      setPattern("");
      toast.success(`Đã thêm quy tắc loại trừ “${val}”`);
    } catch (err) {
      const msg = extractErrorMessage(err);
      setError(msg);
      toast.error(msg);
    }
  };

  const handleDelete = async (id: number, pat: string) => {
    try {
      await deleteRule(id);
      toast.success(`Đã xóa quy tắc “${pat}”`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    }
  };

  return (
    <div className="space-y-3">
      <Alert variant="info">
        <ShieldCheck strokeWidth={1.75} aria-hidden="true" />
        <AlertTitle>
          Sản phẩm đã có trong danh mục luôn được giữ lại
        </AlertTitle>
        <AlertDescription>
          Quy tắc bỏ qua chỉ áp dụng cho hàng ngoài danh mục (như nguyên liệu,
          đồ uống, hàng sỉ). Những bánh có tên chứa{" "}
          <code translate="no" className="font-mono font-semibold text-foreground">
            (CK)
          </code>{" "}
          nhưng đã nằm trong danh mục như{" "}
          <code translate="no" className="font-mono">VN201074</code>,{" "}
          <code translate="no" className="font-mono">VN201075</code> vẫn được
          đối chiếu bình thường.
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
            Hàng bỏ qua tự động (
            <span className="font-mono tabular-nums">
              {exclusionRules.length}
            </span>
            )
          </h2>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Tự bỏ qua nguyên liệu, đồ uống, hàng sỉ… không cần xóa tay trong
            file Excel.
          </p>
        </div>

        <form
          onSubmit={(e) => void handleAdd(e)}
          className="px-4 py-3 border-b border-border bg-sidebar grid grid-cols-1 sm:grid-cols-12 gap-2"
        >
          <Select
            value={ruleType}
            onValueChange={(v) => setRuleType(v as ExclusionRuleType)}
          >
            <SelectTrigger
              aria-label="Điều kiện bỏ qua"
              className="sm:col-span-4 bg-card w-full"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(RULE_TYPE_LABELS) as ExclusionRuleType[]).map(
                (k) => (
                  <SelectItem key={k} value={k} className="text-xs">
                    {RULE_TYPE_LABELS[k]}
                  </SelectItem>
                ),
              )}
            </SelectContent>
          </Select>
          <Input
            className="sm:col-span-6 bg-card font-mono"
            placeholder="Ví dụ: VN200, (CK), BEVERAGE…"
            aria-label="Nội dung cần bỏ qua"
            autoComplete="off"
            spellCheck={false}
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
          />
          <Button
            type="submit"
            className="sm:col-span-2 whitespace-nowrap"
            disabled={!pattern.trim()}
          >
            <Plus strokeWidth={1.75} aria-hidden="true" />
            Thêm
          </Button>
        </form>

        <Table ariaLabel="Danh sách hàng bỏ qua">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-16 text-center">Bật</TableHead>
              <TableHead className="w-52">Điều kiện</TableHead>
              <TableHead>Giá trị</TableHead>
              <TableHead className="w-14 text-right">Xóa</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {exclusionRules.map((r) => (
              <TableRow key={r.id ?? `${r.ruleType}-${r.pattern}`}>
                <TableCell className="text-center">
                  <Checkbox
                    checked={r.isActive}
                    aria-label={`Bật quy tắc ${r.pattern}`}
                    onCheckedChange={(v) =>
                      void upsertRule({ ...r, isActive: Boolean(v) })
                    }
                  />
                </TableCell>
                <TableCell>
                  <Badge variant="outline" className="text-[10px]">
                    {RULE_TYPE_LABELS[r.ruleType]}
                  </Badge>
                </TableCell>
                <TableCell
                  translate="no"
                  className="font-mono text-xs font-medium select-text"
                >
                  {r.pattern}
                </TableCell>
                <TableCell className="text-right">
                  {r.id != null ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 hover:text-destructive"
                      aria-label={`Xóa quy tắc ${r.pattern}`}
                      onClick={() => void handleDelete(r.id!, r.pattern)}
                    >
                      <Trash2 strokeWidth={1.75} aria-hidden="true" />
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </div>
  );
}
