import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";

import { devPreviewMock } from "@/lib/devPreviewMock";
import type {
  DraftPayload,
  ExclusionRule,
  ExportResult,
  FileInspectResult,
  FinalizeExportRequest,
  InputFileType,
  MasterItem,
  MasterWorkbookPreview,
  ReconciliationRequest,
  ReconciliationResult,
  RolloverMonthPreview,
  RolloverMonthRequest,
  RolloverMonthResult,
  SessionDetail,
  SessionSummary,
  SkuAlias,
} from "@/types/fstore";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

const useDevMock = () => import.meta.env.DEV && !isTauriRuntime();

export async function pickExcelFiles(multiple = false): Promise<string[]> {
  if (useDevMock()) {
    const all = await devPreviewMock.pickExcelFiles();
    return multiple ? all : all.slice(0, 1);
  }
  const selected = await open({
    multiple,
    directory: false,
    filters: [
      {
        name: "Excel Workbook",
        extensions: ["xlsx", "xlsm", "xls"],
      },
    ],
  });
  if (!selected) return [];
  return Array.isArray(selected) ? selected : [selected];
}

export async function pickSaveExcelPath(
  defaultName: string,
): Promise<string | null> {
  if (useDevMock()) {
    return devPreviewMock.pickSaveExcelPath(defaultName);
  }
  const selected = await save({
    defaultPath: defaultName,
    filters: [
      {
        name: "Excel Workbook",
        extensions: ["xlsx"],
      },
    ],
  });
  return selected ?? null;
}

export const api = {
  // Import & Inspection
  inspectInputFiles: (paths: string[], fileType: InputFileType | null) =>
    useDevMock()
      ? devPreviewMock.inspectInputFiles(paths, fileType)
      : invoke<FileInspectResult[]>("inspect_input_files", { paths, fileType }),

  previewMasterWorkbook: (path: string, sheetName?: string | null) =>
    useDevMock()
      ? devPreviewMock.previewMasterWorkbook(path, sheetName)
      : invoke<MasterWorkbookPreview>("preview_master_workbook_cmd", {
          path,
          sheetName: sheetName ?? null,
        }),

  // Reconciliation & Drafts
  runReconciliation: (req: ReconciliationRequest) =>
    useDevMock()
      ? devPreviewMock.runReconciliation(req)
      : invoke<ReconciliationResult>("run_reconciliation", { req }),

  saveDraft: (draft: DraftPayload) =>
    useDevMock()
      ? devPreviewMock.saveDraft(draft)
      : invoke<void>("save_draft", { draft }),

  loadLatestDraft: () =>
    useDevMock()
      ? devPreviewMock.loadLatestDraft()
      : invoke<DraftPayload | null>("load_latest_draft"),

  finalizeAndExport: (req: FinalizeExportRequest) =>
    useDevMock()
      ? devPreviewMock.finalizeAndExport(req)
      : invoke<ExportResult>("finalize_and_export", { req }),

  previewRolloverMonth: (
    path: string,
    sourceSheetName?: string | null,
    targetMonth?: number | null,
    targetYear?: number | null,
  ) =>
    useDevMock()
      ? devPreviewMock.previewRolloverMonth(
          path,
          sourceSheetName,
          targetMonth,
          targetYear,
        )
      : invoke<RolloverMonthPreview>("preview_rollover_month", {
          path,
          sourceSheetName: sourceSheetName ?? null,
          targetMonth: targetMonth ?? null,
          targetYear: targetYear ?? null,
        }),

  rolloverMonthWorkbook: (req: RolloverMonthRequest) =>
    useDevMock()
      ? devPreviewMock.rolloverMonthWorkbook(req)
      : invoke<RolloverMonthResult>("rollover_month_workbook", { req }),

  // Master List CRUD
  listMasterItems: (activeOnly = false) =>
    useDevMock()
      ? devPreviewMock.listMasterItems()
      : invoke<MasterItem[]>("list_master_items", { activeOnly }),

  upsertMasterItem: (item: MasterItem) =>
    useDevMock()
      ? devPreviewMock.upsertMasterItem(item)
      : invoke<MasterItem>("upsert_master_item", { item }),

  deleteMasterItem: (itemId: string) =>
    useDevMock()
      ? devPreviewMock.deleteMasterItem(itemId)
      : invoke<void>("delete_master_item", { itemId }),

  syncMasterFromWorkbook: (path: string, sheetName?: string | null) =>
    useDevMock()
      ? devPreviewMock.syncMasterFromWorkbook()
      : invoke<number>("sync_master_from_workbook", {
          path,
          sheetName: sheetName ?? null,
        }),

  // SKU Aliases CRUD
  listSkuAliases: () =>
    useDevMock()
      ? devPreviewMock.listSkuAliases()
      : invoke<SkuAlias[]>("list_sku_aliases"),

  upsertSkuAlias: (alias: SkuAlias) =>
    useDevMock()
      ? devPreviewMock.upsertSkuAlias(alias)
      : invoke<SkuAlias>("upsert_sku_alias", { alias }),

  deleteSkuAlias: (sourceCode: string) =>
    useDevMock()
      ? devPreviewMock.deleteSkuAlias(sourceCode)
      : invoke<void>("delete_sku_alias", { sourceCode }),

  // Exclusion Rules CRUD
  listExclusionRules: (activeOnly = false) =>
    useDevMock()
      ? devPreviewMock.listExclusionRules()
      : invoke<ExclusionRule[]>("list_exclusion_rules", { activeOnly }),

  upsertExclusionRule: (rule: ExclusionRule) =>
    useDevMock()
      ? devPreviewMock.upsertExclusionRule(rule)
      : invoke<ExclusionRule>("upsert_exclusion_rule", { rule }),

  bulkUpsertExclusionRules: (rules: ExclusionRule[]) =>
    useDevMock()
      ? devPreviewMock.bulkUpsertExclusionRules(rules)
      : invoke<number>("bulk_upsert_exclusion_rules", { rules }),

  deleteExclusionRule: (id: number) =>
    useDevMock()
      ? devPreviewMock.deleteExclusionRule(id)
      : invoke<void>("delete_exclusion_rule", { id }),

  // Session History & Actions
  listSessions: () =>
    useDevMock()
      ? devPreviewMock.listSessions()
      : invoke<SessionSummary[]>("list_sessions"),

  getSessionDetail: (sessionId: number) =>
    useDevMock()
      ? devPreviewMock.getSessionDetail(sessionId)
      : invoke<SessionDetail>("get_session_detail", { sessionId }),

  reopenSessionAsDraft: (reconcileDate: string) =>
    useDevMock()
      ? devPreviewMock.reopenSessionAsDraft(reconcileDate)
      : invoke<DraftPayload>("reopen_session_as_draft", { reconcileDate }),

  reexportSession: (sessionId: number, outputPath: string) =>
    useDevMock()
      ? devPreviewMock.reexportSession(sessionId, outputPath)
      : invoke<ExportResult>("reexport_session", { sessionId, outputPath }),

  revealInExplorer: (path: string) =>
    useDevMock()
      ? devPreviewMock.revealInExplorer()
      : invoke<void>("reveal_in_explorer", { path }),
};
