import type {
  DraftPayload,
  ExclusionRule,
  ExportResult,
  FileInspectResult,
  FinalizeExportRequest,
  InputFileType,
  MasterItem,
  MasterWorkbookPreview,
  MiskeyPairSuggestion,
  ReconciliationRequest,
  ReconciliationResult,
  ReconciliationRow,
  SessionDetail,
  SessionSummary,
  SkuAlias,
  ValidationWarning,
} from "@/types/fstore";

export const SAMPLE_DEMO_PATHS = [
  "demo/output/PHIẾU CHÊNH LỆCH SP BÁN_DONE.xlsx",
  "demo/input/28-12/BAO_CAO_TONG_HOP_NHAP_KHO_THEO_SAN_PHAM_(28_12_2026-28_12_2026).xlsx",
  "demo/input/28-12/accounting_general_item--28_12_26.xlsx",
  "demo/input/28-12/BAO_CAO_TONG_HOP_XUAT_KHO_THEO_SAN_PHAM_(28_12_2026-28_12_2026).xlsx",
  "demo/input/28-12/FILE_NHAP_MAU_KIEM_KE_DAILY.xlsx",
];

let mockMasterItems: MasterItem[] = [
  { id: 1, itemId: "VN201074", itemName: "(CK) SEMI CARAMEL WALNUT POUND CAKE", unitId: "CAI", productGroup: "POUND CAKE", sortOrder: 1, isActive: true },
  { id: 2, itemId: "VN201075", itemName: "(CK) SEMI CHOCOLATE POUND CAKE", unitId: "CAI", productGroup: "POUND CAKE", sortOrder: 2, isActive: true },
  { id: 3, itemId: "VN100036", itemName: "MEAT FLOSS BREAD", unitId: "CAI", productGroup: "SOFT BREAD", sortOrder: 3, isActive: true },
  { id: 4, itemId: "VN102416", itemName: "RED BEAN MOCHI MATCHA CREAM PASTRY", unitId: "CAI", productGroup: "PASTRY", sortOrder: 4, isActive: true },
  { id: 5, itemId: "VN102417", itemName: "PISTACHIO MATCHA CREAM TART", unitId: "CAI", productGroup: "PASTRY", sortOrder: 5, isActive: true },
  { id: 6, itemId: "VN102184", itemName: "COOKIE CHOCOCHIP", unitId: "CAI", productGroup: "COOKIE", sortOrder: 6, isActive: true },
  { id: 7, itemId: "VN102185", itemName: "COOKIE DOUBLE CHOCO", unitId: "CAI", productGroup: "COOKIE", sortOrder: 7, isActive: true },
  { id: 8, itemId: "VN101346", itemName: "FRESH CREAM CASTELLA CAKE", unitId: "CAI", productGroup: "CAKE", sortOrder: 8, isActive: true },
  { id: 9, itemId: "VN102378", itemName: "HONEY GRILL CHICKEN MACARONI", unitId: "PHAN", productGroup: "BRUNCH", sortOrder: 9, isActive: true },
  { id: 10, itemId: "VN100390", itemName: "CLASSIC FRENCH BAGUETTE", unitId: "CAI", productGroup: "BAGUETTE", sortOrder: 10, isActive: true },
  { id: 11, itemId: "VN100228", itemName: "BUTTER CROISSANT", unitId: "CAI", productGroup: "PASTRY", sortOrder: 11, isActive: true },
  { id: 12, itemId: "VN101823", itemName: "GARLIC CREAM CHEESE BREAD", unitId: "CAI", productGroup: "SOFT BREAD", sortOrder: 12, isActive: true },
];

let mockAliases: SkuAlias[] = [
  {
    id: 1,
    sourceCode: "VN102159",
    targetItemId: "VN201074",
    sourceNameHint: "CARAMEL WALNUT POUND CAKE",
    appliesTo: "ALL",
    note: "Cặp mã bán hàng và mã kho mặc định (cùng loại bánh).",
  },
  {
    id: 2,
    sourceCode: "VN102160",
    targetItemId: "VN201075",
    sourceNameHint: "CHOCOLATE POUND CAKE",
    appliesTo: "ALL",
    note: "Cặp mã bán hàng và mã kho mặc định (cùng loại bánh Chocolate Pound Cake).",
  },
];

let mockExclusions: ExclusionRule[] = [
  { id: 1, ruleType: "GROUP", pattern: "RAWMATERIAL", isActive: true },
  { id: 2, ruleType: "GROUP", pattern: "MATERIAL", isActive: true },
  { id: 3, ruleType: "CATEGORY", pattern: "Drinks", isActive: true },
  { id: 4, ruleType: "NAME_CONTAINS", pattern: "(B2B)", isActive: true },
  { id: 5, ruleType: "NAME_CONTAINS", pattern: "(CK)", isActive: true },
  { id: 6, ruleType: "CODE_PREFIX", pattern: "VN200", isActive: true },
  { id: 7, ruleType: "CODE_PREFIX", pattern: "MY5", isActive: true },
  { id: 8, ruleType: "CODE_PREFIX", pattern: "VN6", isActive: true },
  { id: 9, ruleType: "CODE_PREFIX", pattern: "ST", isActive: true },
  { id: 10, ruleType: "GROUP", pattern: "SUPPLIES", isActive: true },
  { id: 11, ruleType: "GROUP", pattern: "MERCHANSIDE", isActive: true },
  { id: 12, ruleType: "GROUP", pattern: "1700", isActive: true },
  { id: 13, ruleType: "NAME_CONTAINS", pattern: "(SEMI)", isActive: true },
  { id: 14, ruleType: "CODE_PREFIX", pattern: "VN9", isActive: true },
  { id: 15, ruleType: "CODE_PREFIX", pattern: "MY6", isActive: true },
  { id: 16, ruleType: "CODE_PREFIX", pattern: "MY7", isActive: true },
  { id: 17, ruleType: "CODE_PREFIX", pattern: "MY9", isActive: true },
  { id: 18, ruleType: "CODE_PREFIX", pattern: "KR6", isActive: true },
  { id: 19, ruleType: "CODE_PREFIX", pattern: "VN3", isActive: true },
  { id: 20, ruleType: "NAME_CONTAINS", pattern: "CANDLE", isActive: true },
  { id: 21, ruleType: "NAME_CONTAINS", pattern: "PAPER CUP", isActive: true },
];

let mockDraft: DraftPayload | null = null;

function withKitchenDefaults(row: Omit<ReconciliationRow, "xuatHuyTotalRaw" | "xuatHuyKitchenRaw" | "kitchenLossBreakdown">): ReconciliationRow {
  if (row.itemId === "VN100390") {
    return {
      ...row,
      xuatHuyTotalRaw: 2,
      xuatHuyKitchenRaw: 1,
      xuatHuyRaw: 1,
      xuatHuyFinal: 1,
      kitchenLossBreakdown: [
        {
          voucherCode: "XH00010287",
          reason: "Loss Kitchen",
          quantity: 1,
        },
      ],
    };
  }
  return {
    ...row,
    xuatHuyTotalRaw: row.xuatHuyRaw,
    xuatHuyKitchenRaw: 0,
    kitchenLossBreakdown: [],
  };
}

function baseSampleRows(): ReconciliationRow[] {
  return ([
    {
      itemId: "VN201074",
      itemName: "(CK) SEMI CARAMEL WALNUT POUND CAKE",
      unitId: "CAI",
      productGroup: "POUND CAKE",
      excelRowIndex: 5,
      isNewMasterItem: false,
      prevStockRaw: 1,
      prevStockFinal: 1,
      nhapRaw: 2,
      nhapFinal: 2,
      banRaw: 1,
      banFinal: 1,
      xuatHuyRaw: 0,
      xuatHuyFinal: 0,
      closingRaw: 2,
      closingFinal: 2,
      diff: 0,
      hasZeroPriceRows: false,
      salesLineCount: 1,
      unitPrice: 165000,
      aliasBreakdown: [
        {
          sourceCode: "VN102159",
          sourceName: "CARAMEL WALNUT POUND CAKE",
          source: "SALES",
          quantity: 1,
        },
      ],
      overriddenFields: [],
      overrideReason: null,
    },
    {
      itemId: "VN201075",
      itemName: "(CK) SEMI CHOCOLATE POUND CAKE",
      unitId: "CAI",
      productGroup: "POUND CAKE",
      excelRowIndex: 6,
      isNewMasterItem: false,
      prevStockRaw: 2,
      prevStockFinal: 2,
      nhapRaw: 0,
      nhapFinal: 0,
      banRaw: 1,
      banFinal: 1,
      xuatHuyRaw: 0,
      xuatHuyFinal: 0,
      closingRaw: 1,
      closingFinal: 1,
      diff: 0,
      hasZeroPriceRows: false,
      salesLineCount: 1,
      unitPrice: 165000,
      aliasBreakdown: [],
      overriddenFields: [],
      overrideReason: null,
    },
    {
      itemId: "VN100036",
      itemName: "MEAT FLOSS BREAD",
      unitId: "CAI",
      productGroup: "SOFT BREAD",
      excelRowIndex: 7,
      isNewMasterItem: false,
      prevStockRaw: 2,
      prevStockFinal: 2,
      nhapRaw: 10,
      nhapFinal: 10,
      banRaw: 9,
      banFinal: 9,
      xuatHuyRaw: 0,
      xuatHuyFinal: 0,
      closingRaw: 3,
      closingFinal: 3,
      diff: 0,
      hasZeroPriceRows: true,
      salesLineCount: 2,
      unitPrice: 35000,
      aliasBreakdown: [],
      overriddenFields: [],
      overrideReason: null,
    },
    {
      itemId: "VN102416",
      itemName: "RED BEAN MOCHI MATCHA CREAM PASTRY",
      unitId: "CAI",
      productGroup: "PASTRY",
      excelRowIndex: 48,
      isNewMasterItem: false,
      prevStockRaw: 0,
      prevStockFinal: 0,
      nhapRaw: 0,
      nhapFinal: 0,
      banRaw: 1,
      banFinal: 1,
      xuatHuyRaw: 0,
      xuatHuyFinal: 0,
      closingRaw: 0,
      closingFinal: 0,
      diff: -1,
      hasZeroPriceRows: false,
      salesLineCount: 1,
      unitPrice: 48000,
      aliasBreakdown: [],
      overriddenFields: [],
      overrideReason: null,
    },
    {
      itemId: "VN102417",
      itemName: "PISTACHIO MATCHA CREAM TART",
      unitId: "CAI",
      productGroup: "PASTRY",
      excelRowIndex: 49,
      isNewMasterItem: false,
      prevStockRaw: 1,
      prevStockFinal: 1,
      nhapRaw: 4,
      nhapFinal: 4,
      banRaw: 3,
      banFinal: 3,
      xuatHuyRaw: 0,
      xuatHuyFinal: 0,
      closingRaw: 2,
      closingFinal: 2,
      diff: 0,
      hasZeroPriceRows: false,
      salesLineCount: 3,
      unitPrice: 52000,
      aliasBreakdown: [],
      overriddenFields: [],
      overrideReason: null,
    },
    {
      itemId: "VN102184",
      itemName: "COOKIE CHOCOCHIP",
      unitId: "CAI",
      productGroup: "COOKIE",
      excelRowIndex: 62,
      isNewMasterItem: false,
      prevStockRaw: 5,
      prevStockFinal: 5,
      nhapRaw: 4,
      nhapFinal: 4,
      banRaw: 3,
      banFinal: 3,
      xuatHuyRaw: 0,
      xuatHuyFinal: 0,
      closingRaw: 7,
      closingFinal: 7,
      diff: -1,
      hasZeroPriceRows: false,
      salesLineCount: 2,
      unitPrice: 28000,
      aliasBreakdown: [],
      overriddenFields: [],
      overrideReason: null,
    },
    {
      itemId: "VN102185",
      itemName: "COOKIE DOUBLE CHOCO",
      unitId: "CAI",
      productGroup: "COOKIE",
      excelRowIndex: 63,
      isNewMasterItem: false,
      prevStockRaw: 5,
      prevStockFinal: 5,
      nhapRaw: 4,
      nhapFinal: 4,
      banRaw: 3,
      banFinal: 3,
      xuatHuyRaw: 0,
      xuatHuyFinal: 0,
      closingRaw: 5,
      closingFinal: 5,
      diff: 1,
      hasZeroPriceRows: false,
      salesLineCount: 3,
      unitPrice: 28000,
      aliasBreakdown: [],
      overriddenFields: [],
      overrideReason: null,
    },
    {
      itemId: "VN101346",
      itemName: "FRESH CREAM CASTELLA CAKE",
      unitId: "CAI",
      productGroup: "CAKE",
      excelRowIndex: 74,
      isNewMasterItem: false,
      prevStockRaw: 1,
      prevStockFinal: 1,
      nhapRaw: 3,
      nhapFinal: 3,
      banRaw: 2,
      banFinal: 2,
      xuatHuyRaw: 0,
      xuatHuyFinal: 0,
      closingRaw: 1,
      closingFinal: 1,
      diff: 1,
      hasZeroPriceRows: false,
      salesLineCount: 2,
      unitPrice: 120000,
      aliasBreakdown: [],
      overriddenFields: [],
      overrideReason: null,
    },
    {
      itemId: "VN102378",
      itemName: "HONEY GRILL CHICKEN MACARONI",
      unitId: "PHAN",
      productGroup: "BRUNCH",
      excelRowIndex: 88,
      isNewMasterItem: false,
      prevStockRaw: 0,
      prevStockFinal: 0,
      nhapRaw: 5,
      nhapFinal: 5,
      banRaw: 4,
      banFinal: 4,
      xuatHuyRaw: 0,
      xuatHuyFinal: 0,
      closingRaw: 1,
      closingFinal: 1,
      diff: 0,
      hasZeroPriceRows: false,
      salesLineCount: 4,
      unitPrice: 110000,
      aliasBreakdown: [],
      overriddenFields: [],
      overrideReason: null,
    },
    {
      itemId: "VN100390",
      itemName: "CLASSIC FRENCH BAGUETTE",
      unitId: "CAI",
      productGroup: "BAGUETTE",
      excelRowIndex: 92,
      isNewMasterItem: false,
      prevStockRaw: 3,
      prevStockFinal: 3,
      nhapRaw: 16,
      nhapFinal: 16,
      banRaw: 14,
      banFinal: 14,
      xuatHuyRaw: 1,
      xuatHuyFinal: 1,
      closingRaw: 4,
      closingFinal: 4,
      diff: 0,
      hasZeroPriceRows: false,
      salesLineCount: 5,
      unitPrice: 26000,
      aliasBreakdown: [],
      overriddenFields: [],
      overrideReason: null,
    },
    {
      itemId: "VN100228",
      itemName: "BUTTER CROISSANT",
      unitId: "CAI",
      productGroup: "PASTRY",
      excelRowIndex: 101,
      isNewMasterItem: false,
      prevStockRaw: 4,
      prevStockFinal: 4,
      nhapRaw: 14,
      nhapFinal: 14,
      banRaw: 13,
      banFinal: 13,
      xuatHuyRaw: 0,
      xuatHuyFinal: 0,
      closingRaw: 5,
      closingFinal: 5,
      diff: 0,
      hasZeroPriceRows: true,
      salesLineCount: 3,
      unitPrice: 32000,
      aliasBreakdown: [],
      overriddenFields: [],
      overrideReason: null,
    },
    {
      itemId: "VN101823",
      itemName: "GARLIC CREAM CHEESE BREAD",
      unitId: "CAI",
      productGroup: "SOFT BREAD",
      excelRowIndex: 118,
      isNewMasterItem: false,
      prevStockRaw: 2,
      prevStockFinal: 2,
      nhapRaw: 18,
      nhapFinal: 18,
      banRaw: 15,
      banFinal: 15,
      xuatHuyRaw: 1,
      xuatHuyFinal: 1,
      closingRaw: 4,
      closingFinal: 4,
      diff: 0,
      hasZeroPriceRows: true,
      salesLineCount: 4,
      unitPrice: 45000,
      aliasBreakdown: [],
      overriddenFields: [],
      overrideReason: null,
    },
  ]).map(withKitchenDefaults);
}

let mockSessions: SessionDetail[] = [
  {
    summary: {
      id: 103,
      reconcileDate: "2026-12-27",
      storeName: "fstore",
      sourceMode: "excel",
      sourceWorkbookPath: SAMPLE_DEMO_PATHS[0],
      sourceSheetName: "THÁNG 12",
      outputExcelPath: "demo/output/PHIEU_CHENH_LECH_20261227.xlsx",
      totalItems: 142,
      matchedCount: 140,
      discrepancyCount: 2,
      status: "FINALIZED",
      createdAt: "2026-12-27T15:48:00Z",
    },
    lines: baseSampleRows(),
    discrepancyLogs: [
      {
        id: 1,
        sessionId: 103,
        reconcileDate: "2026-12-27",
        itemId: "VN102185",
        itemName: "COOKIE DOUBLE CHOCO",
        diffQty: 1,
        reasonType: "Bấm nhầm mã",
        pairedItemId: "VN102184",
        note: "Khách lấy Double Choco nhưng quầy quét Chocochip",
        resolutionStatus: "chưa xử lý",
        createdAt: "2026-12-27T15:48:00Z",
      },
    ],
    isLatestFinalized: true,
  },
  {
    summary: {
      id: 102,
      reconcileDate: "2026-12-26",
      storeName: "fstore",
      sourceMode: "sqlite",
      sourceWorkbookPath: SAMPLE_DEMO_PATHS[0],
      sourceSheetName: "THÁNG 12",
      outputExcelPath: "demo/output/DOI_CHIEU_20261226.xlsx",
      totalItems: 142,
      matchedCount: 142,
      discrepancyCount: 0,
      status: "FINALIZED",
      createdAt: "2026-12-26T15:32:15Z",
    },
    lines: baseSampleRows().map((r) => ({ ...r, diff: 0 })),
    discrepancyLogs: [],
    isLatestFinalized: false,
  },
  {
    summary: {
      id: 101,
      reconcileDate: "2026-12-25",
      storeName: "fstore",
      sourceMode: "excel",
      sourceWorkbookPath: SAMPLE_DEMO_PATHS[0],
      sourceSheetName: "THÁNG 12",
      outputExcelPath: "demo/output/PHIEU_CHENH_LECH_20261225.xlsx",
      totalItems: 140,
      matchedCount: 139,
      discrepancyCount: 1,
      status: "FINALIZED",
      createdAt: "2026-12-25T16:05:40Z",
    },
    lines: baseSampleRows(),
    discrepancyLogs: [
      {
        id: 2,
        sessionId: 101,
        reconcileDate: "2026-12-25",
        itemId: "VN101346",
        itemName: "FRESH CREAM CASTELLA CAKE",
        diffQty: 1,
        reasonType: "Hủy sót",
        pairedItemId: null,
        note: "Ca chiều quên lập phiếu hủy 1 hộp",
        resolutionStatus: "chưa xử lý",
        createdAt: "2026-12-25T16:05:40Z",
      },
    ],
    isLatestFinalized: false,
  },
];

function classifyPath(path: string): InputFileType {
  const low = path.toLowerCase();
  const fname = fileNameOf(path).toLowerCase();
  if (low.includes("chênh lệch") || low.includes("phieu")) return "masterWorkbook";
  if (low.includes("nhap_kho") || low.includes("nhập")) return "nhapKho";
  if (low.includes("accounting_general")) return "salesPos";
  if (/^xh\d+/.test(fname)) return "kitchenLoss";
  if (low.includes("xuat_kho") || low.includes("xuất")) return "xuatHuy";
  if (low.includes("kiem_ke") || low.includes("kiểm kê") || low.includes("kiem ke") || /^kk\d+/.test(fname)) return "kiemKe";
  return "unknown";
}

function fileNameOf(path: string): string {
  const n = path.replaceAll("\\", "/");
  return n.slice(n.lastIndexOf("/") + 1);
}

export const devPreviewMock = {
  pickExcelFiles: async () => SAMPLE_DEMO_PATHS,
  pickSaveExcelPath: async (defaultName: string) =>
    `demo/output/${defaultName}`,

  inspectInputFiles: async (
    paths: string[],
    fileType: InputFileType | null,
  ): Promise<FileInspectResult[]> =>
    paths.map((path) => {
      const detected = classifyPath(path);
      return {
        path,
        fileName: fileNameOf(path),
        detectedFileType: detected,
        expectedFileType: fileType,
        typeMismatch: Boolean(fileType && detected !== "unknown" && fileType !== detected),
        sheets:
          detected === "salesPos"
            ? ["Cửa hàng", "Tất cả cửa hàng"]
            : detected === "masterWorkbook"
              ? ["THÁNG 10", "THÁNG 11", "THÁNG 12", "Sheet2", "NOTE LỆCH THÁNG 12"]
              : ["Dữ liệu"],
        selectedSheet:
          detected === "salesPos"
            ? "Cửa hàng"
            : detected === "masterWorkbook"
              ? "THÁNG 12"
              : "Dữ liệu",
        detectedDate: "2026-12-28",
        rowCount:
          detected === "masterWorkbook"
            ? 142
            : detected === "salesPos"
              ? 125
              : detected === "nhapKho"
                ? 94
                : detected === "xuatHuy"
                  ? 61
                  : detected === "kitchenLoss"
                    ? 3
                    : 138,
        warning: null,
        voucherCode:
          detected === "kitchenLoss"
            ? fileNameOf(path).replace(/\.xlsx$/i, "")
            : null,
        voucherReason: detected === "kitchenLoss" ? "Loss Kitchen" : null,
        voucherStatus: detected === "kitchenLoss" ? "Hoàn thành" : null,
      };
    }),

  previewMasterWorkbook: async (
    path: string,
    sheetName?: string | null,
  ): Promise<MasterWorkbookPreview> => ({
    path,
    sheets: ["THÁNG 10", "THÁNG 11", "THÁNG 12", "Sheet2", "NOTE LỆCH THÁNG 12"],
    monthSheets: ["THÁNG 10", "THÁNG 11", "THÁNG 12"],
    selectedSheet: sheetName ?? "THÁNG 12",
    dayBlocks: [
      { startCol: 124, colRange: "DT:DY", date: "2026-12-20", prevDate: "2026-12-19", label: "20/12/2026 (DT:DY — trùng ngày)", isDuplicateDate: true },
      { startCol: 130, colRange: "DZ:EE", date: "2026-12-20", prevDate: "2026-12-19", label: "20/12/2026 (DZ:EE — trùng ngày)", isDuplicateDate: true },
      { startCol: 166, colRange: "FJ:FO", date: "2026-12-26", prevDate: "2026-12-25", label: "26/12/2026 (FJ:FO)", isDuplicateDate: false },
      { startCol: 172, colRange: "FP:FU", date: "2026-12-27", prevDate: "2026-12-26", label: "27/12/2026 (FP:FU)", isDuplicateDate: false },
    ],
    defaultPrevBlockCol: 172,
    masterItemCount: 142,
    trailingNoteColumns: ["GB: GHI CHÚ SỬA / ĐỐI CHIẾU"],
  }),

  runReconciliation: async (
    req: ReconciliationRequest,
  ): Promise<ReconciliationResult> => {
    const rows = baseSampleRows().map((r) => {
      const ov = req.overrides[r.itemId];
      if (!ov) return r;
      const next = { ...r };
      const overriddenFields: string[] = [];
      if (ov.prevStock != null) {
        next.prevStockFinal = ov.prevStock;
        if (Math.abs(ov.prevStock - r.prevStockRaw) > 1e-6) overriddenFields.push("prevStock");
      }
      if (ov.nhap != null) {
        next.nhapFinal = ov.nhap;
        if (Math.abs(ov.nhap - r.nhapRaw) > 1e-6) overriddenFields.push("nhap");
      }
      if (ov.ban != null) {
        next.banFinal = ov.ban;
        if (Math.abs(ov.ban - r.banRaw) > 1e-6) overriddenFields.push("ban");
      }
      if (ov.xuatHuy != null) {
        next.xuatHuyFinal = ov.xuatHuy;
        if (Math.abs(ov.xuatHuy - r.xuatHuyRaw) > 1e-6) overriddenFields.push("xuatHuy");
      }
      if (ov.closingStock != null) {
        next.closingFinal = ov.closingStock;
        if (Math.abs(ov.closingStock - r.closingRaw) > 1e-6) overriddenFields.push("closingStock");
      }
      next.overriddenFields = overriddenFields;
      next.overrideReason = ov.reason ?? null;
      next.diff =
        Math.round(
          (next.prevStockFinal +
            next.nhapFinal -
            next.banFinal -
            next.xuatHuyFinal -
            next.closingFinal) *
            1e6,
        ) / 1e6;
      return next;
    });
    for (const add of req.addedMasterItems) {
      if (!rows.some((r) => r.itemId === add.itemId)) {
        rows.push({
          itemId: add.itemId,
          itemName: add.itemName,
          unitId: add.unitId || "CAI",
          productGroup: add.productGroup ?? "ROLL",
          excelRowIndex: null,
          isNewMasterItem: true,
          prevStockRaw: 0,
          prevStockFinal: 0,
          nhapRaw: 5,
          nhapFinal: 5,
          banRaw: 0,
          banFinal: 0,
          xuatHuyRaw: 0,
          xuatHuyFinal: 0,
          xuatHuyTotalRaw: 0,
          xuatHuyKitchenRaw: 0,
          kitchenLossBreakdown: [],
          closingRaw: 5,
          closingFinal: 5,
          diff: 0,
          hasZeroPriceRows: false,
          salesLineCount: 0,
          unitPrice: null,
          aliasBreakdown: [],
          overriddenFields: [],
          overrideReason: null,
        });
      }
    }

    const rowCodes = new Set(rows.map((r) => r.itemId.toUpperCase()));
    const isExcludedMock = (code: string, name: string): boolean => {
      const codeU = code.trim().toUpperCase();
      const nameU = name.trim().toUpperCase();
      return mockExclusions.some((rule) => {
        if (!rule.isActive) return false;
        const patU = rule.pattern.trim().toUpperCase();
        if (!patU) return false;
        if (rule.ruleType === "CODE_EXACT") return codeU === patU;
        if (rule.ruleType === "CODE_PREFIX") return codeU.startsWith(patU);
        if (rule.ruleType === "NAME_CONTAINS") return nameU.includes(patU);
        return false;
      });
    };
    const isAliasedMock = (code: string): boolean => {
      const codeU = code.trim().toUpperCase();
      return mockAliases.some(
        (a) => a.sourceCode.trim().toUpperCase() === codeU,
      );
    };

    const warnings: ValidationWarning[] = [
      {
        id: "V1-BOM-1",
        kind: "BOM_ANOMALY",
        severity: "ERROR",
        itemId: "VN102416",
        itemName: "RED BEAN MOCHI MATCHA CREAM PASTRY",
        source: "XUAT",
        message:
          "Phát hiện lỗi định lượng xuất kho: mã VN102416 có số lượng bất thường (48.000) ở cột Sản phẩm. Vui lòng kiểm tra và sửa tay Nhập/Tồn nếu cần.",
        quantity: 48000,
        unitId: "CAI",
        masterName: "RED BEAN MOCHI MATCHA CREAM PASTRY",
        fileNameValue: "RED BEAN MOCHI MATCHA CREAM PASTRY",
      },
      {
        id: "V2-1",
        kind: "NAME_CODE_MISMATCH",
        severity: "WARN",
        itemId: "VN102416",
        itemName: "RED BEAN MOCHI MATCHA CREAM PASTRY",
        source: "NHAP",
        message:
          "Tên hàng trong file khác tên chuẩn trong Master (nghi ngờ tráo mã VN102416 ↔ VN102417).",
        masterName: "RED BEAN MOCHI MATCHA CREAM PASTRY",
        fileNameValue: "PISTACHIO MATCHA CREAM TART",
        similarity: 0.34,
      },
    ];

    // Emit V1-DEC only if row has a non-integer final quantity (or VN101346 sample raw decimal if not overridden)
    const vn101346 = rows.find((r) => r.itemId === "VN101346");
    if (vn101346 && !vn101346.overriddenFields.includes("nhap")) {
      warnings.push({
        id: "V1-DEC-1",
        kind: "DECIMAL_QUANTITY",
        severity: "WARN",
        itemId: "VN101346",
        itemName: "FRESH CREAM CASTELLA CAKE",
        source: "NHAP",
        message:
          "Số lượng lẻ (0.5) ở nguồn Nhập kho — nghi ngờ lỗi định lượng hoặc nhập sai chi tiết.",
        quantity: 0.5,
        unitId: "CAI",
      });
    }

    // Dynamic V3-A (unmapped alias suggestion that clears on Alias link / Add Master / Exclude)
    if (
      !rowCodes.has("VN102456") &&
      !isAliasedMock("VN102456") &&
      !isExcludedMock("VN102456", "XMAS CREAMCHEESE MOCHI BALL (2PCS)")
    ) {
      warnings.push({
        id: "V3-A-1",
        kind: "ALIAS_SUGGESTION",
        severity: "INFO",
        itemId: "VN102456",
        itemName: "XMAS CREAMCHEESE MOCHI BALL (2PCS)",
        source: "SALES",
        message:
          "Mã VN102456 (XMAS CREAMCHEESE MOCHI BALL (2PCS)) từ Bán hàng trùng tên 89% với mã VN101991 (CREAM CHEESE MOCHI BALL (2 PCS)) trong danh mục.",
        quantity: 16,
        unitId: "BICH",
        suggestedMasterCode: "VN101991",
        suggestedMasterName: "CREAM CHEESE MOCHI BALL (2 PCS)",
        similarity: 0.89,
      });
    }

    // Dynamic V3-B (new SKU that clears on Add Master / Alias link / Exclude)
    if (
      !rowCodes.has("VN102476") &&
      !isAliasedMock("VN102476") &&
      !isExcludedMock("VN102476", "MINI CHOCO BANANA ROLL CAKE")
    ) {
      warnings.push({
        id: "V3-B-1",
        kind: "NEW_PRODUCT_SKU",
        severity: "WARN",
        itemId: "VN102476",
        itemName: "MINI CHOCO BANANA ROLL CAKE",
        source: "KIEMKE",
        message:
          "Phát hiện mã bánh mới VN102476 (MINI CHOCO BANANA ROLL CAKE, SL = 5) từ Kiểm kê chưa có trong Master List.",
        quantity: 5,
        unitId: "CAI",
      });
    }

    // Dynamic V4 symmetric pair suggestions matching real Rust scoring
    const posRows = rows.filter((r) => r.diff > 1e-6);
    const negRows = rows.filter((r) => r.diff < -1e-6);
    const allPairs: MiskeyPairSuggestion[] = [];
    for (const p of posRows) {
      for (const n of negRows) {
        const sameGroup =
          p.productGroup !== "" &&
          p.productGroup === n.productGroup &&
          p.productGroup !== "OTHER";
        const exactOffset = Math.abs(p.diff + n.diff) < 1e-6;
        if (!exactOffset && !sameGroup) continue;
        const samePrice =
          p.unitPrice != null &&
          n.unitPrice != null &&
          p.unitPrice > 0 &&
          Math.abs(p.unitPrice - n.unitPrice) < 1;
        let score = exactOffset ? 40 : 10;
        const hints: string[] = [];
        if (exactOffset) hints.push(`lệch đối xứng +${p.diff}/${n.diff}`);
        if (sameGroup) {
          score += 50;
          hints.push(`cùng nhóm ${p.productGroup}`);
        }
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
    const pairSuggestions: MiskeyPairSuggestion[] = [];
    for (const pair of allPairs) {
      if (usedPos.has(pair.posItemId) || usedNeg.has(pair.negItemId)) continue;
      usedPos.add(pair.posItemId);
      usedNeg.add(pair.negItemId);
      pairSuggestions.push(pair);
    }

    const excludedBonus =
      (isExcludedMock("VN102456", "XMAS CREAMCHEESE MOCHI BALL (2PCS)") ? 1 : 0) +
      (isExcludedMock("VN102476", "MINI CHOCO BANANA ROLL CAKE") ? 1 : 0);

    const matched = rows.filter((r) => Math.abs(r.diff) < 1e-6).length;
    const missing = rows.filter((r) => r.diff > 1e-6).length;
    const surplus = rows.filter((r) => r.diff < -1e-6).length;
    const overridden = rows.filter((r) => r.overriddenFields.length > 0).length;

    return {
      reconcileDate: req.reconcileDate,
      sourceMode: req.sourceMode,
      rows,
      summary: {
        totalItems: rows.length,
        matchedCount: matched,
        discrepancyCount: missing + surplus,
        missingCount: missing,
        surplusCount: surplus,
        overriddenCount: overridden,
        warningCount: warnings.length,
        excludedCount: 74 + excludedBonus,
        prevSourceDate: "2026-12-27",
        dateGapWarning:
          req.sourceMode === "sqlite"
            ? "Chế độ preview trình duyệt đang hiển thị dữ liệu mẫu 28/12 (Tồn trước lấy từ phiên 27/12)."
            : null,
      },
      warnings,
      pairSuggestions,
      excludedItems: [],
    };
  },

  saveDraft: async (draft: DraftPayload) => {
    mockDraft = draft;
  },

  loadLatestDraft: async () => mockDraft,

  finalizeAndExport: async (
    req: FinalizeExportRequest,
  ): Promise<ExportResult> => {
    const id = Date.now();
    const matched = req.rows.filter((r) => Math.abs(r.diff) < 1e-6).length;
    mockSessions = [
      {
        summary: {
          id,
          reconcileDate: req.reconcileDate,
          storeName: req.storeName,
          sourceMode: req.sourceMode,
          sourceWorkbookPath: req.sourceWorkbookPath,
          sourceSheetName: req.sourceSheetName,
          outputExcelPath: req.exportOptions.outputPath,
          totalItems: req.rows.length,
          matchedCount: matched,
          discrepancyCount: req.rows.length - matched,
          status: "FINALIZED",
          createdAt: new Date().toISOString(),
        },
        lines: req.rows,
        discrepancyLogs: req.discrepancyLogs.map((l, idx) => ({
          id: idx + 1,
          sessionId: id,
          reconcileDate: req.reconcileDate,
          itemId: l.itemId,
          itemName: l.itemName,
          diffQty: l.diffQty,
          reasonType: l.reasonType,
          pairedItemId: l.pairedItemId,
          note: l.note,
          resolutionStatus: l.resolutionStatus ?? "chưa xử lý",
          createdAt: new Date().toISOString(),
        })),
        isLatestFinalized: true,
      },
      ...mockSessions.map((s) => ({ ...s, isLatestFinalized: false })),
    ];
    mockDraft = null;
    const recMonth = Number(req.reconcileDate.split("-")[1]);
    const sheetCandidate = req.exportOptions.sourceSheetName;
    const sheetMonth = (() => {
      if (!sheetCandidate) return null;
      const up = sheetCandidate.trim().toUpperCase();
      if (!up.startsWith("THÁNG") && !up.startsWith("THANG")) return null;
      const m = Number(up.replace(/\D/g, ""));
      return m >= 1 && m <= 12 ? m : null;
    })();
    const resolvedSheetName =
      req.exportOptions.mode === "modeAAppend"
        ? sheetCandidate && (sheetMonth == null || sheetMonth === recMonth)
          ? sheetCandidate
          : `THÁNG ${recMonth || 12}`
        : `ĐỐI CHIẾU ${req.reconcileDate}`;

    return {
      sessionId: id,
      outputPath: req.exportOptions.outputPath,
      sheetName: resolvedSheetName,
      writtenColRange: req.exportOptions.mode === "modeAAppend" ? "FV:GA" : "D:I",
      noteRowsWritten: req.exportOptions.writeNoteLech ? req.discrepancyLogs.length : 0,
      newMasterRowsAdded: req.rows.filter((r) => r.isNewMasterItem).length,
      warnings: ["(Chế độ xem trước trình duyệt — chưa ghi file thật ra ổ cứng)"],
    };
  },

  listMasterItems: async () => [...mockMasterItems],
  upsertMasterItem: async (item: MasterItem) => {
    const code = item.itemId.trim().toUpperCase();
    const saved = { ...item, itemId: code, id: item.id ?? Date.now() };
    const idx = mockMasterItems.findIndex((m) => m.itemId.toUpperCase() === code);
    if (idx >= 0) mockMasterItems[idx] = saved;
    else mockMasterItems = [...mockMasterItems, saved];
    return saved;
  },
  deleteMasterItem: async (itemId: string) => {
    const code = itemId.trim().toUpperCase();
    mockMasterItems = mockMasterItems.filter((m) => m.itemId.toUpperCase() !== code);
    mockAliases = mockAliases.filter((a) => a.targetItemId.toUpperCase() !== code);
  },
  syncMasterFromWorkbook: async () => mockMasterItems.length,

  listSkuAliases: async () => [...mockAliases],
  upsertSkuAlias: async (alias: SkuAlias) => {
    const src = alias.sourceCode.trim().toUpperCase();
    const tgt = alias.targetItemId.trim().toUpperCase();
    if (!src || !tgt) {
      throw new Error("Mã nguồn và mã đích Alias không được để trống.");
    }
    if (src === tgt) {
      throw new Error(`Mã Alias '${src}' không thể tự ánh xạ vào chính nó.`);
    }
    const saved = {
      ...alias,
      sourceCode: src,
      targetItemId: tgt,
      id: alias.id ?? Date.now(),
    };
    const idx = mockAliases.findIndex((a) => a.sourceCode.toUpperCase() === src);
    if (idx >= 0) mockAliases[idx] = saved;
    else mockAliases = [...mockAliases, saved];
    return saved;
  },
  deleteSkuAlias: async (sourceCode: string) => {
    const code = sourceCode.trim().toUpperCase();
    mockAliases = mockAliases.filter((a) => a.sourceCode.toUpperCase() !== code);
  },

  listExclusionRules: async () => [...mockExclusions],
  upsertExclusionRule: async (rule: ExclusionRule) => {
    const pattern = rule.pattern.trim();
    if (!pattern) {
      throw new Error("Giá trị mẫu của quy tắc loại trừ không được để trống.");
    }
    const existingById =
      rule.id != null ? mockExclusions.findIndex((r) => r.id === rule.id) : -1;
    if (existingById >= 0) {
      const saved = { ...rule, pattern };
      mockExclusions[existingById] = saved;
      return saved;
    }
    const existingByKey = mockExclusions.findIndex(
      (r) =>
        r.ruleType === rule.ruleType &&
        r.pattern.trim().toUpperCase() === pattern.toUpperCase(),
    );
    if (existingByKey >= 0) {
      const saved = { ...mockExclusions[existingByKey], isActive: rule.isActive };
      mockExclusions[existingByKey] = saved;
      return saved;
    }
    const saved = { ...rule, pattern, id: Date.now() };
    mockExclusions = [...mockExclusions, saved];
    return saved;
  },
  bulkUpsertExclusionRules: async (rules: ExclusionRule[]) => {
    let count = 0;
    for (const r of rules) {
      if (!r.pattern.trim()) continue;
      await devPreviewMock.upsertExclusionRule(r);
      count += 1;
    }
    return count;
  },
  deleteExclusionRule: async (id: number) => {
    mockExclusions = mockExclusions.filter((r) => r.id !== id);
  },

  listSessions: async (): Promise<SessionSummary[]> =>
    mockSessions.map((s) => s.summary),
  getSessionDetail: async (sessionId: number): Promise<SessionDetail> => {
    const found = mockSessions.find((s) => s.summary.id === sessionId);
    if (!found) throw new Error("Không tìm thấy phiên đối chiếu.");
    return found;
  },
  reopenSessionAsDraft: async (reconcileDate: string): Promise<DraftPayload> => {
    const found = mockSessions.find((s) => s.summary.reconcileDate === reconcileDate);
    if (!found) throw new Error("Không tìm thấy phiên để mở lại.");
    return {
      reconcileDate,
      storeName: found.summary.storeName,
      sourceMode: found.summary.sourceMode,
      masterWorkbookPath: found.summary.sourceWorkbookPath,
      masterSheetName: found.summary.sourceSheetName,
      nhapPaths: [SAMPLE_DEMO_PATHS[1]],
      salesPath: SAMPLE_DEMO_PATHS[2],
      xuatPaths: [SAMPLE_DEMO_PATHS[3]],
      kitchenLossPaths: [],
      kiemkePath: SAMPLE_DEMO_PATHS[4],
      overrides: {},
      discrepancyNotes: {},
      addedMasterItems: [],
      result: {
        reconcileDate,
        sourceMode: found.summary.sourceMode,
        rows: found.lines,
        summary: {
          totalItems: found.lines.length,
          matchedCount: found.lines.filter((r) => Math.abs(r.diff) < 1e-6).length,
          discrepancyCount: found.lines.filter((r) => Math.abs(r.diff) >= 1e-6).length,
          missingCount: found.lines.filter((r) => r.diff > 1e-6).length,
          surplusCount: found.lines.filter((r) => r.diff < -1e-6).length,
          overriddenCount: found.lines.filter((r) => r.overriddenFields.length > 0).length,
          warningCount: 0,
          excludedCount: 0,
        },
        warnings: [],
        pairSuggestions: [],
        excludedItems: [],
      },
    };
  },
  reexportSession: async (sessionId: number, outputPath: string): Promise<ExportResult> => ({
    sessionId,
    outputPath,
    sheetName: "ĐỐI CHIẾU SẠCH",
    writtenColRange: "D:I",
    noteRowsWritten: 1,
    newMasterRowsAdded: 0,
    warnings: [],
  }),
  previewRolloverMonth: async (
    _path: string,
    sourceSheetName?: string | null,
    targetMonth?: number | null,
    targetYear?: number | null,
  ) => {
    const tm = targetMonth ?? 1;
    const ty = targetYear ?? 2027;
    return {
      sourceSheetName: sourceSheetName ?? "THÁNG 12",
      sourceMonth: 12,
      sourceYear: 2026,
      targetMonth: tm,
      targetYear: ty,
      targetSheetName: `THÁNG ${tm}`,
      targetNoteSheetName: `NOTE LỆCH THÁNG ${tm}`,
      targetKitchenSheetName: `HỦY BÁNH BẾP T${tm}`,
      closingSourceDate: "2026-12-31",
      skuCount: 142,
      alreadyExists: false,
      existingSheets: [],
    };
  },
  rolloverMonthWorkbook: async (req: {
    outputPath: string;
    targetMonth: number;
  }) => ({
    outputPath: req.outputPath,
    targetSheetName: `THÁNG ${req.targetMonth}`,
    targetNoteSheetName: `NOTE LỆCH THÁNG ${req.targetMonth}`,
    targetKitchenSheetName: `HỦY BÁNH BẾP T${req.targetMonth}`,
    skuCount: 142,
    closingSourceDate: "2026-12-31",
  }),
  revealInExplorer: async () => undefined,
};
