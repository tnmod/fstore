import { create } from "zustand";

import { api } from "@/lib/tauri";
import { extractErrorMessage, todayIsoDate } from "@/lib/format";
import type {
  DiscrepancyLogInput,
  DraftPayload,
  ExportResult,
  FileInspectResult,
  MasterWorkbookPreview,
  MiskeyPairSuggestion,
  NewMasterItemInput,
  OverrideInput,
  ReconciliationResult,
  ReconciliationRow,
  SourceMode,
} from "@/types/fstore";

export type EditableField =
  | "prevStock"
  | "nhap"
  | "ban"
  | "xuatHuy"
  | "closingStock";

const DEFAULT_STORE_NAME = "fstore";
let draftTimer: ReturnType<typeof setTimeout> | null = null;
let draftSaveEpoch = 0;
let hasPendingDraft = false;
let masterPreviewSeq = 0;
let ingestSeq = 0;
let reconcileSeq = 0;

function isAutoMiskeyNote(note: string): boolean {
  return note.startsWith("Nghi ngờ bán nhầm cặp ") || note.startsWith("Nghi ngờ bấm nhầm cặp ");
}

function pruneResolvedPairs(
  rows: ReconciliationRow[],
  notes: Record<string, DiscrepancyLogInput>,
): Record<string, DiscrepancyLogInput> {
  const diffByCode = new Map(rows.map((r) => [r.itemId, r.diff]));
  const next = { ...notes };
  for (const [itemId, entry] of Object.entries(next)) {
    if (!entry.pairedItemId) continue;
    const myDiff = diffByCode.get(itemId) ?? 0;
    const otherDiff = diffByCode.get(entry.pairedItemId) ?? 0;
    if (Math.abs(myDiff) < 1e-6 || Math.abs(otherDiff) < 1e-6) {
      const cleanedNote = isAutoMiskeyNote(entry.note) ? "" : entry.note;
      const cleanedReason =
        isAutoMiskeyNote(entry.note) && entry.reasonType === "Bán nhầm mã"
          ? "Chưa rõ lý do"
          : entry.reasonType;
      next[itemId] = {
        ...entry,
        pairedItemId: null,
        note: cleanedNote,
        reasonType: cleanedReason,
      };
    }
  }
  return next;
}

function round6(n: number): number {
  const r = Math.round(n * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
}

function computeRowDiff(row: ReconciliationRow): number {
  return round6(
    row.prevStockFinal +
      row.nhapFinal -
      row.banFinal -
      row.xuatHuyFinal -
      row.closingFinal,
  );
}

function tokenSimilarityClient(a: string, b: string): number {
  const norm = (s: string) =>
    s
      .toUpperCase()
      .replace(/\(CK\)|\(B2B\)|\(HC\)|\bSEMI\b|\(\d+\)/g, " ")
      .replace(/[^A-Z0-9]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  const ta = new Set(norm(a));
  const tb = new Set(norm(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return (2 * inter) / (ta.size + tb.size);
}

function computePairsClient(rows: ReconciliationRow[]): MiskeyPairSuggestion[] {
  const pos = rows.filter((r) => r.diff > 1e-6);
  const neg = rows.filter((r) => r.diff < -1e-6);
  const allPairs: MiskeyPairSuggestion[] = [];

  for (const p of pos) {
    for (const n of neg) {
      const sameGroup =
        p.productGroup !== "" &&
        p.productGroup === n.productGroup &&
        p.productGroup !== "OTHER";
      const exactOffset = Math.abs(p.diff + n.diff) < 1e-6;
      if (!exactOffset && !sameGroup) continue;

      const sim = tokenSimilarityClient(p.itemName, n.itemName);
      const samePrice =
        p.unitPrice != null &&
        n.unitPrice != null &&
        p.unitPrice > 0 &&
        Math.abs(p.unitPrice - n.unitPrice) < 1;

      let score = exactOffset ? 40 : 10;
      const hints: string[] = [];
      if (exactOffset) {
        hints.push(`lệch đối xứng +${round6(p.diff)}/${round6(n.diff)}`);
      }
      if (sameGroup) {
        score += 50;
        hints.push(`cùng nhóm ${p.productGroup}`);
      }
      score += sim * 30;
      if (samePrice) {
        score += 20;
        hints.push("đồng giá bán");
      }

      allPairs.push({
        posItemId: p.itemId,
        posItemName: p.itemName,
        posDiff: p.diff,
        negItemId: n.itemId,
        negItemName: n.itemName,
        negDiff: n.diff,
        productGroup: sameGroup
          ? p.productGroup
          : `${p.productGroup} ↔ ${n.productGroup}`,
        score: Math.round(score * 10) / 10,
        reasonHint: hints.join(" • "),
        isExactOffset: exactOffset,
      });
    }
  }

  allPairs.sort((a, b) => b.score - a.score);
  const usedPos = new Set<string>();
  const usedNeg = new Set<string>();
  const suggestions: MiskeyPairSuggestion[] = [];
  for (const pair of allPairs) {
    if (usedPos.has(pair.posItemId) || usedNeg.has(pair.negItemId)) continue;
    usedPos.add(pair.posItemId);
    usedNeg.add(pair.negItemId);
    suggestions.push(pair);
  }
  return suggestions;
}

function isNonInteger(val: number): boolean {
  return Math.abs(val - Math.round(val)) > 1e-6;
}

function rebuildDecimalWarnings(
  current: ReconciliationResult,
  rows: ReconciliationRow[],
): ReconciliationResult["warnings"] {
  const nonDecimal = current.warnings.filter(
    (w) => w.kind !== "DECIMAL_QUANTITY",
  );
  let seq = 0;
  const decimalWarnings: ReconciliationResult["warnings"] = [];
  for (const row of rows) {
    const checks: [string, number][] = [
      ["NHAP", row.nhapFinal],
      ["SALES", row.banFinal],
      ["XUAT", row.xuatHuyFinal],
      ["KIEMKE", row.closingFinal],
    ];
    for (const [src, qty] of checks) {
      if (isNonInteger(qty)) {
        seq += 1;
        decimalWarnings.push({
          id: `V1-DEC-LIVE-${seq}`,
          kind: "DECIMAL_QUANTITY",
          severity: "ERROR",
          itemId: row.itemId,
          itemName: row.itemName,
          source: src,
          message: `Số lượng lẻ (${qty}) ở nguồn ${src} — nghi ngờ lỗi định lượng hoặc nhập sai chi tiết.`,
          quantity: qty,
          unitId: row.unitId,
          masterName: row.itemName,
          fileNameValue: null,
          suggestedMasterCode: null,
          suggestedMasterName: null,
          similarity: null,
        });
      }
    }
  }
  return [...nonDecimal, ...decimalWarnings];
}

function rebuildMissingInventoryWarnings(
  baseMissingInv: ReconciliationResult["warnings"],
  rows: ReconciliationRow[],
): ReconciliationResult["warnings"] {
  const rowByCode = new Map(rows.map((r) => [r.itemId, r]));
  const kept: ReconciliationResult["warnings"] = [];
  for (const w of baseMissingInv) {
    const row = rowByCode.get(w.itemId);
    if (!row) continue;
    if (row.overriddenFields.includes("closingStock")) continue;
    if (Math.abs(row.closingFinal) >= 1e-6 || row.diff <= 1e-6) continue;
    const expected = round6(
      row.prevStockFinal + row.nhapFinal - row.banFinal - row.xuatHuyFinal,
    );
    if (expected <= 1e-6) continue;
    kept.push({
      ...w,
      quantity: expected,
      message: `Tồn đầu ${round6(row.prevStockFinal)} + Nhập ${round6(row.nhapFinal)} − Bán ${round6(row.banFinal)} − Xuất hủy ${round6(row.xuatHuyFinal)} = dự kiến còn ${expected}, nhưng mã này vắng mặt hoàn toàn trong file Kiểm kê nên đang tạm tính Tồn cuối = 0. Kiểm tra lại tủ thực tế xem có bị bỏ sót kiểm kê không.`,
    });
  }
  return kept;
}

function recomputeResult(
  current: ReconciliationResult,
  overrides: Record<string, OverrideInput>,
  baseMissingInv: ReconciliationResult["warnings"],
): ReconciliationResult {
  const rows = current.rows.map((r) => {
    const ov = overrides[r.itemId];
    const next: ReconciliationRow = { ...r };
    const overriddenFields: string[] = [];

    if (ov?.prevStock != null) {
      next.prevStockFinal = ov.prevStock;
      if (Math.abs(ov.prevStock - r.prevStockRaw) > 1e-6) overriddenFields.push("prevStock");
    } else {
      next.prevStockFinal = r.prevStockRaw;
    }

    if (ov?.nhap != null) {
      next.nhapFinal = ov.nhap;
      if (Math.abs(ov.nhap - r.nhapRaw) > 1e-6) overriddenFields.push("nhap");
    } else {
      next.nhapFinal = r.nhapRaw;
    }

    if (ov?.ban != null) {
      next.banFinal = ov.ban;
      if (Math.abs(ov.ban - r.banRaw) > 1e-6) overriddenFields.push("ban");
    } else {
      next.banFinal = r.banRaw;
    }

    if (ov?.xuatHuy != null) {
      next.xuatHuyFinal = ov.xuatHuy;
      if (Math.abs(ov.xuatHuy - r.xuatHuyRaw) > 1e-6) overriddenFields.push("xuatHuy");
    } else {
      next.xuatHuyFinal = r.xuatHuyRaw;
    }

    if (ov?.closingStock != null) {
      next.closingFinal = ov.closingStock;
      if (Math.abs(ov.closingStock - r.closingRaw) > 1e-6) overriddenFields.push("closingStock");
    } else {
      next.closingFinal = r.closingRaw;
    }

    next.overriddenFields = overriddenFields;
    next.overrideReason = ov?.reason ?? null;
    next.diff = computeRowDiff(next);
    return next;
  });

  let matched = 0;
  let missing = 0;
  let surplus = 0;
  let overridden = 0;
  for (const r of rows) {
    if (Math.abs(r.diff) < 1e-6) matched++;
    else if (r.diff > 1e-6) missing++;
    else surplus++;
    if (r.overriddenFields.length > 0) overridden++;
  }

  const withoutMissing = {
    ...current,
    warnings: current.warnings.filter((w) => w.kind !== "MISSING_FROM_INVENTORY"),
  };
  const missingWarnings = rebuildMissingInventoryWarnings(baseMissingInv, rows);
  const warnings = [
    ...rebuildDecimalWarnings(withoutMissing, rows),
    ...missingWarnings,
  ];

  return {
    ...current,
    rows,
    warnings,
    pairSuggestions: computePairsClient(rows),
    summary: {
      ...current.summary,
      totalItems: rows.length,
      matchedCount: matched,
      missingCount: missing,
      surplusCount: surplus,
      discrepancyCount: missing + surplus,
      overriddenCount: overridden,
      warningCount: warnings.length,
    },
  };
}

interface ReconcileState {
  step: 1 | 2 | 3;
  reconcileDate: string;
  datePinnedByUser: boolean;
  storeName: string;
  sourceMode: SourceMode;

  masterWorkbookPath: string | null;
  masterPreview: MasterWorkbookPreview | null;
  masterSheetName: string | null;
  prevBlockStartCol: number | null;

  nhapPaths: string[];
  salesPath: string | null;
  salesSheetName: string | null;
  xuatPaths: string[];
  kitchenLossPaths: string[];
  kiemkePath: string | null;

  inspectedFiles: Record<string, FileInspectResult>;
  unclassifiedFiles: FileInspectResult[];

  overrides: Record<string, OverrideInput>;
  discrepancyNotes: Record<string, DiscrepancyLogInput>;
  addedMasterItems: NewMasterItemInput[];

  result: ReconciliationResult | null;
  initialMissingInventoryWarnings: ReconciliationResult["warnings"];
  lastExportResult: ExportResult | null;

  // Step 3 persisted export preferences
  exportMode: "modeAAppend" | "modeBClean" | null;
  exportOutputPath: string;
  existingDatePolicy: "overwrite" | "appendNew";
  writeNoteLech: boolean;
  allowOverwriteSource: boolean;
  includeKitchenLossInMonthlyExport: boolean;

  isLoading: boolean;
  isSavingDraft: boolean;
  draftSavedAt: string | null;
  hasDraftBanner: boolean;
  error: string | null;

  // Navigation & meta
  setStep: (step: 1 | 2 | 3) => void;
  setReconcileDate: (date: string) => void;
  setSourceMode: (mode: SourceMode) => void;
  setError: (err: string | null) => void;

  // Files & Master preview
  ingestFiles: (paths: string[], explicitType?: FileInspectResult["detectedFileType"] | null) => Promise<boolean>;
  assignUnclassifiedFile: (path: string, targetType: FileInspectResult["detectedFileType"]) => Promise<void>;
  removeUnclassifiedFile: (path: string) => void;
  setMasterWorkbook: (path: string, sheetName?: string | null) => Promise<void>;
  setMasterSheet: (sheetName: string) => Promise<void>;
  setPrevBlockStartCol: (col: number) => void;
  removeInputFile: (
    slot: "master" | "nhap" | "sales" | "xuat" | "kitchenLoss" | "kiemke",
    path?: string,
  ) => void;
  moveFileToDetectedSlot: (
    fromSlot: "master" | "nhap" | "sales" | "xuat" | "kitchenLoss" | "kiemke",
    path: string,
  ) => Promise<void>;
  setSalesSheetName: (sheetName: string) => void;

  // Run & Drafts
  runReconciliation: () => Promise<boolean>;
  addMasterItemAndRerun: (item: NewMasterItemInput) => Promise<boolean>;
  saveDraftNow: () => Promise<void>;
  scheduleDraftSave: () => void;
  flushDraftSave: () => void;
  cancelPendingDraftSave: () => void;
  loadLatestDraft: () => Promise<DraftPayload | null>;
  hydrateFromDraft: (draft: DraftPayload) => Promise<void>;
  clearDraftBanner: () => void;
  clearReconciliationResult: () => void;
  resetSession: () => void;

  // Step 2 Editing
  applyOverride: (itemId: string, field: EditableField, value: number) => void;
  updateOverrideReason: (itemId: string, reason: string) => void;
  undoOverride: (itemId: string, field?: EditableField) => void;
  upsertDiscrepancyNote: (itemId: string, patch: Partial<DiscrepancyLogInput>) => void;
  confirmMiskeyPair: (posItemId: string, negItemId: string, reasonHint?: string) => boolean;
  setMiskeyPairPushToSystemTasks: (
    posItemId: string,
    negItemId: string,
    push: boolean,
  ) => void;

  // Step 3 Finalize
  setLastExportResult: (res: ExportResult | null) => void;
  setExportConfig: (patch: {
    exportMode?: "modeAAppend" | "modeBClean" | null;
    exportOutputPath?: string;
    existingDatePolicy?: "overwrite" | "appendNew";
    writeNoteLech?: boolean;
    allowOverwriteSource?: boolean;
    includeKitchenLossInMonthlyExport?: boolean;
  }) => void;
}

export const useReconcileStore = create<ReconcileState>((set, get) => ({
  step: 1,
  reconcileDate: todayIsoDate(),
  datePinnedByUser: false,
  storeName: DEFAULT_STORE_NAME,
  sourceMode: "excel",

  masterWorkbookPath: null,
  masterPreview: null,
  masterSheetName: null,
  prevBlockStartCol: null,

  nhapPaths: [],
  salesPath: null,
  salesSheetName: null,
  xuatPaths: [],
  kitchenLossPaths: [],
  kiemkePath: null,

  inspectedFiles: {},
  unclassifiedFiles: [],

  overrides: {},
  discrepancyNotes: {},
  addedMasterItems: [],

  result: null,
  initialMissingInventoryWarnings: [],
  lastExportResult: null,

  exportMode: null,
  exportOutputPath: "",
  existingDatePolicy: "overwrite",
  writeNoteLech: true,
  allowOverwriteSource: false,
  includeKitchenLossInMonthlyExport:
    typeof window !== "undefined" &&
    window.localStorage.getItem("fstore.includeKitchenLossInMonthlyExport") === "1",

  isLoading: false,
  isSavingDraft: false,
  draftSavedAt: null,
  hasDraftBanner: false,
  error: null,

  setStep: (step) => set({ step }),
  setReconcileDate: (reconcileDate) => {
    set({ reconcileDate, datePinnedByUser: true });
    get().scheduleDraftSave();
  },
  setSourceMode: (sourceMode) => {
    set({ sourceMode });
    get().scheduleDraftSave();
  },
  setError: (error) => set({ error }),

  ingestFiles: async (paths, explicitType = null) => {
    if (paths.length === 0) return false;
    const seq = ++ingestSeq;
    set({ isLoading: true, error: null });
    try {
      const inspected = await api.inspectInputFiles(paths, explicitType);
      if (seq !== ingestSeq) return false;
      const state = get();
      const nextInspected = { ...state.inspectedFiles };
      let nextMaster = state.masterWorkbookPath;
      let nextNhap = [...state.nhapPaths];
      let nextSales = state.salesPath;
      let nextSalesSheet = state.salesSheetName;
      let nextXuat = [...state.xuatPaths];
      let nextKitchenLoss = [...state.kitchenLossPaths];
      let nextKiemKe = state.kiemkePath;
      let nextUnclassified = [...state.unclassifiedFiles];
      let nextDate = state.reconcileDate;
      let detectedMasterToLoad: string | null = null;
      const dateCandidates: string[] = [];

      // If this batch introduces daily files for a different date than an existing result,
      // clear prior multi-file slots so old-day NHẬP/XUẤT files are never silently mixed in.
      const batchDailyDates = inspected
        .filter((i) => {
          const rt = explicitType ?? i.detectedFileType;
          return rt !== "masterWorkbook" && rt !== "unknown" && Boolean(i.detectedDate);
        })
        .map((i) => i.detectedDate as string);
      const isDateSwitchBatch =
        !explicitType &&
        Boolean(state.result) &&
        !state.datePinnedByUser &&
        batchDailyDates.length > 0 &&
        batchDailyDates[0] !== state.result?.reconcileDate;
      if (isDateSwitchBatch) {
        nextNhap = [];
        nextXuat = [];
        nextKitchenLoss = [];
        nextSales = null;
        nextSalesSheet = null;
        nextKiemKe = null;
      }

      for (const info of inspected) {
        nextInspected[info.path] = info;
        // Remove from unclassified if previously there
        nextUnclassified = nextUnclassified.filter((u) => u.path !== info.path);

        const routeType = explicitType ?? info.detectedFileType;
        switch (routeType) {
          case "masterWorkbook":
            nextMaster = info.path;
            detectedMasterToLoad = info.path;
            break;
          case "nhapKho":
            if (!nextNhap.includes(info.path)) nextNhap.push(info.path);
            if (info.detectedDate) dateCandidates.push(info.detectedDate);
            break;
          case "salesPos":
            nextSales = info.path;
            nextSalesSheet = info.selectedSheet ?? info.sheets[0] ?? null;
            if (info.detectedDate) dateCandidates.push(info.detectedDate);
            break;
          case "xuatHuy":
            if (!nextXuat.includes(info.path)) nextXuat.push(info.path);
            if (info.detectedDate) dateCandidates.push(info.detectedDate);
            break;
          case "kitchenLoss":
            if (!nextKitchenLoss.includes(info.path)) nextKitchenLoss.push(info.path);
            if (info.detectedDate) dateCandidates.push(info.detectedDate);
            break;
          case "kiemKe":
            nextKiemKe = info.path;
            if (info.detectedDate) dateCandidates.push(info.detectedDate);
            break;
          default:
            nextUnclassified.push(info);
            break;
        }
      }

      // Auto-fill reconcileDate from detected daily files ONLY when user has not pinned
      // a date manually (or when switching date from an already-computed result).
      const switchingDate = isDateSwitchBatch;
      if (dateCandidates.length > 0) {
        if (switchingDate) {
          nextDate = dateCandidates[0];
        } else if (!state.result && !state.datePinnedByUser) {
          nextDate = dateCandidates[0];
        }
      }

      set({
        inspectedFiles: nextInspected,
        masterWorkbookPath: nextMaster,
        nhapPaths: nextNhap,
        salesPath: nextSales,
        salesSheetName: nextSalesSheet,
        xuatPaths: nextXuat,
        kitchenLossPaths: nextKitchenLoss,
        kiemkePath: nextKiemKe,
        unclassifiedFiles: nextUnclassified,
        reconcileDate: nextDate,
        ...(switchingDate
          ? {
              overrides: {},
              discrepancyNotes: {},
              addedMasterItems: [],
              result: null,
              initialMissingInventoryWarnings: [],
              lastExportResult: null,
              exportMode: null,
              exportOutputPath: "",
            }
          : {}),
        isLoading: false,
      });

      if (detectedMasterToLoad) {
        await get().setMasterWorkbook(detectedMasterToLoad);
      }
      get().scheduleDraftSave();
      return !get().error;
    } catch (err) {
      if (seq !== ingestSeq) return false;
      set({ error: extractErrorMessage(err), isLoading: false });
      return false;
    }
  },

  assignUnclassifiedFile: async (path, targetType) => {
    set((s) => ({
      unclassifiedFiles: s.unclassifiedFiles.filter((u) => u.path !== path),
    }));
    await get().ingestFiles([path], targetType);
  },

  removeUnclassifiedFile: (path) => {
    set((s) => ({
      unclassifiedFiles: s.unclassifiedFiles.filter((u) => u.path !== path),
    }));
  },

  setMasterWorkbook: async (path, sheetName = null) => {
    const seq = ++masterPreviewSeq;
    set({ isLoading: true, error: null });
    try {
      const preview = await api.previewMasterWorkbook(path, sheetName);
      if (seq !== masterPreviewSeq) return;
      set({
        masterWorkbookPath: path,
        masterPreview: preview,
        masterSheetName: preview.selectedSheet,
        prevBlockStartCol: preview.defaultPrevBlockCol ?? null,
        isLoading: false,
      });
      get().scheduleDraftSave();
    } catch (err) {
      if (seq !== masterPreviewSeq) return;
      set({ error: extractErrorMessage(err), isLoading: false });
    }
  },

  setMasterSheet: async (sheetName) => {
    const path = get().masterWorkbookPath;
    if (!path) return;
    await get().setMasterWorkbook(path, sheetName);
  },

  setPrevBlockStartCol: (prevBlockStartCol) => {
    set({ prevBlockStartCol });
    get().scheduleDraftSave();
  },

  removeInputFile: (slot, path) => {
    if (slot === "master") {
      masterPreviewSeq += 1;
    }
    set((s) => {
      if (slot === "master") {
        return {
          masterWorkbookPath: null,
          masterPreview: null,
          masterSheetName: null,
          prevBlockStartCol: null,
        };
      }
      if (slot === "nhap") {
        return { nhapPaths: s.nhapPaths.filter((p) => p !== path) };
      }
      if (slot === "sales") {
        return { salesPath: null, salesSheetName: null };
      }
      if (slot === "xuat") {
        return { xuatPaths: s.xuatPaths.filter((p) => p !== path) };
      }
      if (slot === "kitchenLoss") {
        return {
          kitchenLossPaths: s.kitchenLossPaths.filter((p) => p !== path),
        };
      }
      return { kiemkePath: null };
    });
    get().scheduleDraftSave();
  },

  moveFileToDetectedSlot: async (fromSlot, path) => {
    get().removeInputFile(fromSlot, path);
    await get().ingestFiles([path], null);
  },

  setSalesSheetName: (salesSheetName) => {
    set({ salesSheetName });
    get().scheduleDraftSave();
  },

  runReconciliation: async () => {
    const seq = ++reconcileSeq;
    const s = get();
    set({ isLoading: true, error: null, lastExportResult: null });
    try {
      const result = await api.runReconciliation({
        reconcileDate: s.reconcileDate,
        sourceMode: s.sourceMode,
        masterWorkbookPath: s.masterWorkbookPath,
        masterSheetName: s.masterSheetName,
        prevBlockStartCol: s.prevBlockStartCol,
        nhapPaths: s.nhapPaths,
        salesPath: s.salesPath,
        salesSheetName: s.salesSheetName,
        xuatPaths: s.xuatPaths,
        kitchenLossPaths: s.kitchenLossPaths,
        kiemkePath: s.kiemkePath,
        overrides: s.overrides,
        addedMasterItems: s.addedMasterItems,
      });
      if (seq !== reconcileSeq) return false;
      set({
        result,
        initialMissingInventoryWarnings: result.warnings.filter(
          (w) => w.kind === "MISSING_FROM_INVENTORY",
        ),
        step: 2,
        isLoading: false,
        hasDraftBanner: false,
      });
      await get().saveDraftNow();
      return true;
    } catch (err) {
      if (seq !== reconcileSeq) return false;
      set({ error: extractErrorMessage(err), isLoading: false });
      return false;
    }
  },

  addMasterItemAndRerun: async (item) => {
    set((s) => ({
      addedMasterItems: [
        ...s.addedMasterItems.filter((x) => x.itemId !== item.itemId),
        item,
      ],
    }));
    return get().runReconciliation();
  },

  saveDraftNow: async () => {
    const s = get();
    if (draftTimer) {
      clearTimeout(draftTimer);
      draftTimer = null;
    }
    hasPendingDraft = false;
    const epoch = draftSaveEpoch;
    set({ isSavingDraft: true });
    try {
      const payload: DraftPayload = {
        reconcileDate: s.reconcileDate,
        storeName: s.storeName,
        sourceMode: s.sourceMode,
        masterWorkbookPath: s.masterWorkbookPath,
        masterSheetName: s.masterSheetName,
        prevBlockStartCol: s.prevBlockStartCol,
        nhapPaths: s.nhapPaths,
        salesPath: s.salesPath,
        salesSheetName: s.salesSheetName,
        xuatPaths: s.xuatPaths,
        kitchenLossPaths: s.kitchenLossPaths,
        kiemkePath: s.kiemkePath,
        overrides: s.overrides,
        discrepancyNotes: s.discrepancyNotes,
        addedMasterItems: s.addedMasterItems,
        result: s.result,
        updatedAt: new Date().toISOString(),
      };
      await api.saveDraft(payload);
      if (epoch !== draftSaveEpoch) return;
      set({ isSavingDraft: false, draftSavedAt: payload.updatedAt ?? null });
    } catch {
      if (epoch !== draftSaveEpoch) return;
      set({ isSavingDraft: false });
    }
  },

  scheduleDraftSave: () => {
    hasPendingDraft = true;
    if (draftTimer) clearTimeout(draftTimer);
    const epoch = draftSaveEpoch;
    draftTimer = setTimeout(() => {
      draftTimer = null;
      if (epoch !== draftSaveEpoch) return;
      void get().saveDraftNow();
    }, 250);
  },

  flushDraftSave: () => {
    if (!hasPendingDraft && !draftTimer) return;
    if (draftTimer) {
      clearTimeout(draftTimer);
      draftTimer = null;
    }
    void get().saveDraftNow();
  },

  cancelPendingDraftSave: () => {
    draftSaveEpoch += 1;
    hasPendingDraft = false;
    if (draftTimer) {
      clearTimeout(draftTimer);
      draftTimer = null;
    }
    set({ isSavingDraft: false });
  },

  loadLatestDraft: async () => {
    try {
      const draft = await api.loadLatestDraft();
      if (draft) {
        set({ hasDraftBanner: true });
      }
      return draft;
    } catch {
      return null;
    }
  },

  hydrateFromDraft: async (draft) => {
    const hydratedResult = draft.result
      ? {
          ...draft.result,
          pairSuggestions:
            draft.result.pairSuggestions && draft.result.pairSuggestions.length > 0
              ? draft.result.pairSuggestions
              : computePairsClient(draft.result.rows),
        }
      : null;

    set({
      reconcileDate: draft.reconcileDate,
      datePinnedByUser: false,
      storeName: draft.storeName || DEFAULT_STORE_NAME,
      sourceMode: draft.sourceMode,
      masterWorkbookPath: draft.masterWorkbookPath ?? null,
      masterSheetName: draft.masterSheetName ?? null,
      prevBlockStartCol: draft.prevBlockStartCol ?? null,
      nhapPaths: draft.nhapPaths ?? [],
      salesPath: draft.salesPath ?? null,
      salesSheetName: draft.salesSheetName ?? null,
      xuatPaths: draft.xuatPaths ?? [],
      kitchenLossPaths: draft.kitchenLossPaths ?? [],
      kiemkePath: draft.kiemkePath ?? null,
      overrides: draft.overrides ?? {},
      discrepancyNotes: draft.discrepancyNotes ?? {},
      addedMasterItems: draft.addedMasterItems ?? [],
      result: hydratedResult,
      initialMissingInventoryWarnings: hydratedResult
        ? hydratedResult.warnings.filter(
            (w) => w.kind === "MISSING_FROM_INVENTORY",
          )
        : [],
      step: hydratedResult ? 2 : 1,
      hasDraftBanner: false,
      lastExportResult: null,
      error: null,
    });
    if (draft.masterWorkbookPath) {
      try {
        const preview = await api.previewMasterWorkbook(
          draft.masterWorkbookPath,
          draft.masterSheetName ?? null,
        );
        set({
          masterPreview: preview,
          prevBlockStartCol:
            draft.prevBlockStartCol ?? preview.defaultPrevBlockCol ?? null,
        });
      } catch {
        // Keep draft open even if external workbook was moved
      }
    }
  },

  clearDraftBanner: () => set({ hasDraftBanner: false }),

  clearReconciliationResult: () => {
    reconcileSeq += 1;
    set({
      result: null,
      initialMissingInventoryWarnings: [],
      lastExportResult: null,
      overrides: {},
      discrepancyNotes: {},
      addedMasterItems: [],
      exportOutputPath: "",
    });
    get().scheduleDraftSave();
  },

  resetSession: () => {
    masterPreviewSeq += 1;
    ingestSeq += 1;
    reconcileSeq += 1;
    get().cancelPendingDraftSave();
    set({
      step: 1,
      reconcileDate: todayIsoDate(),
      datePinnedByUser: false,
      sourceMode: "excel",
      masterWorkbookPath: null,
      masterPreview: null,
      masterSheetName: null,
      prevBlockStartCol: null,
      nhapPaths: [],
      salesPath: null,
      salesSheetName: null,
      xuatPaths: [],
      kitchenLossPaths: [],
      kiemkePath: null,
      inspectedFiles: {},
      unclassifiedFiles: [],
      overrides: {},
      discrepancyNotes: {},
      addedMasterItems: [],
      result: null,
      initialMissingInventoryWarnings: [],
      lastExportResult: null,
      exportMode: null,
      exportOutputPath: "",
      existingDatePolicy: "overwrite",
      writeNoteLech: true,
      allowOverwriteSource: false,
      isSavingDraft: false,
      draftSavedAt: null,
      hasDraftBanner: false,
      error: null,
    });
  },

  applyOverride: (itemId, field, value) => {
    const s = get();
    if (!Number.isFinite(value) || value < 0) return;
    const nextOverrides: Record<string, OverrideInput> = {
      ...s.overrides,
      [itemId]: {
        ...(s.overrides[itemId] ?? {}),
        [field]: value,
      },
    };
    const nextResult = s.result
      ? recomputeResult(s.result, nextOverrides, s.initialMissingInventoryWarnings)
      : null;
    const nextNotes = nextResult
      ? pruneResolvedPairs(nextResult.rows, s.discrepancyNotes)
      : s.discrepancyNotes;
    set({
      overrides: nextOverrides,
      result: nextResult,
      discrepancyNotes: nextNotes,
    });
    get().scheduleDraftSave();
  },

  updateOverrideReason: (itemId, reason) => {
    const s = get();
    const nextOverrides: Record<string, OverrideInput> = {
      ...s.overrides,
      [itemId]: {
        ...(s.overrides[itemId] ?? {}),
        reason,
      },
    };
    const nextResult = s.result
      ? recomputeResult(s.result, nextOverrides, s.initialMissingInventoryWarnings)
      : null;
    set({ overrides: nextOverrides, result: nextResult });
    get().scheduleDraftSave();
  },

  undoOverride: (itemId, field) => {
    const s = get();
    const nextOverrides: Record<string, OverrideInput> = { ...s.overrides };
    if (!field) {
      delete nextOverrides[itemId];
    } else if (nextOverrides[itemId]) {
      const updated = { ...nextOverrides[itemId] };
      delete updated[field];
      const hasAny =
        updated.prevStock != null ||
        updated.nhap != null ||
        updated.ban != null ||
        updated.xuatHuy != null ||
        updated.closingStock != null;
      if (hasAny) {
        nextOverrides[itemId] = updated;
      } else {
        delete nextOverrides[itemId];
      }
    }
    const nextResult = s.result
      ? recomputeResult(s.result, nextOverrides, s.initialMissingInventoryWarnings)
      : null;
    const nextNotes = nextResult
      ? pruneResolvedPairs(nextResult.rows, s.discrepancyNotes)
      : s.discrepancyNotes;
    set({
      overrides: nextOverrides,
      result: nextResult,
      discrepancyNotes: nextNotes,
    });
    get().scheduleDraftSave();
  },

  upsertDiscrepancyNote: (itemId, patch) => {
    const s = get();
    const row = s.result?.rows.find((r) => r.itemId === itemId);
    const existing = s.discrepancyNotes[itemId];
    const nextNote: DiscrepancyLogInput = {
      itemId,
      itemName: patch.itemName ?? existing?.itemName ?? row?.itemName ?? "",
      diffQty: patch.diffQty ?? existing?.diffQty ?? row?.diff ?? 0,
      reasonType: patch.reasonType ?? existing?.reasonType ?? "Chưa rõ lý do",
      pairedItemId:
        patch.pairedItemId !== undefined
          ? patch.pairedItemId
          : (existing?.pairedItemId ?? null),
      note: patch.note ?? existing?.note ?? "",
      resolutionStatus:
        patch.resolutionStatus ?? existing?.resolutionStatus ?? "chưa xử lý",
      pushToSystemTasks:
        patch.pushToSystemTasks ?? existing?.pushToSystemTasks ?? true,
    };
    set({
      discrepancyNotes: {
        ...s.discrepancyNotes,
        [itemId]: nextNote,
      },
    });
    get().scheduleDraftSave();
  },

  confirmMiskeyPair: (posItemId, negItemId, reasonHint) => {
    const s = get();
    const posRow = s.result?.rows.find((r) => r.itemId === posItemId);
    const negRow = s.result?.rows.find((r) => r.itemId === negItemId);
    if (!posRow || !negRow) return false;

    const existingPos = s.discrepancyNotes[posItemId];
    const existingNeg = s.discrepancyNotes[negItemId];
    const alreadyPaired =
      existingPos?.pairedItemId === negItemId &&
      existingNeg?.pairedItemId === posItemId;

    if (alreadyPaired) {
      const clearSide = (
        row: ReconciliationRow,
        ex?: DiscrepancyLogInput,
      ): DiscrepancyLogInput => ({
        itemId: row.itemId,
        itemName: row.itemName,
        diffQty: row.diff,
        reasonType:
          ex && isAutoMiskeyNote(ex.note) && (ex.reasonType === "Bán nhầm mã" || ex.reasonType === "Bấm nhầm mã")
            ? "Chưa rõ lý do"
            : (ex?.reasonType ?? "Chưa rõ lý do"),
        pairedItemId: null,
        note: ex && isAutoMiskeyNote(ex.note) ? "" : (ex?.note ?? ""),
        resolutionStatus: ex?.resolutionStatus ?? "chưa xử lý",
      });
      set({
        discrepancyNotes: {
          ...s.discrepancyNotes,
          [posItemId]: clearSide(posRow, existingPos),
          [negItemId]: clearSide(negRow, existingNeg),
        },
      });
      get().scheduleDraftSave();
      return false;
    }

    const baseNote = reasonHint
      ? `Nghi ngờ bán nhầm cặp ${posItemId} ↔ ${negItemId} (${reasonHint})`
      : `Nghi ngờ bán nhầm cặp ${posItemId} ↔ ${negItemId}`;

    const mergeNote = (ex?: DiscrepancyLogInput) =>
      ex?.note?.trim() && !isAutoMiskeyNote(ex.note) ? ex.note : baseNote;

    set({
      discrepancyNotes: {
        ...s.discrepancyNotes,
        [posItemId]: {
          itemId: posItemId,
          itemName: posRow.itemName,
          diffQty: posRow.diff,
          reasonType: "Bán nhầm mã",
          pairedItemId: negItemId,
          note: mergeNote(existingPos),
          resolutionStatus: existingPos?.resolutionStatus ?? "chưa xử lý",
          pushToSystemTasks: true,
        },
        [negItemId]: {
          itemId: negItemId,
          itemName: negRow.itemName,
          diffQty: negRow.diff,
          reasonType: "Bán nhầm mã",
          pairedItemId: posItemId,
          note: mergeNote(existingNeg),
          resolutionStatus: existingNeg?.resolutionStatus ?? "chưa xử lý",
          pushToSystemTasks: true,
        },
      },
    });
    get().scheduleDraftSave();
    return true;
  },

  setMiskeyPairPushToSystemTasks: (posItemId, negItemId, push) => {
    const s = get();
    const posNote = s.discrepancyNotes[posItemId];
    const negNote = s.discrepancyNotes[negItemId];
    if (!posNote && !negNote) return;
    set({
      discrepancyNotes: {
        ...s.discrepancyNotes,
        ...(posNote
          ? { [posItemId]: { ...posNote, pushToSystemTasks: push } }
          : {}),
        ...(negNote
          ? { [negItemId]: { ...negNote, pushToSystemTasks: push } }
          : {}),
      },
    });
    get().scheduleDraftSave();
  },

  setLastExportResult: (lastExportResult) => {
    if (lastExportResult) {
      get().cancelPendingDraftSave();
    }
    set({ lastExportResult });
  },

  setExportConfig: (patch) => {
    if (
      patch.includeKitchenLossInMonthlyExport !== undefined &&
      typeof window !== "undefined"
    ) {
      window.localStorage.setItem(
        "fstore.includeKitchenLossInMonthlyExport",
        patch.includeKitchenLossInMonthlyExport ? "1" : "0",
      );
    }
    set((s) => ({ ...s, ...patch }));
  },
}));
