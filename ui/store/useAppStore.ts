import { create } from "zustand";

interface AppState {
  count: number;
  rustMessage: string;
  increment: () => void;
  reset: () => void;
  setRustMessage: (msg: string) => void;
}

export const useAppStore = create<AppState>((set) => ({
  count: 0,
  rustMessage: "",
  increment: () => set((state) => ({ count: state.count + 1 })),
  reset: () => set({ count: 0, rustMessage: "" }),
  setRustMessage: (msg) => set({ rustMessage: msg }),
}));
