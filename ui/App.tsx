import { useEffect } from "react";

import { AppShell } from "@/components/layout/AppShell";
import { ConfigPage } from "@/features/config/ConfigPage";
import { SessionHistoryPage } from "@/features/history/SessionHistoryPage";
import { ReconcilePage } from "@/features/reconcile/ReconcilePage";
import { useConfigStore } from "@/store/useConfigStore";
import { useNavigationStore } from "@/store/useNavigationStore";
import { useReconcileStore } from "@/store/useReconcileStore";

function App() {
  const activeRoute = useNavigationStore((s) => s.activeRoute);
  const loadConfig = useConfigStore((s) => s.loadAll);
  const loadLatestDraft = useReconcileStore((s) => s.loadLatestDraft);

  useEffect(() => {
    void loadConfig();
    void loadLatestDraft();
  }, [loadConfig, loadLatestDraft]);

  return (
    <AppShell>
      {activeRoute === "reconcile" ? <ReconcilePage /> : null}
      {activeRoute === "config" ? <ConfigPage /> : null}
      {activeRoute === "history" ? <SessionHistoryPage /> : null}
    </AppShell>
  );
}

export default App;
