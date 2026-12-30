import { useState } from "react";
import { motion } from "motion/react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AliasMappingTab } from "@/features/config/AliasMappingTab";
import { ExclusionRulesTab } from "@/features/config/ExclusionRulesTab";
import { MasterListTab } from "@/features/config/MasterListTab";
import { SPRING_TAB } from "@/lib/motion";
import { useConfigStore } from "@/store/useConfigStore";

type ConfigTabKey = "master" | "alias" | "exclusion";

export function ConfigPage() {
  const [activeTab, setActiveTab] = useState<ConfigTabKey>("master");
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
          <TabsList className="border-b-0">
            <TabsTrigger
              value="master"
              className="data-[state=active]:border-transparent"
            >
              Sản phẩm
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {masterCount}
              </span>
              {activeTab === "master" ? (
                <motion.span
                  layoutId="config-tab-underline"
                  transition={SPRING_TAB}
                  aria-hidden="true"
                  className="absolute inset-x-0 -bottom-px h-[2px] bg-foreground rounded-full pointer-events-none"
                />
              ) : null}
            </TabsTrigger>
            <TabsTrigger
              value="alias"
              className="data-[state=active]:border-transparent"
            >
              Mã gộp chung
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {aliasCount}
              </span>
              {activeTab === "alias" ? (
                <motion.span
                  layoutId="config-tab-underline"
                  transition={SPRING_TAB}
                  aria-hidden="true"
                  className="absolute inset-x-0 -bottom-px h-[2px] bg-foreground rounded-full pointer-events-none"
                />
              ) : null}
            </TabsTrigger>
            <TabsTrigger
              value="exclusion"
              className="data-[state=active]:border-transparent"
            >
              Hàng bỏ qua
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {ruleCount}
              </span>
              {activeTab === "exclusion" ? (
                <motion.span
                  layoutId="config-tab-underline"
                  transition={SPRING_TAB}
                  aria-hidden="true"
                  className="absolute inset-x-0 -bottom-px h-[2px] bg-foreground rounded-full pointer-events-none"
                />
              ) : null}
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
