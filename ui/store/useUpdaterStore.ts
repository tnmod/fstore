import { create } from "zustand";
import { toast } from "sonner";

import { isTauriRuntime } from "@/lib/tauri";
import {
  FALLBACK_APP_VERSION,
  checkForUpdate,
  getAppVersion,
  relaunchApp,
  type Update,
} from "@/lib/updater";

export type UpdaterStatus =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "installing"
  | "error";

let pendingUpdate: Update | null = null;

function disposePendingUpdate() {
  if (pendingUpdate) {
    const prev = pendingUpdate;
    pendingUpdate = null;
    void prev.close().catch(() => undefined);
  }
}

interface UpdaterState {
  currentVersion: string;
  status: UpdaterStatus;
  availableVersion: string | null;
  releaseDate: string | null;
  releaseNotes: string | null;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  dialogOpen: boolean;
  errorMessage: string | null;

  loadCurrentVersion: () => Promise<void>;
  checkForUpdates: (options?: { silent?: boolean }) => Promise<void>;
  downloadAndInstallUpdate: () => Promise<void>;
  openDialog: () => void;
  closeDialog: () => void;
}

export const useUpdaterStore = create<UpdaterState>((set, get) => ({
  currentVersion: FALLBACK_APP_VERSION,
  status: "idle",
  availableVersion: null,
  releaseDate: null,
  releaseNotes: null,
  downloadedBytes: 0,
  totalBytes: null,
  percent: null,
  dialogOpen: false,
  errorMessage: null,

  loadCurrentVersion: async () => {
    const ver = await getAppVersion();
    set({ currentVersion: ver });
  },

  checkForUpdates: async ({ silent = false } = {}) => {
    const state = get();
    if (
      state.status === "checking" ||
      state.status === "downloading" ||
      state.status === "installing"
    ) {
      return;
    }

    if (!silent && state.status === "available" && pendingUpdate) {
      set({ dialogOpen: true });
      return;
    }

    if (!isTauriRuntime()) {
      if (!silent) {
        toast.info(
          "Tính năng cập nhật chỉ khả dụng trên ứng dụng cài đặt Windows.",
        );
      }
      return;
    }

    if (silent && import.meta.env.DEV) {
      return;
    }

    set({ status: "checking", errorMessage: null });
    try {
      const update = await checkForUpdate();
      if (update) {
        disposePendingUpdate();
        pendingUpdate = update;
        const currentVer = get().currentVersion;
        set({
          status: "available",
          availableVersion: update.version,
          releaseDate: update.date ?? null,
          releaseNotes: update.body ?? null,
          downloadedBytes: 0,
          totalBytes: null,
          percent: null,
          errorMessage: null,
          dialogOpen: !silent,
        });
        if (silent) {
          toast.info(`Đã có phiên bản mới v${update.version}`, {
            description: `Đang dùng v${currentVer}. Bấm để xem chi tiết và cập nhật.`,
            duration: 8000,
            action: {
              label: "Xem chi tiết",
              onClick: () => get().openDialog(),
            },
          });
        }
      } else {
        disposePendingUpdate();
        set({
          status: "up-to-date",
          availableVersion: null,
          releaseDate: null,
          releaseNotes: null,
          errorMessage: null,
        });
        if (!silent) {
          toast.success(
            `Bạn đang dùng phiên bản mới nhất (v${get().currentVersion})`,
          );
        }
      }
    } catch {
      if (silent) {
        // Startup check must fail completely silently (offline, rate limit, or no release yet)
        set({ status: "idle", errorMessage: null });
        return;
      }
      const msg =
        "Không thể kết nối máy chủ cập nhật. Vui lòng kiểm tra mạng và thử lại.";
      set({ status: "error", errorMessage: msg });
      toast.error(msg);
    }
  },

  downloadAndInstallUpdate: async () => {
    const update = pendingUpdate;
    if (!update) return;
    const state = get();
    if (state.status === "downloading" || state.status === "installing") {
      return;
    }

    set({
      status: "downloading",
      downloadedBytes: 0,
      totalBytes: null,
      percent: null,
      errorMessage: null,
    });

    try {
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          const contentLen = event.data.contentLength;
          const total =
            typeof contentLen === "number" && contentLen > 0 ? contentLen : null;
          set({
            status: "downloading",
            downloadedBytes: 0,
            totalBytes: total,
            percent: total ? 0 : null,
          });
        } else if (event.event === "Progress") {
          const nextDownloaded = get().downloadedBytes + event.data.chunkLength;
          const total = get().totalBytes;
          const pct =
            total && total > 0
              ? Math.min(100, Math.round((nextDownloaded / total) * 100))
              : null;
          set({
            downloadedBytes: nextDownloaded,
            percent: pct,
          });
        } else if (event.event === "Finished") {
          set({
            status: "installing",
            percent: 100,
          });
        }
      });

      disposePendingUpdate();
      set({ status: "installing", percent: 100 });
      await relaunchApp();
    } catch {
      const msg =
        "Không thể tải hoặc cài đặt bản cập nhật. Vui lòng kiểm tra mạng và thử lại.";
      set({ status: "error", errorMessage: msg });
      toast.error(msg);
    }
  },

  openDialog: () => {
    if (pendingUpdate || get().availableVersion) {
      set({ dialogOpen: true });
    }
  },

  closeDialog: () => {
    const { status } = get();
    if (status === "downloading" || status === "installing") {
      return;
    }
    set({ dialogOpen: false });
  },
}));
