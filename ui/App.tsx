import { useEffect } from "react";
import { AnimatePresence, motion } from "motion/react";

import { AppShell } from "@/components/layout/AppShell";
import { UpdateDialog } from "@/components/updater/UpdateDialog";
import { ConfigPage } from "@/features/config/ConfigPage";
import { SessionHistoryPage } from "@/features/history/SessionHistoryPage";
import { ReconcilePage } from "@/features/reconcile/ReconcilePage";
import { TRANSITION_BASE } from "@/lib/motion";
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
  const checkOnStartup = useUpdaterStore((s) => s.checkOnStartup);

  useEffect(() => {
    const cleanupTheme = initThemeListener();
    void loadConfig();
    void loadLatestDraft();
    void loadCurrentVersion();
    const timer = window.setTimeout(() => {
      if (!import.meta.env.DEV) {
        void checkOnStartup();
      }
    }, 2500);
    return () => {
      window.clearTimeout(timer);
      cleanupTheme();
    };
  }, [
    initThemeListener,
    loadConfig,
    loadLatestDraft,
    loadCurrentVersion,
    checkOnStartup,
  ]);

  return (
    <AppShell>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={activeRoute}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={TRANSITION_BASE}
          className="flex-1 min-h-0 flex flex-col"
        >
          {activeRoute === "reconcile" ? <ReconcilePage /> : null}
          {activeRoute === "config" ? <ConfigPage /> : null}
          {activeRoute === "history" ? <SessionHistoryPage /> : null}
        </motion.div>
      </AnimatePresence>
      <UpdateDialog />
    </AppShell>
  );
}

export default App;
