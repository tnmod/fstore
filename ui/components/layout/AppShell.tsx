import type { ReactNode } from "react";
import { Toaster } from "sonner";

import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useThemeStore } from "@/store/useThemeStore";

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const resolvedTheme = useThemeStore((s) => s.resolvedTheme);

  return (
    <TooltipProvider delayDuration={120}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:rounded-md focus:bg-primary focus:px-3 focus:py-1.5 focus:text-xs focus:font-medium focus:text-primary-foreground focus:outline-none focus:ring-2 focus:ring-ring"
      >
        Chuyển đến nội dung chính
      </a>
      <div className="h-screen w-screen overflow-hidden flex bg-background text-foreground">
        <Sidebar />
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <Header />
          <main
            id="main-content"
            className="flex-1 min-h-0 flex flex-col overflow-y-auto px-4 py-3 lg:px-5"
          >
            {children}
          </main>
        </div>
      </div>
      <Toaster
        position="bottom-right"
        offset={{ bottom: 16, right: 16 }}
        theme={resolvedTheme}
        closeButton
        toastOptions={{
          className:
            "font-sans text-xs border border-border bg-card text-foreground shadow-sm",
        }}
      />
    </TooltipProvider>
  );
}
