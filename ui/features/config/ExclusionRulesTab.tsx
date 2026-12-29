import { useState } from "react";
import { Plus, ShieldCheck, Trash2 } from "lucide-react";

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
  GROUP: "Nhóm hàng (Group)",
  CATEGORY: "Phân loại (Category)",
  NAME_CONTAINS: "Tên chứa chuỗi",
  CODE_PREFIX: "Tiền tố mã hàng",
  CODE_EXACT: "Mã hàng chính xác",
};

export function ExclusionRulesTab() {
  const exclusionRules = useConfigStore((s) => s.exclusionRules);
  const upsertRule = useConfigStore((s) => s.upsertRule);
  const deleteRule = useConfigStore((s) => s.deleteRule);

  const [ruleType, setRuleType] = useState<ExclusionRuleType>("CODE_PREFIX");
  const [pattern, setPattern] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleAdd = async () => {
    if (!pattern.trim()) return;
    setError(null);
    try {
      await upsertRule({
        ruleType,
        pattern: pattern.trim(),
        isActive: true,
      });
      setPattern("");
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  return (
    <div className="space-y-4">
      <Alert className="border-emerald-200 bg-emerald-50/70">
        <ShieldCheck className="text-emerald-700" />
        <AlertTitle className="text-emerald-950 text-xs font-semibold">
          Nguyên tắc ưu tiên an toàn: Left Join luôn chạy TRƯỚC lọc loại trừ
        </AlertTitle>
        <AlertDescription className="text-xs text-emerald-900">
          Quy tắc <code>NAME_CONTAINS = "(CK)"</code> giúp chặn các nguyên liệu
          bán thành phẩm mang tiền tố <code>VN201...</code> (như{" "}
          <code>VN201070</code>, <code>VN201115</code>) gây cảnh báo V3 giả. Vì
          Left Join theo Master List chạy trước nên các bánh chuẩn như{" "}
          <code>VN201074</code> và <code>VN201075</code> vẫn được giữ nguyên
          100%.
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
            Quy tắc loại trừ tự động ({exclusionRules.length} quy tắc)
          </CardTitle>
          <CardDescription className="text-xs">
            Tự động bỏ qua nguyên vật liệu, đồ uống, hàng B2B, bán thành phẩm
            (CK) không thuộc danh sách đối chiếu bánh.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-3 rounded-lg border bg-muted/30">
            <Select
              value={ruleType}
              onValueChange={(v) => setRuleType(v as ExclusionRuleType)}
            >
              <SelectTrigger size="sm" className="sm:col-span-4 h-8 text-xs bg-white w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(
                  Object.keys(RULE_TYPE_LABELS) as ExclusionRuleType[]
                ).map((k) => (
                  <SelectItem key={k} value={k}>
                    {RULE_TYPE_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              className="sm:col-span-6 h-8 text-xs bg-white"
              placeholder="Mẫu khớp (VD: VN200, (CK), BEVERAGE...)"
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
            />
            <Button
              size="sm"
              className="sm:col-span-2 h-8 text-xs"
              disabled={!pattern.trim()}
              onClick={() => void handleAdd()}
            >
              <Plus />
              Thêm quy tắc
            </Button>
          </div>

          <div className="rounded-lg border overflow-hidden">
            <Table>
              <TableHeader className="bg-slate-100">
                <TableRow>
                  <TableHead className="w-16 text-center text-xs">
                    Bật
                  </TableHead>
                  <TableHead className="w-52 text-xs">Loại quy tắc</TableHead>
                  <TableHead className="text-xs">Giá trị khớp</TableHead>
                  <TableHead className="w-16 text-right text-xs">Xóa</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {exclusionRules.map((r) => (
                  <TableRow key={r.id ?? `${r.ruleType}-${r.pattern}`}>
                    <TableCell className="text-center">
                      <Checkbox
                        checked={r.isActive}
                        onCheckedChange={(v) =>
                          void upsertRule({ ...r, isActive: Boolean(v) })
                        }
                      />
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[11px]">
                        {RULE_TYPE_LABELS[r.ruleType]}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs font-semibold">
                      {r.pattern}
                    </TableCell>
                    <TableCell className="text-right">
                      {r.id != null ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7 text-muted-foreground hover:text-red-700"
                          onClick={() => void deleteRule(r.id!)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      ) : null}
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
