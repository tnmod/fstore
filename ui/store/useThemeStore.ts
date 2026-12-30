import { create } from "zustand";

import { transitionThemeChange } from "@/lib/motion";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "fstore-theme";

function readStoredPreference(): ThemePreference {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    if (val === "light" || val === "dark") return val;
  } catch {
    // ignore storage access errors
  }
  return "system";
}

function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || !window.matchMedia) return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function resolveTheme(pref: ThemePreference): ResolvedTheme {
  return pref === "system" ? getSystemTheme() : pref;
}

function applyThemeToDom(pref: ThemePreference, resolved: ResolvedTheme) {
  if (typeof document === "undefined") return;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute("content", pref === "system" ? "light dark" : pref);
  }
  document.documentElement.classList.toggle("dark", resolved === "dark");
}

interface ThemeState {
  theme: ThemePreference;
  resolvedTheme: ResolvedTheme;
  systemTheme: ResolvedTheme;
  setTheme: (pref: ThemePreference) => void;
  toggleTheme: () => void;
  initThemeListener: () => () => void;
}

const initialPref = readStoredPreference();
const initialSystem = getSystemTheme();
const initialResolved = resolveTheme(initialPref);

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: initialPref,
  resolvedTheme: initialResolved,
  systemTheme: initialSystem,

  setTheme: (pref) => {
    try {
      if (pref === "system") {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, pref);
      }
    } catch {
      // ignore storage errors while still updating DOM
    }
    const systemTheme = getSystemTheme();
    const resolvedTheme = pref === "system" ? systemTheme : pref;
    const changed = resolvedTheme !== get().resolvedTheme;
    if (changed) {
      transitionThemeChange(() => applyThemeToDom(pref, resolvedTheme));
    } else {
      applyThemeToDom(pref, resolvedTheme);
    }
    set({ theme: pref, resolvedTheme, systemTheme });
  },

  // Two-state quick toggle per Modern Web Guidance:
  // Always flip opposite of currently rendered scheme; if that matches OS preference,
  // remove the stored override so the app returns to following system automatically.
  toggleTheme: () => {
    const { resolvedTheme } = get();
    const target: ResolvedTheme = resolvedTheme === "dark" ? "light" : "dark";
    const system = getSystemTheme();
    const nextPref: ThemePreference = target === system ? "system" : target;
    get().setTheme(nextPref);
  },

  initThemeListener: () => {
    const syncNow = () => {
      const pref = readStoredPreference();
      const systemTheme = getSystemTheme();
      const resolvedTheme = pref === "system" ? systemTheme : pref;
      applyThemeToDom(pref, resolvedTheme);
      set({ theme: pref, resolvedTheme, systemTheme });
    };

    syncNow();

    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    const onMediaChange = () => {
      const systemTheme: ResolvedTheme = mql.matches ? "dark" : "light";
      const pref = get().theme;
      const resolvedTheme = pref === "system" ? systemTheme : pref;
      applyThemeToDom(pref, resolvedTheme);
      set({ systemTheme, resolvedTheme });
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY || e.key === null) {
        syncNow();
      }
    };

    mql.addEventListener("change", onMediaChange);
    window.addEventListener("storage", onStorage);

    return () => {
      mql.removeEventListener("change", onMediaChange);
      window.removeEventListener("storage", onStorage);
    };
  },
}));
