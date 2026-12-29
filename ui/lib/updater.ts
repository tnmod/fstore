import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";

import { isTauriRuntime } from "@/lib/tauri";

export const FALLBACK_APP_VERSION = "0.1.0";

export async function getAppVersion(): Promise<string> {
  if (!isTauriRuntime()) {
    return FALLBACK_APP_VERSION;
  }
  try {
    return await getVersion();
  } catch {
    return FALLBACK_APP_VERSION;
  }
}

export async function checkForUpdate(): Promise<Update | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return check();
}

export async function relaunchApp(): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await relaunch();
}

export function formatReleaseDateVn(raw?: string | null): string | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type { Update };
