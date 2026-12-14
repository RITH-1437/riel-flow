import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { api } from '@/lib/api';
import { money as fmtMoney } from '@/lib/format';
import type { Account, Category, Currency, Rule, Settings } from '@/types';

/** Slow-changing reference data used across views. */
export const useReferenceStore = defineStore('reference', () => {
  const settings = ref<Settings | null>(null);
  const currencies = ref<Currency[]>([]);
  const accounts = ref<Account[]>([]);
  const categories = ref<Category[]>([]);
  const rules = ref<Rule[]>([]);
  const loaded = ref(false);

  const currencyMap = computed(() => new Map(currencies.value.map((c) => [c.code, c])));
  const activeAccounts = computed(() => accounts.value.filter((a) => !a.archived));
  const expenseCategories = computed(() => categories.value.filter((c) => c.kind === 'expense'));
  const incomeCategories = computed(() => categories.value.filter((c) => c.kind === 'income'));
  const base = computed(() => settings.value?.base_currency ?? 'USD');

  async function load() {
    const [s, c, a, cat, r] = await Promise.all([
      api.get<Settings>('/settings'),
      api.get<Currency[]>('/currencies'),
      api.get<Account[]>('/accounts'),
      api.get<Category[]>('/categories'),
      api.get<Rule[]>('/rules'),
    ]);
    settings.value = s;
    currencies.value = c;
    accounts.value = a;
    categories.value = cat;
    rules.value = r;
    loaded.value = true;
  }

  async function reloadAccounts() {
    accounts.value = await api.get<Account[]>('/accounts');
  }

  const money = (amount: number, code: string, opts?: { sign?: boolean }) => fmtMoney(amount, code, currencyMap.value, opts);
  const account = (id: number | null | undefined) => accounts.value.find((a) => a.id === id);

  return {
    settings, currencies, accounts, categories, rules, loaded,
    currencyMap, activeAccounts, expenseCategories, incomeCategories, base,
    load, reloadAccounts, money, account,
  };
});
