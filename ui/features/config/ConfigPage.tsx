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
    <div className="max-w-6xl mx-auto">
      <Tabs defaultValue="master" className="space-y-4">
        <TabsList>
          <TabsTrigger value="master">
            Master List ({masterCount})
          </TabsTrigger>
          <TabsTrigger value="alias">
            Ánh xạ Alias ({aliasCount})
          </TabsTrigger>
          <TabsTrigger value="exclusion">
            Quy tắc loại trừ ({ruleCount})
          </TabsTrigger>
        </TabsList>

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
