import { getVersion } from "@tauri-apps/api/app";
import { Channel, invoke } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";

import { isTauriRuntime } from "@/lib/tauri";

export const FALLBACK_APP_VERSION = "1.0.1";

export type ReleaseAction = "current" | "update" | "select" | "downgrade";

export interface AppReleaseItem {
  tagName: string;
  version: string;
  name: string;
  body: string;
  publishedAt: string | null;
  manifestUrl: string;
  isLatest: boolean;
  isCurrent: boolean;
  action: ReleaseAction;
  canInstall: boolean;
  blockedReason: string | null;
}

export interface ReleaseListResponse {
  currentVersion: string;
  latestVersion: string | null;
  hasUpdate: boolean;
  rollbackFloorVersion: string;
  releases: AppReleaseItem[];
}

export type UpdaterDownloadEvent =
  | { event: "started"; contentLength: number | null }
  | {
      event: "progress";
      chunkLength: number;
      downloadedBytes: number;
      totalBytes: number | null;
    }
  | { event: "finished" };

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

export async function listAppReleases(): Promise<ReleaseListResponse> {
  return invoke<ReleaseListResponse>("list_app_releases");
}

export async function installAppRelease(
  targetVersion: string,
  manifestUrl: string,
  onEvent: (event: UpdaterDownloadEvent) => void,
): Promise<void> {
  const channel = new Channel<UpdaterDownloadEvent>();
  channel.onmessage = onEvent;
  await invoke("install_app_release", {
    targetVersion,
    manifestUrl,
    onEvent: channel,
  });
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
