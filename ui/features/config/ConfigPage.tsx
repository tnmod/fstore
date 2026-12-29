import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AliasMappingTab } from "@/features/config/AliasMappingTab";
import { ExclusionRulesTab } from "@/features/config/ExclusionRulesTab";
import { MasterListTab } from "@/features/config/MasterListTab";
import { useConfigStore } from "@/store/useConfigStore";

export function ConfigPage() {
  const masterCount = useConfigStore((s) => s.masterItems.length);
  const aliasCount = useConfigStore((s) => s.aliases.length);
  const ruleCount = useConfigStore((s) => s.exclusionRules.length);

  return (
    <div className="max-w-5xl mx-auto w-full">
      <Tabs defaultValue="master" className="space-y-3">
        <div className="border-b border-border">
          <TabsList className="border-b-0">
            <TabsTrigger value="master">
              Sản phẩm
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {masterCount}
              </span>
            </TabsTrigger>
            <TabsTrigger value="alias">
              Mã gộp chung
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {aliasCount}
              </span>
            </TabsTrigger>
            <TabsTrigger value="exclusion">
              Hàng bỏ qua
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {ruleCount}
              </span>
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="master">
          <MasterListTab />
        </TabsContent>
        <TabsContent value="alias">
          <AliasMappingTab />
        </TabsContent>
        <TabsContent value="exclusion">
          <ExclusionRulesTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
