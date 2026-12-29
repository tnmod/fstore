import type { ReactNode } from "react";

import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  return (
    <TooltipProvider delayDuration={120}>
      <div className="h-screen w-screen overflow-hidden flex bg-slate-50 text-foreground">
        <Sidebar />
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <Header />
          <main className="flex-1 min-h-0 overflow-y-auto p-5">
            {children}
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}
