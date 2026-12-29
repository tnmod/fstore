import { useEffect } from "react";

import { AppShell } from "@/components/layout/AppShell";
import { UpdateDialog } from "@/components/updater/UpdateDialog";
import { ConfigPage } from "@/features/config/ConfigPage";
import { SessionHistoryPage } from "@/features/history/SessionHistoryPage";
import { ReconcilePage } from "@/features/reconcile/ReconcilePage";
import { useConfigStore } from "@/store/useConfigStore";
import { useNavigationStore } from "@/store/useNavigationStore";
import { useReconcileStore } from "@/store/useReconcileStore";
import { useThemeStore } from "@/store/useThemeStore";
import { useUpdaterStore } from "@/store/useUpdaterStore";

function App() {
  const activeRoute = useNavigationStore((s) => s.activeRoute);
  const loadConfig = useConfigStore((s) => s.loadAll);
  const loadLatestDraft = useReconcileStore((s) => s.loadLatestDraft);
  const initThemeListener = useThemeStore((s) => s.initThemeListener);
  const loadCurrentVersion = useUpdaterStore((s) => s.loadCurrentVersion);
  const checkForUpdates = useUpdaterStore((s) => s.checkForUpdates);

  useEffect(() => {
    const cleanupTheme = initThemeListener();
    void loadConfig();
    void loadLatestDraft();
    void loadCurrentVersion();
    const timer = window.setTimeout(() => {
      if (!import.meta.env.DEV) {
        void checkForUpdates({ silent: true });
      }
    }, 3000);
    return () => {
      window.clearTimeout(timer);
      cleanupTheme();
    };
  }, [
    initThemeListener,
    loadConfig,
    loadLatestDraft,
    loadCurrentVersion,
    checkForUpdates,
  ]);

  return (
    <AppShell>
      {activeRoute === "reconcile" ? <ReconcilePage /> : null}
      {activeRoute === "config" ? <ConfigPage /> : null}
      {activeRoute === "history" ? <SessionHistoryPage /> : null}
      <UpdateDialog />
    </AppShell>
  );
}

export default App;
