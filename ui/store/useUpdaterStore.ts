import { create } from "zustand";
import { toast } from "sonner";

import { isTauriRuntime } from "@/lib/tauri";
import {
  FALLBACK_APP_VERSION,
  getAppVersion,
  installAppRelease,
  listAppReleases,
  relaunchApp,
  type AppReleaseItem,
  type ReleaseAction,
  type ReleaseListResponse,
} from "@/lib/updater";

export type InstallStatus = "idle" | "downloading" | "installing" | "error";

function buildDevPreviewMockResponse(): ReleaseListResponse {
  return {
    currentVersion: "1.0.1",
    latestVersion: "1.2.0",
    hasUpdate: true,
    rollbackFloorVersion: "1.0.0",
    releases: [
      {
        tagName: "v1.2.0",
        version: "1.2.0",
        name: "fstore v1.2.0",
        body: "- Bổ sung trình quản lý phiên bản & hạ cấp an toàn\n- Tự động sao lưu dữ liệu trước khi chuyển phiên bản\n- Tối ưu tốc độ đọc file Excel lớn",
        publishedAt: "2026-12-30T01:00:00Z",
        manifestUrl:
          "https://github.com/tnmod/fstore/releases/download/v1.2.0/latest.json",
        isLatest: true,
        isCurrent: false,
        action: "update",
        canInstall: true,
        blockedReason: null,
      },
      {
        tagName: "v1.1.0",
        version: "1.1.0",
        name: "fstore v1.1.0",
        body: "- Bổ sung cảnh báo chênh lệch xuất hủy bếp\n- Cải thiện hiển thị bảng đối chiếu trên màn hình nhỏ",
        publishedAt: "2026-12-28T10:00:00Z",
        manifestUrl:
          "https://github.com/tnmod/fstore/releases/download/v1.1.0/latest.json",
        isLatest: false,
        isCurrent: false,
        action: "select",
        canInstall: true,
        blockedReason: null,
      },
      {
        tagName: "v1.0.1",
        version: "1.0.1",
        name: "fstore v1.0.1",
        body: "- Sửa lỗi hiển thị ngày tháng kiểu Việt Nam",
        publishedAt: "2026-12-26T08:00:00Z",
        manifestUrl:
          "https://github.com/tnmod/fstore/releases/download/v1.0.1/latest.json",
        isLatest: false,
        isCurrent: true,
        action: "current",
        canInstall: false,
        blockedReason: null,
      },
      {
        tagName: "v1.0.0",
        version: "1.0.0",
        name: "fstore v1.0.0",
        body: "- Phiên bản phát hành chính thức đầu tiên",
        publishedAt: "2026-12-25T08:00:00Z",
        manifestUrl:
          "https://github.com/tnmod/fstore/releases/download/v1.0.0/latest.json",
        isLatest: false,
        isCurrent: false,
        action: "downgrade",
        canInstall: true,
        blockedReason: null,
      },
      {
        tagName: "v0.9.0",
        version: "0.9.0",
        name: "fstore v0.9.0",
        body: "- Bản thử nghiệm nội bộ",
        publishedAt: "2026-12-20T08:00:00Z",
        manifestUrl:
          "https://github.com/tnmod/fstore/releases/download/v0.9.0/latest.json",
        isLatest: false,
        isCurrent: false,
        action: "downgrade",
        canInstall: false,
        blockedReason:
          "Không thể hạ cấp thấp hơn v1.0.0 vì dữ liệu đã thay đổi cấu trúc.",
      },
    ],
  };
}

interface UpdaterState {
  currentVersion: string;
  latestVersion: string | null;
  hasUpdate: boolean;
  rollbackFloorVersion: string;
  releases: AppReleaseItem[];
  isLoadingList: boolean;
  listError: string | null;
  lastCheckedAt: string | null;
  dialogOpen: boolean;

  installStatus: InstallStatus;
  installingVersion: string | null;
  installingAction: ReleaseAction | null;
  installError: string | null;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;

  loadCurrentVersion: () => Promise<void>;
  checkOnStartup: () => Promise<void>;
  refreshReleases: (options?: {
    manual?: boolean;
  }) => Promise<{ ok: boolean; isUpToDate: boolean }>;
  openVersionModal: () => void;
  closeDialog: () => void;
  installRelease: (item: AppReleaseItem) => Promise<void>;
}

const MIN_MANUAL_REFRESH_MS = 700;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === "string" && err.trim().length > 0) return err;
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return fallback;
}

export const useUpdaterStore = create<UpdaterState>((set, get) => ({
  currentVersion: FALLBACK_APP_VERSION,
  latestVersion: null,
  hasUpdate: false,
  rollbackFloorVersion: FALLBACK_APP_VERSION,
  releases: [],
  isLoadingList: false,
  listError: null,
  lastCheckedAt: null,
  dialogOpen: false,

  installStatus: "idle",
  installingVersion: null,
  installingAction: null,
  installError: null,
  downloadedBytes: 0,
  totalBytes: null,
  percent: null,

  loadCurrentVersion: async () => {
    const ver = await getAppVersion();
    set({ currentVersion: ver });
  },

  checkOnStartup: async () => {
    if (!isTauriRuntime() || import.meta.env.DEV) {
      return;
    }
    const { installStatus } = get();
    if (installStatus === "downloading" || installStatus === "installing") {
      return;
    }

    try {
      const res = await listAppReleases();
      set({
        currentVersion: res.currentVersion,
        latestVersion: res.latestVersion,
        hasUpdate: res.hasUpdate,
        rollbackFloorVersion: res.rollbackFloorVersion,
        releases: res.releases,
        listError: null,
        lastCheckedAt: new Date().toISOString(),
      });

      if (res.hasUpdate && res.latestVersion) {
        toast.info(`Đã có phiên bản mới v${res.latestVersion}`, {
          description: `Đang dùng v${res.currentVersion}. Mở danh sách phiên bản để cập nhật.`,
          duration: 8000,
          action: {
            label: "Xem phiên bản",
            onClick: () => get().openVersionModal(),
          },
        });
      }
    } catch {
      // Startup check must fail completely silently (offline, 404, or rate limit)
    }
  },

  refreshReleases: async ({ manual = false } = {}) => {
    const { isLoadingList } = get();
    if (isLoadingList) return { ok: false, isUpToDate: false };

    if (!isTauriRuntime()) {
      if (import.meta.env.DEV) {
        if (manual) {
          set({ isLoadingList: true, listError: null });
          await sleep(MIN_MANUAL_REFRESH_MS);
        }
        const mock = buildDevPreviewMockResponse();
        set({
          currentVersion: mock.currentVersion,
          latestVersion: mock.latestVersion,
          hasUpdate: mock.hasUpdate,
          rollbackFloorVersion: mock.rollbackFloorVersion,
          releases: mock.releases,
          isLoadingList: false,
          listError: null,
          lastCheckedAt: new Date().toISOString(),
        });
        if (manual && mock.hasUpdate && mock.latestVersion) {
          toast.info(`Đã tìm thấy bản mới v${mock.latestVersion}`);
        }
        return { ok: true, isUpToDate: !mock.hasUpdate };
      }
      const msg =
        "Tính năng quản lý phiên bản chỉ khả dụng trên ứng dụng cài đặt Windows.";
      set({
        isLoadingList: false,
        listError: msg,
      });
      if (manual) {
        toast.error(msg);
      }
      return { ok: false, isUpToDate: false };
    }

    const startedAt = Date.now();
    set({ isLoadingList: true, listError: null });
    try {
      const res = await listAppReleases();
      if (manual) {
        const elapsed = Date.now() - startedAt;
        if (elapsed < MIN_MANUAL_REFRESH_MS) {
          await sleep(MIN_MANUAL_REFRESH_MS - elapsed);
        }
      }
      set({
        currentVersion: res.currentVersion,
        latestVersion: res.latestVersion,
        hasUpdate: res.hasUpdate,
        rollbackFloorVersion: res.rollbackFloorVersion,
        releases: res.releases,
        isLoadingList: false,
        listError: null,
        lastCheckedAt: new Date().toISOString(),
      });
      if (manual && res.hasUpdate && res.latestVersion) {
        toast.info(`Đã tìm thấy bản mới v${res.latestVersion}`);
      }
      return { ok: true, isUpToDate: !res.hasUpdate };
    } catch (err) {
      if (manual) {
        const elapsed = Date.now() - startedAt;
        if (elapsed < MIN_MANUAL_REFRESH_MS) {
          await sleep(MIN_MANUAL_REFRESH_MS - elapsed);
        }
      }
      const msg = extractErrorMessage(
        err,
        "Không thể tải danh sách phiên bản. Vui lòng kiểm tra mạng và thử lại.",
      );
      set({
        isLoadingList: false,
        listError: msg,
      });
      if (manual) {
        toast.error(msg);
      }
      return { ok: false, isUpToDate: false };
    }
  },

  openVersionModal: () => {
    set({ dialogOpen: true });
    const { installStatus } = get();
    if (installStatus !== "downloading" && installStatus !== "installing") {
      void get().refreshReleases();
    }
  },

  closeDialog: () => {
    const { installStatus } = get();
    if (installStatus === "downloading" || installStatus === "installing") {
      return;
    }
    set({
      dialogOpen: false,
      installError: null,
      installStatus: installStatus === "error" ? "idle" : installStatus,
    });
  },

  installRelease: async (item: AppReleaseItem) => {
    const { installStatus } = get();
    if (installStatus === "downloading" || installStatus === "installing") {
      return;
    }
    if (!item.canInstall || item.action === "current") {
      return;
    }
    if (!isTauriRuntime()) {
      toast.info(
        `Chế độ xem trước trình duyệt: không thể cài đặt v${item.version}.`,
      );
      return;
    }

    set({
      installStatus: "downloading",
      installingVersion: item.version,
      installingAction: item.action,
      installError: null,
      downloadedBytes: 0,
      totalBytes: null,
      percent: null,
    });

    try {
      await installAppRelease(item.version, item.manifestUrl, (event) => {
        if (event.event === "started") {
          const total =
            typeof event.contentLength === "number" && event.contentLength > 0
              ? event.contentLength
              : null;
          set({
            installStatus: "downloading",
            downloadedBytes: 0,
            totalBytes: total,
            percent: total ? 0 : null,
          });
        } else if (event.event === "progress") {
          const total = event.totalBytes ?? get().totalBytes;
          const pct =
            total && total > 0
              ? Math.min(100, Math.round((event.downloadedBytes / total) * 100))
              : null;
          set({
            downloadedBytes: event.downloadedBytes,
            totalBytes: total,
            percent: pct,
          });
        } else if (event.event === "finished") {
          set({
            installStatus: "installing",
            percent: 100,
          });
        }
      });

      set({ installStatus: "installing", percent: 100 });
      try {
        await relaunchApp();
      } catch {
        const msg = `Đã cài đặt xong v${item.version}, nhưng không thể tự khởi động lại. Vui lòng đóng và mở lại fstore thủ công.`;
        set({ installStatus: "error", installError: msg });
        toast.warning(msg);
      }
    } catch (err) {
      const msg = extractErrorMessage(
        err,
        "Không thể tải hoặc cài đặt phiên bản đã chọn. Vui lòng kiểm tra mạng và thử lại.",
      );
      set({
        installStatus: "error",
        installError: msg,
      });
      toast.error(msg);
    }
  },
}));
