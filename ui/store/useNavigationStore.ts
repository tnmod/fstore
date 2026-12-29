import { create } from "zustand";

export type AppRoute = "reconcile" | "config" | "history";

interface NavigationState {
  activeRoute: AppRoute;
  setActiveRoute: (route: AppRoute) => void;
}

export const useNavigationStore = create<NavigationState>((set) => ({
  activeRoute: "reconcile",
  setActiveRoute: (activeRoute) => set({ activeRoute }),
}));
