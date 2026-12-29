import { create } from "zustand";

export type AppRoute = "reconcile" | "config" | "history";

const SIDEBAR_KEY = "fstore-sidebar-collapsed";

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === "1";
  } catch {
    return false;
  }
}

interface NavigationState {
  activeRoute: AppRoute;
  sidebarCollapsed: boolean;
  setActiveRoute: (route: AppRoute) => void;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
}

export const useNavigationStore = create<NavigationState>((set, get) => ({
  activeRoute: "reconcile",
  sidebarCollapsed: readCollapsed(),
  setActiveRoute: (activeRoute) => set({ activeRoute }),
  toggleSidebar: () => {
    const next = !get().sidebarCollapsed;
    try {
      localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
    } catch {
      // ignore storage errors
    }
    set({ sidebarCollapsed: next });
  },
  setSidebarCollapsed: (collapsed) => {
    try {
      localStorage.setItem(SIDEBAR_KEY, collapsed ? "1" : "0");
    } catch {
      // ignore storage errors
    }
    set({ sidebarCollapsed: collapsed });
  },
}));
