import { useState } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AliasMappingTab } from "@/features/config/AliasMappingTab";
import { ExclusionRulesTab } from "@/features/config/ExclusionRulesTab";
import { MasterListTab } from "@/features/config/MasterListTab";
import { useDirection, useSlidingIndicator } from "@/lib/motion";
import { useConfigStore } from "@/store/useConfigStore";

type ConfigTabKey = "master" | "alias" | "exclusion";

const TAB_ORDER: Record<ConfigTabKey, number> = {
  master: 0,
  alias: 1,
  exclusion: 2,
};

export function ConfigPage() {
  const [activeTab, setActiveTab] = useState<ConfigTabKey>("master");
  const { dir: tabDir, hasChanged: tabChanged } = useDirection(
    TAB_ORDER[activeTab],
  );
  const tabDirAttr = tabChanged
    ? tabDir > 0
      ? "forward"
      : "backward"
    : undefined;
  const { containerRef: tabsListRef, indicatorStyle: tabUnderlineStyle } =
    useSlidingIndicator(activeTab, { axis: "x" });

  const masterCount = useConfigStore((s) => s.masterItems.length);
  const aliasCount = useConfigStore((s) => s.aliases.length);
  const ruleCount = useConfigStore((s) => s.exclusionRules.length);

  return (
    <div className="max-w-5xl mx-auto w-full">
      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as ConfigTabKey)}
        className="space-y-3"
      >
        <div className="border-b border-border">
          <TabsList ref={tabsListRef} className="relative border-b-0">
            <span
              aria-hidden="true"
              style={tabUnderlineStyle}
              className="absolute left-0 -bottom-px h-[2px] bg-foreground rounded-full pointer-events-none"
            />
            <TabsTrigger
              value="master"
              data-indicator-active={activeTab === "master" ? "true" : undefined}
              className="data-[state=active]:border-transparent"
            >
              Sản phẩm
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {masterCount}
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="alias"
              data-indicator-active={activeTab === "alias" ? "true" : undefined}
              className="data-[state=active]:border-transparent"
            >
              Mã gộp chung
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {aliasCount}
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="exclusion"
              data-indicator-active={
                activeTab === "exclusion" ? "true" : undefined
              }
              className="data-[state=active]:border-transparent"
            >
              Hàng bỏ qua
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {ruleCount}
              </span>
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="master" data-tab-dir={tabDirAttr}>
          <MasterListTab />
        </TabsContent>
        <TabsContent value="alias" data-tab-dir={tabDirAttr}>
          <AliasMappingTab />
        </TabsContent>
        <TabsContent value="exclusion" data-tab-dir={tabDirAttr}>
          <ExclusionRulesTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
