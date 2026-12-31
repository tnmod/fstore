import { create } from "zustand";

import { api } from "@/lib/tauri";
import { extractErrorMessage } from "@/lib/format";
import type { ExclusionRule, MasterItem, SkuAlias } from "@/types/fstore";

interface ConfigState {
  masterItems: MasterItem[];
  aliases: SkuAlias[];
  exclusionRules: ExclusionRule[];
  isLoading: boolean;
  error: string | null;

  loadAll: () => Promise<void>;
  upsertMasterItem: (item: MasterItem) => Promise<MasterItem>;
  deleteMasterItem: (itemId: string) => Promise<void>;
  syncMasterFromWorkbook: (path: string, sheetName?: string | null) => Promise<number>;

  upsertAlias: (alias: SkuAlias) => Promise<SkuAlias>;
  deleteAlias: (sourceCode: string) => Promise<void>;

  upsertRule: (rule: ExclusionRule) => Promise<ExclusionRule>;
  bulkUpsertRules: (rules: ExclusionRule[]) => Promise<number>;
  deleteRule: (id: number) => Promise<void>;
}

export const useConfigStore = create<ConfigState>((set, get) => ({
  masterItems: [],
  aliases: [],
  exclusionRules: [],
  isLoading: false,
  error: null,

  loadAll: async () => {
    set({ isLoading: true, error: null });
    try {
      const [masterItems, aliases, exclusionRules] = await Promise.all([
        api.listMasterItems(false),
        api.listSkuAliases(),
        api.listExclusionRules(false),
      ]);
      set({ masterItems, aliases, exclusionRules, isLoading: false });
    } catch (err) {
      set({ error: extractErrorMessage(err), isLoading: false });
    }
  },

  upsertMasterItem: async (item) => {
    const saved = await api.upsertMasterItem(item);
    const masterItems = await api.listMasterItems(false);
    set({ masterItems });
    return saved;
  },

  deleteMasterItem: async (itemId) => {
    await api.deleteMasterItem(itemId);
    const [masterItems, aliases] = await Promise.all([
      api.listMasterItems(false),
      api.listSkuAliases(),
    ]);
    set({ masterItems, aliases });
  },

  syncMasterFromWorkbook: async (path, sheetName) => {
    const count = await api.syncMasterFromWorkbook(path, sheetName);
    await get().loadAll();
    return count;
  },

  upsertAlias: async (alias) => {
    const saved = await api.upsertSkuAlias(alias);
    const aliases = await api.listSkuAliases();
    set({ aliases });
    return saved;
  },

  deleteAlias: async (sourceCode) => {
    await api.deleteSkuAlias(sourceCode);
    const aliases = await api.listSkuAliases();
    set({ aliases });
  },

  upsertRule: async (rule) => {
    const saved = await api.upsertExclusionRule(rule);
    const exclusionRules = await api.listExclusionRules(false);
    set({ exclusionRules });
    return saved;
  },

  bulkUpsertRules: async (rules) => {
    const count = await api.bulkUpsertExclusionRules(rules);
    const exclusionRules = await api.listExclusionRules(false);
    set({ exclusionRules });
    return count;
  },

  deleteRule: async (id) => {
    await api.deleteExclusionRule(id);
    const exclusionRules = await api.listExclusionRules(false);
    set({ exclusionRules });
  },
}));
