export type ExclusionRuleType =
  | "GROUP"
  | "CATEGORY"
  | "NAME_CONTAINS"
  | "CODE_PREFIX"
  | "CODE_EXACT";

export interface MasterItem {
  id?: number | null;
  itemId: string;
  itemName: string;
  unitId: string;
  productGroup: string;
  sortOrder: number;
  isActive: boolean;
  updatedAt?: string | null;
}

export interface SkuAlias {
  id?: number | null;
  sourceCode: string;
  targetItemId: string;
  sourceNameHint?: string | null;
  appliesTo: "ALL" | "SALES" | "NHAP" | "XUAT" | "KIEMKE" | string;
  note?: string | null;
  createdAt?: string | null;
}

export interface ExclusionRule {
  id?: number | null;
  ruleType: ExclusionRuleType;
  pattern: string;
  isActive: boolean;
}

export type InputFileType =
  | "masterWorkbook"
  | "nhapKho"
  | "salesPos"
  | "xuatHuy"
  | "kitchenLoss"
  | "kiemKe"
  | "unknown";

export interface FileInspectResult {
  path: string;
  fileName: string;
  detectedFileType: InputFileType;
  expectedFileType?: InputFileType | null;
  typeMismatch: boolean;
  sheets: string[];
  selectedSheet?: string | null;
  detectedDate?: string | null; // YYYY-MM-DD
  rowCount: number;
  warning?: string | null;
  voucherCode?: string | null;
  voucherReason?: string | null;
  voucherStatus?: string | null;
}

export interface DayBlockInfo {
  startCol: number;
  colRange: string;
  date?: string | null;
  prevDate?: string | null;
  label: string;
  isDuplicateDate: boolean;
}

export interface MasterWorkbookPreview {
  path: string;
  sheets: string[];
  monthSheets: string[];
  selectedSheet: string;
  dayBlocks: DayBlockInfo[];
  defaultPrevBlockCol?: number | null;
  masterItemCount: number;
  trailingNoteColumns: string[];
}

export type SourceMode = "excel" | "sqlite";

export interface OverrideInput {
  prevStock?: number | null;
  nhap?: number | null;
  ban?: number | null;
  xuatHuy?: number | null;
  closingStock?: number | null;
  reason?: string | null;
}

export interface AliasContribution {
  sourceCode: string;
  sourceName: string;
  source: string;
  quantity: number;
}

export interface KitchenLossContribution {
  voucherCode: string;
  reason: string;
  quantity: number;
}

export interface NewMasterItemInput {
  itemId: string;
  itemName: string;
  unitId: string;
  productGroup?: string | null;
}

export interface ReconciliationRequest {
  reconcileDate: string;
  sourceMode: SourceMode;
  masterWorkbookPath?: string | null;
  masterSheetName?: string | null;
  prevBlockStartCol?: number | null;
  nhapPaths: string[];
  salesPath?: string | null;
  salesSheetName?: string | null;
  xuatPaths: string[];
  kitchenLossPaths: string[];
  kiemkePath?: string | null;
  overrides: Record<string, OverrideInput>;
  addedMasterItems: NewMasterItemInput[];
}

export interface ReconciliationRow {
  itemId: string;
  itemName: string;
  unitId: string;
  productGroup: string;
  excelRowIndex?: number | null;
  isNewMasterItem: boolean;

  prevStockRaw: number;
  prevStockFinal: number;
  nhapRaw: number;
  nhapFinal: number;
  banRaw: number;
  banFinal: number;
  xuatHuyRaw: number;
  xuatHuyFinal: number;
  xuatHuyTotalRaw: number;
  xuatHuyKitchenRaw: number;
  kitchenLossBreakdown: KitchenLossContribution[];
  closingRaw: number;
  closingFinal: number;
  diff: number;

  hasZeroPriceRows: boolean;
  salesLineCount: number;
  unitPrice?: number | null;
  aliasBreakdown: AliasContribution[];
  overriddenFields: string[];
  overrideReason?: string | null;
}

export type WarningKind =
  | "DECIMAL_QUANTITY"
  | "BOM_ANOMALY"
  | "DUPLICATE_INVENTORY_ROW"
  | "MISSING_FROM_INVENTORY"
  | "NAME_CODE_MISMATCH"
  | "ALIAS_SUGGESTION"
  | "NEW_PRODUCT_SKU"
  | "MISSING_EXPORT_REPORT_FOR_KITCHEN_LOSS"
  | "KITCHEN_LOSS_EXCEEDS_EXPORT"
  | "NON_KITCHEN_WASTE_VOUCHER";

export interface ValidationWarning {
  id: string;
  kind: WarningKind;
  severity: "ERROR" | "WARN" | "INFO" | string;
  itemId: string;
  itemName: string;
  source: string;
  message: string;
  quantity?: number | null;
  unitId?: string | null;
  masterName?: string | null;
  fileNameValue?: string | null;
  suggestedMasterCode?: string | null;
  suggestedMasterName?: string | null;
  similarity?: number | null;
}

export interface MiskeyPairSuggestion {
  posItemId: string;
  posItemName: string;
  posDiff: number;
  negItemId: string;
  negItemName: string;
  negDiff: number;
  productGroup: string;
  score: number;
  reasonHint: string;
  isExactOffset: boolean;
}

export interface ExcludedItem {
  itemId: string;
  itemName: string;
  source: string;
  quantity: number;
  matchedRule: string;
}

export interface ReconciliationSummary {
  totalItems: number;
  matchedCount: number;
  discrepancyCount: number;
  missingCount: number;
  surplusCount: number;
  overriddenCount: number;
  warningCount: number;
  excludedCount: number;
  prevSourceDate?: string | null;
  dateGapWarning?: string | null;
}

export interface ReconciliationResult {
  reconcileDate: string;
  sourceMode: SourceMode;
  rows: ReconciliationRow[];
  summary: ReconciliationSummary;
  warnings: ValidationWarning[];
  pairSuggestions: MiskeyPairSuggestion[];
  excludedItems: ExcludedItem[];
}

export interface DiscrepancyLogInput {
  itemId: string;
  itemName: string;
  diffQty: number;
  reasonType: string;
  pairedItemId?: string | null;
  note: string;
  resolutionStatus?: string | null;
  pushToSystemTasks?: boolean;
}

export interface DiscrepancyLogRecord {
  id: number;
  sessionId: number;
  reconcileDate: string;
  itemId: string;
  itemName: string;
  diffQty: number;
  reasonType: string;
  pairedItemId?: string | null;
  note: string;
  resolutionStatus: string;
  pushToSystemTasks?: boolean;
  createdAt: string;
}

export interface DraftPayload {
  reconcileDate: string;
  storeName: string;
  sourceMode: SourceMode;
  masterWorkbookPath?: string | null;
  masterSheetName?: string | null;
  prevBlockStartCol?: number | null;
  nhapPaths: string[];
  salesPath?: string | null;
  salesSheetName?: string | null;
  xuatPaths: string[];
  kitchenLossPaths: string[];
  kiemkePath?: string | null;
  overrides: Record<string, OverrideInput>;
  discrepancyNotes: Record<string, DiscrepancyLogInput>;
  addedMasterItems: NewMasterItemInput[];
  result?: ReconciliationResult | null;
  updatedAt?: string | null;
}

export type ExportMode = "modeAAppend" | "modeBClean";
export type ExistingDatePolicy = "overwrite" | "appendNew";

export interface ExportOptions {
  mode: ExportMode;
  outputPath: string;
  sourceWorkbookPath?: string | null;
  sourceSheetName?: string | null;
  existingDatePolicy: ExistingDatePolicy;
  writeNoteLech: boolean;
  allowOverwriteSource: boolean;
  prevDateLabel?: string | null;
  includeKitchenLossInMonthlyExport?: boolean;
}

export interface FinalizeExportRequest {
  reconcileDate: string;
  storeName: string;
  sourceMode: SourceMode;
  sourceWorkbookPath?: string | null;
  sourceSheetName?: string | null;
  rows: ReconciliationRow[];
  discrepancyLogs: DiscrepancyLogInput[];
  exportOptions: ExportOptions;
}

export interface ExportResult {
  sessionId?: number | null;
  outputPath: string;
  sheetName: string;
  writtenColRange: string;
  noteRowsWritten: number;
  newMasterRowsAdded: number;
  kitchenLossSheetName?: string | null;
  kitchenLossRowsWritten?: number;
  kitchenLossNewRowsAdded?: number;
  systemTasksWritten?: number;
  monthlySummaryRowsUpdated?: number;
  warnings: string[];
}

export interface RolloverMonthPreview {
  sourceSheetName: string;
  sourceMonth: number;
  sourceYear: number;
  targetMonth: number;
  targetYear: number;
  targetSheetName: string;
  targetNoteSheetName: string;
  targetKitchenSheetName: string;
  closingSourceDate?: string | null;
  skuCount: number;
  alreadyExists: boolean;
  existingSheets: string[];
}

export interface RolloverMonthRequest {
  sourceWorkbookPath: string;
  outputPath: string;
  sourceSheetName?: string | null;
  targetMonth: number;
  targetYear: number;
  allowOverwriteSource: boolean;
  useSqliteClosing?: boolean;
}

export interface RolloverMonthResult {
  outputPath: string;
  targetSheetName: string;
  targetNoteSheetName: string;
  targetKitchenSheetName: string;
  skuCount: number;
  closingSourceDate?: string | null;
}

export interface SessionSummary {
  id: number;
  reconcileDate: string;
  storeName: string;
  sourceMode: SourceMode;
  sourceWorkbookPath?: string | null;
  sourceSheetName?: string | null;
  outputExcelPath?: string | null;
  totalItems: number;
  matchedCount: number;
  discrepancyCount: number;
  prevSourceDate?: string | null;
  overriddenCount?: number;
  status: string;
  createdAt: string;
}

export interface SessionDetail {
  summary: SessionSummary;
  lines: ReconciliationRow[];
  discrepancyLogs: DiscrepancyLogRecord[];
  isLatestFinalized: boolean;
}
