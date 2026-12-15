<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppIcon from '@/components/AppIcon.vue';
import BaseModal from '@/components/BaseModal.vue';
import EmptyState from '@/components/EmptyState.vue';
import SkeletonBlock from '@/components/SkeletonBlock.vue';
import { api } from '@/lib/api';
import { longDate, shortDate, todayISO } from '@/lib/format';
import { useReferenceStore } from '@/stores/reference';
import { useUiStore } from '@/stores/ui';
import type { CycleListItem, Rule, SplitPlan } from '@/types';

const ref$ = useReferenceStore();
const ui = useUiStore();
const route = useRoute();
const router = useRouter();

// ------------------------------------------------------------ simulator
const pay = reactive({
  amount: String(ref$.settings?.default_salary_amount || ''),
  account_id: ref$.settings?.default_income_account_id ?? ref$.activeAccounts[0]?.id ?? null,
  date: todayISO(),
  note: '',
});
const plan = ref<SplitPlan | null>(null);
const previewing = ref(false);
const confirming = ref(false);
const running = ref(false);
// "Record payday" links (?payday=1) open the confirm step — also when this page is already open.
// The flag is then dropped from the URL so a refresh can't reopen it and record a duplicate payday.
watch(
  () => route.query.payday,
  (v) => {
    if (v !== '1') return;
    confirming.value = true;
    const { payday: _, ...rest } = route.query;
    router.replace({ query: rest });
  },
  { immediate: true },
);
// Getting-started checklist: visiting this page counts as reviewing the split.
localStorage.setItem('sf:ob:rules', '1');

async function preview() {
  if (!(Number(pay.amount) > 0) || !pay.account_id) return (plan.value = null);
  previewing.value = true;
  try {
    plan.value = await api.post<SplitPlan>('/payday/preview', { amount: Number(pay.amount), account_id: pay.account_id });
  } catch (e) {
    plan.value = null;
    ui.fail(e);
  } finally {
    previewing.value = false;
  }
}
let t: ReturnType<typeof setTimeout>;
watch(
  () => [pay.amount, pay.account_id, ref$.rules],
  () => {
    clearTimeout(t);
    t = setTimeout(preview, 200);
  },
  { immediate: true, deep: true },
);

const incomeAccount = computed(() => ref$.account(pay.account_id));
const lineFor = (r: Rule) => plan.value?.lines.find((l) => l.rule_id === r.id);
const allocatedPct = computed(() => (plan.value && plan.value.amount ? (plan.value.amount - plan.value.unallocated) / plan.value.amount : 0));
const percentTotal = computed(() => ref$.rules.filter((r) => r.active && r.method === 'percent').reduce((s, r) => s + r.value, 0));
const segments = computed(() =>
  (plan.value?.lines ?? []).map((l) => ({
    key: l.rule_id,
    name: l.rule_name,
    width: plan.value!.amount ? (l.amount / plan.value!.amount) * 100 : 0,
    color: ref$.account(l.account_id)?.color ?? '#94a3b8',
  })),
);
const transfers = computed(() => plan.value?.lines.filter((l) => !l.stays_in_income_account).length ?? 0);
const secondaryOf = (code: string) => (code === ref$.base ? ref$.secondary : ref$.base);

async function runPayday() {
  running.value = true;
  try {
    await api.post('/payday', { amount: Number(pay.amount), account_id: pay.account_id, date: pay.date, note: pay.note || undefined });
    ui.toast(`Payday recorded · ${transfers.value} transfers posted`);
    confirming.value = false;
    ui.changed();
    await Promise.all([ref$.reloadCycles(), ref$.reloadAccounts()]);
  } catch (e) {
    ui.fail(e);
  } finally {
    running.value = false;
  }
}

// ------------------------------------------------------------ rules
interface RuleForm {
  id?: number;
  name: string;
  method: 'fixed' | 'percent';
  value: string;
  currency: string;
  target_account_id: number | null;
  active: boolean;
}
const form = ref<RuleForm | null>(null);
/** Inline validation shows once Save was tapped. */
const ruleTried = ref(false);
const ruleErrors = computed(() => {
  const f = form.value;
  if (!f) return { name: null, value: null };
  const v = Number(f.value);
  return {
    name: f.name.trim() ? null : 'Give this rule a name, e.g. Rent',
    value:
      f.method === 'percent'
        ? f.value === '' || !(v >= 0 && v <= 100) ? 'Percent must be between 0 and 100' : null
        : f.value === '' || !(v >= 0) ? 'Enter an amount of 0 or more' : null,
  };
});

function editRule(r?: Rule) {
  ruleTried.value = false;
  form.value = r
    ? { id: r.id, name: r.name, method: r.method, value: String(r.value), currency: r.currency ?? r.account_currency, target_account_id: r.target_account_id, active: !!r.active }
    : { name: '', method: 'percent', value: '', currency: ref$.base, target_account_id: ref$.activeAccounts[0]?.id ?? null, active: true };
}
async function reloadRules() {
  ref$.rules = await api.get<Rule[]>('/rules');
}
async function saveRule() {
  ruleTried.value = true;
  if (ruleErrors.value.name || ruleErrors.value.value) return;
  const f = form.value!;
  const body = { name: f.name, method: f.method, value: Number(f.value), currency: f.method === 'fixed' ? f.currency : null, target_account_id: f.target_account_id, active: f.active };
  try {
    if (f.id) await api.put(`/rules/${f.id}`, body);
    else await api.post('/rules', body);
    await reloadRules();
    ui.toast(f.id ? 'Rule updated' : 'Rule added');
    form.value = null;
  } catch (e) {
    ui.fail(e);
  }
}
async function deleteRule(r: Rule) {
  form.value = null;
  try {
    await api.del(`/rules/${r.id}`);
    await reloadRules();
    ui.toast(`Rule "${r.name}" deleted`, 'ok', {
      label: 'Undo',
      run: async () => {
        await api.post('/rules', { name: r.name, method: r.method, value: r.value, currency: r.currency, target_account_id: r.target_account_id, sort_order: r.sort_order, active: !!r.active });
        await reloadRules();
      },
    });
  } catch (e) {
    ui.fail(e);
  }
}
async function toggle(r: Rule) {
  r.active = r.active ? 0 : 1; // optimistic
  try {
    await api.put(`/rules/${r.id}`, { active: !!r.active });
    await reloadRules();
  } catch (e) {
    r.active = r.active ? 0 : 1;
    ui.fail(e);
  }
}
async function move(i: number, dir: -1 | 1) {
  const ids = ref$.rules.map((r) => r.id);
  const j = i + dir;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  const prev = ref$.rules;
  ref$.rules = ids.map((id) => prev.find((r) => r.id === id)!); // optimistic
  try {
    ref$.rules = await api.put<Rule[]>('/rules/order', { ids });
  } catch (e) {
    ref$.rules = prev;
    ui.fail(e);
  }
}
const describe = (r: Rule) => (r.method === 'percent' ? `${r.value}%` : ref$.money(r.value, r.currency ?? r.account_currency));

// ------------------------------------------------------------ cycles
const cyclesLoaded = ref(false);
ref$.reloadCycles().finally(() => (cyclesLoaded.value = true));
const deletingCycle = ref<CycleListItem | null>(null);
async function deleteCycle() {
  const c = deletingCycle.value!;
  deletingCycle.value = null;
  try {
    await api.del(`/cycles/${c.id}`);
    ui.toast('Payday deleted');
    ui.changed();
    await Promise.all([ref$.reloadCycles(), ref$.reloadAccounts()]);
  } catch (e) {
    ui.fail(e);
  }
}
function cycleRate(c: CycleListItem) {
  const code = ref$.secondary;
  const r = code ? c.rates?.per_base[code] : undefined;
  return r && code ? `${ref$.money(r, code)}` : '—';
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-[22px] font-bold tracking-tight">Payday</h1>
        <p class="mt-0.5 text-[13px] text-muted">Decide how each salary is split into your wallets, then record it when it arrives.</p>
      </div>
    </div>

    <!-- first-time explainer -->
    <section v-if="cyclesLoaded && !ref$.cycles.length" class="card card-pad">
      <p class="section-title">How payday works</p>
      <ol class="mt-2 grid gap-2 text-[13px] text-ink-2 sm:grid-cols-3">
        <li class="flex items-start gap-2"><span class="num flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-bold text-white">1</span>Enter your salary</li>
        <li class="flex items-start gap-2"><span class="num flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-bold text-white">2</span>Check the split below</li>
        <li class="flex items-start gap-2"><span class="num flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-bold text-white">3</span>Tap Record payday when the money arrives</li>
      </ol>
    </section>

    <!-- simulator -->
    <section class="card">
      <div class="card-pad grid grid-cols-1 gap-4 border-b border-line md:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_auto] md:items-end">
        <div>
          <label class="label" for="sim-amount">Try a salary amount</label>
          <div class="flex items-center rounded-xl border border-line-strong px-3.5 focus-within:border-ink focus-within:ring-3 focus-within:ring-ink/8">
            <input id="sim-amount" v-model="pay.amount" class="num h-12 w-full min-w-0 bg-transparent text-[22px] font-semibold outline-none" type="number" inputmode="decimal" min="0" step="any" placeholder="0" />
            <span class="num shrink-0 rounded-md bg-canvas px-2 py-1 text-xs font-semibold text-ink-2">{{ incomeAccount?.currency }}</span>
          </div>
          <p class="hint">Just a preview — nothing is saved until you tap Record payday.</p>
        </div>
        <div>
          <label class="label" for="sim-acct">Paid into</label>
          <select id="sim-acct" v-model="pay.account_id" class="input h-12">
            <option v-for="a in ref$.activeAccounts" :key="a.id" :value="a.id">{{ a.name }} · {{ a.currency }}</option>
          </select>
        </div>
        <button class="btn-accent h-12 px-5" :disabled="!plan" @click="confirming = true"><AppIcon name="check" />Record payday (salary arrived)</button>
      </div>

      <!-- allocation meter -->
      <div class="card-pad border-b border-line">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <p class="flex items-center gap-2 text-[13px] font-semibold">
            <template v-if="plan && plan.unallocated === 0">
              <span class="flex h-5 w-5 items-center justify-center rounded-full bg-good text-white"><AppIcon name="check" :size="12" /></span>
              <span class="num">100%</span> allocated
            </template>
            <template v-else-if="plan">
              <span class="num">{{ Math.round(allocatedPct * 100) }}%</span> allocated
              <span class="num font-medium text-muted">· {{ ref$.money(plan.unallocated, plan.currency) }} unallocated stays in {{ incomeAccount?.name }}</span>
            </template>
            <template v-else><span class="text-muted">Enter a salary to preview the split</span></template>
          </p>
          <p class="num text-xs" :class="percentTotal > 100 ? 'font-semibold text-bad-ink' : 'text-muted'">
            % rules add up to {{ percentTotal }}%<span v-if="percentTotal > 100" class="font-sans"> · Over 100% — lower some % rules.</span>
          </p>
        </div>
        <div class="mt-3 flex h-3 gap-[2px] overflow-hidden rounded-full bg-ink/[0.06]" role="img" :aria-label="`${Math.round(allocatedPct * 100)}% of salary allocated`">
          <div v-for="s in segments" :key="s.key" class="h-full first:rounded-l-full transition-[width] duration-300" :style="{ width: `${s.width}%`, background: s.color }" :title="`${s.name} · ${s.width.toFixed(1)}%`" />
        </div>
        <ul v-if="plan?.warnings.length" class="mt-3 space-y-1">
          <li v-for="w in plan.warnings" :key="w" class="flex items-center gap-1.5 text-xs font-semibold text-warn-ink"><AppIcon name="alert" :size="13" />{{ w }}</li>
        </ul>
      </div>

      <!-- rules with live amounts -->
      <div class="flex items-start justify-between gap-3 px-4 pt-4 sm:items-center sm:px-5">
        <div class="min-w-0">
          <h2 class="section-title">How your salary is split</h2>
          <p class="mt-0.5 text-xs text-muted">Applied top to bottom. A % rule takes a share of your salary; a fixed rule takes a set amount. If money runs out, later rules get less.</p>
        </div>
        <button class="btn-secondary shrink-0" @click="editRule()"><AppIcon name="plus" />Rule</button>
      </div>
      <ul v-if="ref$.rules.length" class="mt-2 divide-y divide-line px-2 pb-2 sm:px-3">
        <li v-for="(r, i) in ref$.rules" :key="r.id" class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 rounded-lg px-1 py-2 sm:gap-x-4 sm:px-2" :class="r.active ? '' : 'opacity-50'">
          <div class="flex flex-col text-muted">
            <button class="btn-icon h-5 w-6 disabled:opacity-25 max-sm:h-11 max-sm:w-11" :disabled="i === 0" :aria-label="`Move ${r.name} up`" @click="move(i, -1)"><AppIcon name="up" :size="12" /></button>
            <button class="btn-icon h-5 w-6 disabled:opacity-25 max-sm:h-11 max-sm:w-11" :disabled="i === ref$.rules.length - 1" :aria-label="`Move ${r.name} down`" @click="move(i, 1)"><AppIcon name="down" :size="12" /></button>
          </div>
          <button class="min-w-0 text-left" @click="editRule(r)">
            <span class="flex items-center gap-2 text-[13px] font-semibold">
              <span class="num w-5 shrink-0 text-xs text-muted">{{ i + 1 }}</span>
              <span class="truncate">{{ r.name }}</span>
            </span>
            <span class="mt-0.5 flex min-w-0 items-center gap-1.5 pl-7 text-xs text-muted">
              <span class="num shrink-0 font-semibold text-ink-2">{{ describe(r) }}</span>
              <AppIcon name="arrowRight" :size="11" class="shrink-0" />
              <span class="dot !h-1.5 !w-1.5" :style="{ background: ref$.account(r.target_account_id)?.color ?? '#94a3b8' }" />
              <span class="truncate">{{ r.account_name }}</span>
            </span>
          </button>
          <div class="flex flex-col items-end gap-1.5 sm:flex-row sm:items-center sm:gap-4">
          <div class="num text-right text-[13px] whitespace-nowrap">
            <template v-if="!r.active"><span class="text-xs text-muted">off</span></template>
            <template v-else-if="previewing && !plan"><SkeletonBlock class="ml-auto h-3.5 w-14" /></template>
            <template v-else-if="lineFor(r)">
              <span class="font-semibold">{{ ref$.money(lineFor(r)!.amount, plan!.currency) }}</span>
              <span v-if="lineFor(r)!.account_currency !== plan!.currency" class="block text-[11px] text-muted max-sm:text-xs">= {{ ref$.money(lineFor(r)!.to_amount, lineFor(r)!.account_currency) }}</span>
              <span v-else-if="secondaryOf(plan!.currency)" class="block text-[11px] text-muted max-sm:text-xs">≈ {{ ref$.money(ref$.convert(lineFor(r)!.amount, plan!.currency, secondaryOf(plan!.currency)!), secondaryOf(plan!.currency)!) }}</span>
            </template>
            <span v-else-if="plan" class="text-xs font-semibold text-warn-ink">no money left</span>
          </div>
          <label class="flex min-h-11 min-w-11 items-center justify-center">
            <span class="sr-only">Active</span>
            <button
              type="button"
              role="switch"
              :aria-checked="!!r.active"
              :aria-label="`${r.name} active`"
              class="hit relative h-5 w-9 rounded-full transition-colors"
              :class="r.active ? 'bg-good' : 'bg-ink/15'"
              @click="toggle(r)"
            >
              <span class="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform" :class="r.active ? 'translate-x-4' : ''" />
            </button>
          </label>
          </div>
        </li>
      </ul>
      <EmptyState
        v-else
        compact
        icon="split"
        title="No rules yet"
        :body="`Without rules, your whole salary stays in ${incomeAccount?.name ?? 'your salary wallet'}. Add one to send money to savings, rent and so on.`"
      >
        <button class="btn-primary" @click="editRule()"><AppIcon name="plus" />Add your first rule</button>
      </EmptyState>
    </section>

    <!-- history -->
    <section class="card">
      <div class="card-pad pb-3">
        <h2 class="section-title">Pay cycle history</h2>
      </div>
      <!-- phones: one card per cycle -->
      <ul class="divide-y divide-line border-t border-line sm:hidden">
        <template v-if="!cyclesLoaded && !ref$.cycles.length">
          <li v-for="i in 3" :key="`msk${i}`" class="space-y-2 px-4 py-3.5"><SkeletonBlock class="h-4 w-40" /><SkeletonBlock class="h-3 w-56" /></li>
        </template>
        <li v-for="c in ref$.cycles" :key="`m${c.id}`" class="flex items-start gap-3 px-4 py-3.5">
          <RouterLink :to="{ name: 'transactions', query: { cycle_id: c.id } }" class="min-w-0 flex-1">
            <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span class="num text-[13px] font-semibold">{{ shortDate(c.start_date) }} – {{ shortDate(c.end_date) }}</span>
              <span v-if="ref$.currentCycle?.id === c.id" class="pill h-5 border-good/30 bg-good/10 text-good-ink">current</span>
            </p>
            <p v-if="c.note" class="mt-0.5 truncate text-xs text-muted">{{ c.note }}</p>
            <dl class="num mt-2 grid grid-cols-3 gap-2 text-xs">
              <div><dt class="text-muted">Salary</dt><dd class="font-semibold">{{ ref$.money(c.salary_amount, c.salary_currency) }}</dd></div>
              <div><dt class="text-muted">Spent</dt><dd>{{ ref$.money(c.spent_base, ref$.base) }}</dd></div>
              <div><dt class="text-muted">Saved</dt><dd class="text-good-ink">{{ ref$.money(c.saved_base, ref$.base) }}</dd></div>
            </dl>
            <p class="num mt-1.5 text-[11px] text-muted max-sm:text-xs">Rate 1 {{ c.rates?.base ?? ref$.base }} = {{ cycleRate(c) }}</p>
          </RouterLink>
          <button class="btn-icon -mr-2 shrink-0 hover:!text-bad-ink" :aria-label="`Delete payday ${longDate(c.start_date)}`" @click="deletingCycle = c"><AppIcon name="trash" :size="16" /></button>
        </li>
      </ul>
      <div class="hidden overflow-x-auto sm:block">
        <table class="w-full min-w-[620px] text-[13px]">
          <thead>
            <tr class="border-y border-line bg-canvas/60 text-left">
              <th class="eyebrow px-5 py-2.5 font-semibold">Period</th>
              <th class="eyebrow px-3 py-2.5 text-right font-semibold">Salary</th>
              <th class="eyebrow px-3 py-2.5 text-right font-semibold">Rate</th>
              <th class="eyebrow px-3 py-2.5 text-right font-semibold">Spent</th>
              <th class="eyebrow px-3 py-2.5 text-right font-semibold">Saved</th>
              <th class="px-5 py-2.5"><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <template v-if="!cyclesLoaded && !ref$.cycles.length">
              <tr v-for="i in 3" :key="`sk${i}`">
                <td v-for="j in 6" :key="j" class="px-5 py-3.5"><SkeletonBlock class="h-3.5" :class="j === 1 ? 'w-36' : 'ml-auto w-14'" /></td>
              </tr>
            </template>
            <tr v-for="c in ref$.cycles" :key="c.id" class="group hover:bg-hover">
              <td class="px-5 py-3">
                <RouterLink :to="{ name: 'transactions', query: { cycle_id: c.id } }" class="num font-semibold hover:underline">
                  {{ shortDate(c.start_date) }} – {{ shortDate(c.end_date) }}<span class="text-muted">&nbsp;{{ c.start_date.slice(0, 4) }}</span>
                </RouterLink>
                <span v-if="ref$.currentCycle?.id === c.id" class="pill ml-2 h-5 border-good/30 bg-good/10 text-good-ink">current</span>
                <p v-if="c.note" class="mt-0.5 truncate text-xs text-muted">{{ c.note }}</p>
              </td>
              <td class="num px-3 py-3 text-right font-semibold">{{ ref$.money(c.salary_amount, c.salary_currency) }}</td>
              <td class="num px-3 py-3 text-right text-muted">{{ cycleRate(c) }}</td>
              <td class="num px-3 py-3 text-right">{{ ref$.money(c.spent_base, ref$.base) }}</td>
              <td class="num px-3 py-3 text-right text-good-ink">{{ ref$.money(c.saved_base, ref$.base) }}</td>
              <td class="px-5 py-3 text-right">
                <button class="btn-icon opacity-60 group-hover:opacity-100 hover:!text-bad-ink" :aria-label="`Delete payday ${longDate(c.start_date)}`" @click="deletingCycle = c">
                  <AppIcon name="trash" :size="15" />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <EmptyState v-if="cyclesLoaded && !ref$.cycles.length" compact icon="calendar" title="No paydays yet" body="Your first payday starts your first cycle.">
        <button class="btn-primary" :disabled="!plan" @click="confirming = true"><AppIcon name="check" />Record payday</button>
      </EmptyState>
    </section>

    <!-- confirm payday -->
    <BaseModal
      v-if="confirming"
      title="Record payday"
      subtitle="This adds your salary as income and moves money into each wallet. You can delete it later from Pay cycle history."
      @close="confirming = false"
    >
      <form class="space-y-4" @submit.prevent="runPayday">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="label" for="pd-amount">Net salary</label>
            <input id="pd-amount" v-model="pay.amount" class="input num" type="number" inputmode="decimal" min="0" step="any" required />
          </div>
          <div>
            <label class="label" for="pd-date">Date received</label>
            <input id="pd-date" v-model="pay.date" class="input num" type="date" required />
          </div>
          <div class="col-span-2">
            <label class="label" for="pd-note">Note</label>
            <input id="pd-note" v-model="pay.note" class="input" placeholder="e.g. December salary + bonus" />
          </div>
        </div>

        <div class="rounded-xl bg-canvas p-3.5">
          <p class="eyebrow mb-2">What will happen</p>
          <ul v-if="plan" class="space-y-1.5 text-[13px]">
            <li class="flex justify-between gap-3">
              <span>Income into <b>{{ incomeAccount?.name }}</b></span>
              <span class="num font-semibold text-good-ink">+{{ ref$.money(plan.amount, plan.currency) }}</span>
            </li>
            <li v-for="l in plan.lines" :key="l.rule_id" class="flex justify-between gap-3 text-ink-2">
              <span class="min-w-0 truncate">
                <AppIcon :name="l.stays_in_income_account ? 'check' : 'arrowRight'" :size="12" class="mr-1 inline text-faint" />{{ l.account_name }}
                <span class="text-muted">· {{ l.rule_name }}</span>
              </span>
              <span class="num shrink-0">{{ ref$.money(l.to_amount, l.account_currency) }}</span>
            </li>
            <li class="flex justify-between gap-3 border-t border-line pt-1.5 font-semibold">
              <span>Unallocated</span>
              <span class="num">{{ ref$.money(plan.unallocated, plan.currency) }}</span>
            </li>
          </ul>
          <SkeletonBlock v-else class="h-24 w-full" />
          <p class="mt-3 text-xs text-muted">
            <span class="num">{{ transfers }}</span> transfers will be posted and a new cycle starts {{ pay.date ? longDate(pay.date) : '' }}.
          </p>
        </div>

        <div class="flex justify-end gap-2 border-t border-line pt-4">
          <button type="button" class="btn-ghost max-sm:h-11" @click="confirming = false">Cancel</button>
          <button type="submit" class="btn-primary max-sm:h-11 max-sm:flex-1" :disabled="!plan || running">{{ running ? 'Recording…' : 'Confirm & split' }}</button>
        </div>
      </form>
    </BaseModal>

    <!-- confirm delete cycle -->
    <BaseModal v-if="deletingCycle" title="Delete this payday?" @close="deletingCycle = null">
      <p class="text-[13px] text-ink-2">
        The payday of <b class="num">{{ longDate(deletingCycle.start_date) }}</b>, its salary income and all
        its split transfers will be removed. Your expenses are kept. This can't be undone.
      </p>
      <div class="mt-5 flex justify-end gap-2">
        <button class="btn-ghost max-sm:h-11" @click="deletingCycle = null">Cancel</button>
        <button class="btn max-sm:h-11 bg-bad text-white hover:bg-bad-ink" @click="deleteCycle">Delete payday</button>
      </div>
    </BaseModal>

    <!-- rule editor -->
    <BaseModal v-if="form" :title="form.id ? 'Edit rule' : 'New rule'" @close="form = null">
      <form class="space-y-4" @submit.prevent="saveRule">
        <div>
          <label class="label" for="r-name">Name</label>
          <input id="r-name" v-model="form.name" class="input" required maxlength="80" placeholder="e.g. Rent, Savings, Family" />
          <p v-if="ruleTried && ruleErrors.name" class="mt-1 text-xs font-semibold text-bad-ink">{{ ruleErrors.name }}</p>
        </div>
        <div class="segmented grid w-full grid-cols-2" role="radiogroup" aria-label="Method">
          <button v-for="m in ['percent', 'fixed'] as const" :key="m" type="button" role="radio" class="seg" :aria-checked="form.method === m" @click="form.method = m">
            {{ m === 'percent' ? '% of salary' : 'Fixed amount' }}
          </button>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="label" for="r-value">{{ form.method === 'percent' ? 'Percent' : 'Amount' }}</label>
            <input id="r-value" v-model="form.value" class="input num" type="number" inputmode="decimal" min="0" :max="form.method === 'percent' ? 100 : undefined" step="any" required />
          </div>
          <p class="col-span-2 -mt-1 text-xs" :class="ruleTried && ruleErrors.value ? 'font-semibold text-bad-ink' : 'text-muted'">
            {{ ruleTried && ruleErrors.value ? ruleErrors.value : form.method === 'percent' ? 'e.g. 10 = 10% of each salary' : 'e.g. 200 every payday' }}
          </p>
          <div v-if="form.method === 'fixed'">
            <label class="label" for="r-cur">Currency</label>
            <select id="r-cur" v-model="form.currency" class="input">
              <option v-for="c in ref$.currencies" :key="c.code" :value="c.code">{{ c.code }}</option>
            </select>
          </div>
        </div>
        <div>
          <label class="label" for="r-target">Send to wallet</label>
          <select id="r-target" v-model="form.target_account_id" class="input" required>
            <option v-for="a in ref$.activeAccounts" :key="a.id" :value="a.id">{{ a.name }} · {{ a.currency }}</option>
          </select>
          <p class="hint">Choosing the wallet your salary is paid into just sets money aside there — nothing is moved.</p>
        </div>
        <label class="flex items-center gap-2 text-[13px] font-semibold"><input v-model="form.active" type="checkbox" class="h-4 w-4 accent-ink" /> Active</label>
        <div class="flex justify-between border-t border-line pt-4">
          <button v-if="form.id" type="button" class="btn-danger -ml-2" @click="deleteRule(ref$.rules.find((r) => r.id === form!.id)!)"><AppIcon name="trash" />Delete</button>
          <span v-else />
          <button type="submit" class="btn-primary" @click="ruleTried = true">Save rule</button>
        </div>
      </form>
    </BaseModal>
  </div>
</template>
