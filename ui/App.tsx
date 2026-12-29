import { useEffect } from "react";

import { AppShell } from "@/components/layout/AppShell";
import { ConfigPage } from "@/features/config/ConfigPage";
import { SessionHistoryPage } from "@/features/history/SessionHistoryPage";
import { ReconcilePage } from "@/features/reconcile/ReconcilePage";
import { useConfigStore } from "@/store/useConfigStore";
import { useNavigationStore } from "@/store/useNavigationStore";
import { useReconcileStore } from "@/store/useReconcileStore";
import { useThemeStore } from "@/store/useThemeStore";

function App() {
  const activeRoute = useNavigationStore((s) => s.activeRoute);
  const loadConfig = useConfigStore((s) => s.loadAll);
  const loadLatestDraft = useReconcileStore((s) => s.loadLatestDraft);
  const initThemeListener = useThemeStore((s) => s.initThemeListener);

  useEffect(() => {
    const cleanupTheme = initThemeListener();
    void loadConfig();
    void loadLatestDraft();
    return cleanupTheme;
  }, [initThemeListener, loadConfig, loadLatestDraft]);

  return (
    <AppShell>
      {activeRoute === "reconcile" ? <ReconcilePage /> : null}
      {activeRoute === "config" ? <ConfigPage /> : null}
      {activeRoute === "history" ? <SessionHistoryPage /> : null}
    </AppShell>
  );
}

export default App;
