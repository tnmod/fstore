import { useEffect, useRef } from "react";

import { AppShell } from "@/components/layout/AppShell";
import { UpdateDialog } from "@/components/updater/UpdateDialog";
import { ConfigPage } from "@/features/config/ConfigPage";
import { SessionHistoryPage } from "@/features/history/SessionHistoryPage";
import { ReconcilePage } from "@/features/reconcile/ReconcilePage";
import { cn } from "@/lib/utils";
import { useConfigStore } from "@/store/useConfigStore";
import { useNavigationStore } from "@/store/useNavigationStore";
import { useReconcileStore } from "@/store/useReconcileStore";
import { useThemeStore } from "@/store/useThemeStore";
import { useUpdaterStore } from "@/store/useUpdaterStore";

function App() {
  const activeRoute = useNavigationStore((s) => s.activeRoute);
  const initialRouteRef = useRef(activeRoute);
  const hasNavigatedRef = useRef(false);
  if (activeRoute !== initialRouteRef.current) {
    hasNavigatedRef.current = true;
  }
  const hasNavigated = hasNavigatedRef.current;
  const loadConfig = useConfigStore((s) => s.loadAll);
  const loadLatestDraft = useReconcileStore((s) => s.loadLatestDraft);
  const flushDraftSave = useReconcileStore((s) => s.flushDraftSave);
  const initThemeListener = useThemeStore((s) => s.initThemeListener);
  const loadCurrentVersion = useUpdaterStore((s) => s.loadCurrentVersion);
  const checkOnStartup = useUpdaterStore((s) => s.checkOnStartup);

  useEffect(() => {
    const cleanupTheme = initThemeListener();
    void loadConfig();
    void loadLatestDraft();
    void loadCurrentVersion();
    const handleFlush = () => flushDraftSave();
    const handleVis = () => {
      if (document.visibilityState === "hidden") flushDraftSave();
    };
    window.addEventListener("pagehide", handleFlush);
    window.addEventListener("beforeunload", handleFlush);
    document.addEventListener("visibilitychange", handleVis);
    const timer = window.setTimeout(() => {
      if (!import.meta.env.DEV) {
        void checkOnStartup();
      }
    }, 2500);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", handleFlush);
      window.removeEventListener("beforeunload", handleFlush);
      document.removeEventListener("visibilitychange", handleVis);
      cleanupTheme();
    };
  }, [
    initThemeListener,
    loadConfig,
    loadLatestDraft,
    flushDraftSave,
    loadCurrentVersion,
    checkOnStartup,
  ]);

  return (
    <AppShell>
      <div
        key={activeRoute}
        className={cn(
          "flex-1 min-h-0 flex flex-col",
          hasNavigated && "motion-view-enter",
        )}
      >
        {activeRoute === "reconcile" ? <ReconcilePage /> : null}
        {activeRoute === "config" ? <ConfigPage /> : null}
        {activeRoute === "history" ? <SessionHistoryPage /> : null}
      </div>
      <UpdateDialog />
    </AppShell>
  );
}

export default App;
