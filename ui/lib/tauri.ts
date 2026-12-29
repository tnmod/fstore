import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";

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
  SessionDetail,
  SessionSummary,
  SkuAlias,
} from "@/types/fstore";

export async function pickExcelFiles(multiple = false): Promise<string[]> {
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
    invoke<FileInspectResult[]>("inspect_input_files", { paths, fileType }),

  previewMasterWorkbook: (path: string, sheetName?: string | null) =>
    invoke<MasterWorkbookPreview>("preview_master_workbook_cmd", {
      path,
      sheetName: sheetName ?? null,
    }),

  // Reconciliation & Drafts
  runReconciliation: (req: ReconciliationRequest) =>
    invoke<ReconciliationResult>("run_reconciliation", { req }),

  saveDraft: (draft: DraftPayload) => invoke<void>("save_draft", { draft }),

  loadLatestDraft: () => invoke<DraftPayload | null>("load_latest_draft"),

  finalizeAndExport: (req: FinalizeExportRequest) =>
    invoke<ExportResult>("finalize_and_export", { req }),

  // Master List CRUD
  listMasterItems: (activeOnly = false) =>
    invoke<MasterItem[]>("list_master_items", { activeOnly }),

  upsertMasterItem: (item: MasterItem) =>
    invoke<MasterItem>("upsert_master_item", { item }),

  deleteMasterItem: (itemId: string) =>
    invoke<void>("delete_master_item", { itemId }),

  syncMasterFromWorkbook: (path: string, sheetName?: string | null) =>
    invoke<number>("sync_master_from_workbook", {
      path,
      sheetName: sheetName ?? null,
    }),

  // SKU Aliases CRUD
  listSkuAliases: () => invoke<SkuAlias[]>("list_sku_aliases"),

  upsertSkuAlias: (alias: SkuAlias) =>
    invoke<SkuAlias>("upsert_sku_alias", { alias }),

  deleteSkuAlias: (sourceCode: string) =>
    invoke<void>("delete_sku_alias", { sourceCode }),

  // Exclusion Rules CRUD
  listExclusionRules: (activeOnly = false) =>
    invoke<ExclusionRule[]>("list_exclusion_rules", { activeOnly }),

  upsertExclusionRule: (rule: ExclusionRule) =>
    invoke<ExclusionRule>("upsert_exclusion_rule", { rule }),

  deleteExclusionRule: (id: number) =>
    invoke<void>("delete_exclusion_rule", { id }),

  // Session History & Actions
  listSessions: () => invoke<SessionSummary[]>("list_sessions"),

  getSessionDetail: (sessionId: number) =>
    invoke<SessionDetail>("get_session_detail", { sessionId }),

  reopenSessionAsDraft: (reconcileDate: string) =>
    invoke<DraftPayload>("reopen_session_as_draft", { reconcileDate }),

  reexportSession: (sessionId: number, outputPath: string) =>
    invoke<ExportResult>("reexport_session", { sessionId, outputPath }),

  revealInExplorer: (path: string) =>
    invoke<void>("reveal_in_explorer", { path }),
};
