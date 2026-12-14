import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { api } from '@/lib/api';
import { money as fmtMoney, todayISO } from '@/lib/format';
import type { Account, Category, Currency, CycleListItem, CycleSummary, Rule, Settings } from '@/types';

/** Slow-changing reference data used across views. */
export const useReferenceStore = defineStore('reference', () => {
  const settings = ref<Settings | null>(null);
  const currencies = ref<Currency[]>([]);
  const accounts = ref<Account[]>([]);
  const categories = ref<Category[]>([]);
  const rules = ref<Rule[]>([]);
  const cycles = ref<CycleListItem[]>([]);
  /** Current cycle summary (budgets, pace, safe-to-spend). */
  const summary = ref<CycleSummary | null>(null);
  const loaded = ref(false);

  const currencyMap = computed(() => new Map(currencies.value.map((c) => [c.code, c])));
  const activeAccounts = computed(() => accounts.value.filter((a) => !a.archived));
  const expenseCategories = computed(() => categories.value.filter((c) => c.kind === 'expense'));
  const incomeCategories = computed(() => categories.value.filter((c) => c.kind === 'income'));
  const base = computed(() => settings.value?.base_currency ?? 'USD');
  /** The other currency people think in (e.g. KHR when base is USD). */
  const secondary = computed(() => currencies.value.find((c) => c.code !== base.value)?.code ?? null);
  const currentCycle = computed(() => {
    const t = todayISO();
    return cycles.value.find((c) => c.start_date <= t) ?? null;
  });

  async function load() {
    const [s, c, a, cat, r, cy, sm] = await Promise.all([
      api.get<Settings>('/settings'),
      api.get<Currency[]>('/currencies'),
      api.get<Account[]>('/accounts'),
      api.get<Category[]>('/categories'),
      api.get<Rule[]>('/rules'),
      api.get<CycleListItem[]>('/cycles'),
      api.get<CycleSummary | null>('/cycles/current'),
    ]);
    summary.value = sm;
    settings.value = s;
    currencies.value = c;
    accounts.value = a;
    categories.value = cat;
    rules.value = r;
    cycles.value = cy;
    loaded.value = true;
  }

  async function reloadAccounts() {
    accounts.value = await api.get<Account[]>('/accounts');
  }
  async function reloadCycles() {
    [cycles.value, summary.value] = await Promise.all([
      api.get<CycleListItem[]>('/cycles'),
      api.get<CycleSummary | null>('/cycles/current'),
    ]);
  }
  async function reloadSettings() {
    settings.value = await api.get<Settings>('/settings');
  }

  /** Client-side conversion at the current rates, rounded to the target currency's decimals. */
  function convert(amount: number, from: string, to: string) {
    const f = currencyMap.value.get(from);
    const t = currencyMap.value.get(to);
    if (!f || !t || from === to) return amount;
    const factor = 10 ** t.decimals;
    return Math.round((amount / f.per_base) * t.per_base * factor) / factor;
  }

  /** "1 USD = 4,100 ៛" for the given (or secondary) currency. */
  function rateLabel(code = secondary.value) {
    const c = code ? currencyMap.value.get(code) : undefined;
    if (!c) return null;
    return `1 ${base.value} = ${fmtMoney(c.per_base, c.code, currencyMap.value)}`;
  }

  const money = (amount: number, code: string, opts?: { sign?: boolean }) => fmtMoney(amount, code, currencyMap.value, opts);
  const account = (id: number | null | undefined) => accounts.value.find((a) => a.id === id);

  return {
    settings, currencies, accounts, categories, rules, cycles, summary, loaded,
    currencyMap, activeAccounts, expenseCategories, incomeCategories, base, secondary, currentCycle,
    load, reloadAccounts, reloadCycles, reloadSettings, convert, rateLabel, money, account,
  };
});
