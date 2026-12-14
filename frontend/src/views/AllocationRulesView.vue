<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import BaseModal from '@/components/BaseModal.vue';
import SkeletonBlock from '@/components/SkeletonBlock.vue';
import { api } from '@/lib/api';
import { longDate, shortDate, todayISO } from '@/lib/format';
import { useReferenceStore } from '@/stores/reference';
import { useUiStore } from '@/stores/ui';
import type { Cycle, Rule, SplitPlan } from '@/types';

const ref$ = useReferenceStore();
const ui = useUiStore();
const route = useRoute();

// ------------------------------------------------------------ payday
const showPayday = ref(route.query.payday === '1');
const pay = reactive({
  amount: String(ref$.settings?.default_salary_amount || ''),
  account_id: ref$.settings?.default_income_account_id ?? ref$.activeAccounts[0]?.id ?? null,
  date: todayISO(),
  note: '',
});
const plan = ref<SplitPlan | null>(null);
const running = ref(false);
const previewing = ref(false);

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
    t = setTimeout(preview, 250);
  },
  { immediate: true, deep: true },
);

async function runPayday() {
  running.value = true;
  try {
    await api.post('/payday', { amount: Number(pay.amount), account_id: pay.account_id, date: pay.date, note: pay.note || undefined });
    ui.toast('Payday recorded and split 🎉');
    showPayday.value = false;
    ui.changed();
    loadCycles();
    ref$.reloadAccounts();
  } catch (e) {
    ui.fail(e);
  } finally {
    running.value = false;
  }
}

// ------------------------------------------------------------ rules
const percentTotal = computed(() => ref$.rules.filter((r) => r.active && r.method === 'percent').reduce((s, r) => s + r.value, 0));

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

function editRule(r?: Rule) {
  form.value = r
    ? { id: r.id, name: r.name, method: r.method, value: String(r.value), currency: r.currency ?? r.account_currency, target_account_id: r.target_account_id, active: !!r.active }
    : { name: '', method: 'percent', value: '', currency: ref$.base, target_account_id: ref$.activeAccounts[0]?.id ?? null, active: true };
}

async function reloadRules() {
  ref$.rules = await api.get<Rule[]>('/rules');
}

async function saveRule() {
  const f = form.value!;
  const body = { name: f.name, method: f.method, value: Number(f.value), currency: f.method === 'fixed' ? f.currency : null, target_account_id: f.target_account_id, active: f.active };
  try {
    if (f.id) await api.put(`/rules/${f.id}`, body);
    else await api.post('/rules', body);
    await reloadRules();
    form.value = null;
  } catch (e) {
    ui.fail(e);
  }
}

async function deleteRule(r: Rule) {
  if (!confirm(`Delete rule "${r.name}"? Past paydays keep their recorded split.`)) return;
  try {
    await api.del(`/rules/${r.id}`);
    await reloadRules();
    form.value = null;
  } catch (e) {
    ui.fail(e);
  }
}

async function toggle(r: Rule) {
  try {
    await api.put(`/rules/${r.id}`, { active: !r.active });
    await reloadRules();
  } catch (e) {
    ui.fail(e);
  }
}

async function move(i: number, dir: -1 | 1) {
  const ids = ref$.rules.map((r) => r.id);
  const j = i + dir;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  try {
    ref$.rules = await api.put<Rule[]>('/rules/order', { ids });
  } catch (e) {
    ui.fail(e);
  }
}

const describe = (r: Rule) => (r.method === 'percent' ? `${r.value}% of salary` : ref$.money(r.value, r.currency ?? r.account_currency));

// ------------------------------------------------------------ cycles
const cycles = ref<Cycle[]>([]);
const cyclesLoaded = ref(false);
async function loadCycles() {
  try {
    cycles.value = await api.get<Cycle[]>('/cycles');
  } catch (e) {
    ui.fail(e);
  } finally {
    cyclesLoaded.value = true;
  }
}
loadCycles();

async function deleteCycle(c: Cycle) {
  if (!confirm(`Delete the payday of ${longDate(c.start_date)}? Its salary and split transfers will be removed too.`)) return;
  try {
    await api.del(`/cycles/${c.id}`);
    ui.toast('Payday deleted');
    ui.changed();
    loadCycles();
  } catch (e) {
    ui.fail(e);
  }
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h1 class="text-xl font-semibold tracking-tight">Payday &amp; allocation rules</h1>
      <button v-if="!showPayday" class="btn-primary" @click="showPayday = true">Record payday</button>
    </div>

    <!-- Payday -->
    <section v-if="showPayday" class="card border-emerald-200 ring-1 ring-emerald-100">
      <div class="mb-4 flex items-center justify-between">
        <h2 class="card-title">Record payday</h2>
        <button class="btn-ghost px-2 text-xs" @click="showPayday = false">Cancel</button>
      </div>
      <div class="grid gap-5 md:grid-cols-2">
        <form class="grid grid-cols-2 content-start gap-3" @submit.prevent="runPayday">
          <div class="col-span-2">
            <label class="label" for="pay-amount">Net salary received</label>
            <input id="pay-amount" v-model="pay.amount" class="input text-xl font-semibold num" type="number" min="0" step="any" required />
          </div>
          <div>
            <label class="label" for="pay-acct">Paid into</label>
            <select id="pay-acct" v-model="pay.account_id" class="input">
              <option v-for="a in ref$.activeAccounts" :key="a.id" :value="a.id">{{ a.name }} ({{ a.currency }})</option>
            </select>
          </div>
          <div>
            <label class="label" for="pay-date">Date</label>
            <input id="pay-date" v-model="pay.date" class="input" type="date" required />
          </div>
          <div class="col-span-2">
            <label class="label" for="pay-note">Note</label>
            <input id="pay-note" v-model="pay.note" class="input" placeholder="e.g. December salary + bonus" />
          </div>
          <button type="submit" class="btn-primary col-span-2" :disabled="!plan || running">
            {{ running ? 'Recording…' : 'Record & split' }}
          </button>
        </form>

        <div class="rounded-xl bg-slate-50 p-4">
          <p class="mb-2 text-xs font-medium tracking-wide text-slate-500 uppercase">Split preview</p>
          <div v-if="previewing && !plan" class="space-y-3" aria-busy="true">
            <div v-for="i in 6" :key="i" class="flex justify-between">
              <div class="space-y-1"><SkeletonBlock class="h-3.5 w-28" /><SkeletonBlock class="h-3 w-20" /></div>
              <SkeletonBlock class="h-3.5 w-14" />
            </div>
          </div>
          <template v-else-if="plan">
            <table class="w-full text-sm">
              <tbody>
                <tr v-for="l in plan.lines" :key="l.rule_id" class="border-b border-slate-200/70">
                  <td class="py-1.5">
                    <div class="font-medium">{{ l.account_name }}</div>
                    <div class="text-xs text-slate-500">{{ l.rule_name }}</div>
                  </td>
                  <td class="py-1.5 text-right num">
                    {{ ref$.money(l.amount, plan.currency) }}
                    <div v-if="l.account_currency !== plan.currency" class="text-xs text-slate-500">= {{ ref$.money(l.to_amount, l.account_currency) }}</div>
                  </td>
                </tr>
                <tr>
                  <td class="py-1.5 text-slate-600">Unallocated (stays in {{ ref$.account(plan.income_account_id)?.name }})</td>
                  <td class="py-1.5 text-right font-medium num">{{ ref$.money(plan.unallocated, plan.currency) }}</td>
                </tr>
              </tbody>
            </table>
            <ul v-if="plan.warnings.length" class="mt-3 space-y-1 text-xs text-amber-800">
              <li v-for="w in plan.warnings" :key="w">⚠ {{ w }}</li>
            </ul>
          </template>
          <p v-else class="text-sm text-slate-500">Enter an amount to preview the split.</p>
        </div>
      </div>
    </section>

    <!-- Rules -->
    <section class="card">
      <div class="mb-1 flex items-center justify-between">
        <h2 class="card-title">Allocation rules</h2>
        <button class="btn-ghost text-xs" @click="editRule()">+ New rule</button>
      </div>
      <p class="mb-3 text-xs text-slate-500">
        Applied top to bottom on payday. Percent rules take a share of the gross salary; fixed rules take a set amount.
        Each rule is capped at what's left. Active percentages total
        <b :class="percentTotal > 100 ? 'text-red-700' : 'text-slate-900'">{{ percentTotal }}%</b>.
      </p>
      <ul class="divide-y divide-slate-100">
        <li v-for="(r, i) in ref$.rules" :key="r.id" class="flex items-center gap-2 py-2.5" :class="r.active ? '' : 'opacity-50'">
          <div class="flex flex-col">
            <button class="px-1 text-xs text-slate-400 hover:text-slate-900 disabled:opacity-30" :disabled="i === 0" aria-label="Move up" @click="move(i, -1)">▲</button>
            <button class="px-1 text-xs text-slate-400 hover:text-slate-900 disabled:opacity-30" :disabled="i === ref$.rules.length - 1" aria-label="Move down" @click="move(i, 1)">▼</button>
          </div>
          <span class="w-6 text-center text-xs text-slate-400 num">{{ i + 1 }}</span>
          <button class="min-w-0 flex-1 text-left" @click="editRule(r)">
            <span class="block truncate text-sm font-medium">{{ r.name }}</span>
            <span class="block truncate text-xs text-slate-500">{{ describe(r) }} → {{ r.account_name }}</span>
          </button>
          <label class="flex items-center gap-1.5 text-xs text-slate-600">
            <input type="checkbox" :checked="!!r.active" class="h-4 w-4 accent-slate-900" @change="toggle(r)" /> Active
          </label>
        </li>
        <li v-if="!ref$.rules.length" class="py-4 text-sm text-slate-500">No rules yet. Your whole salary will stay in the income account.</li>
      </ul>
    </section>

    <!-- Cycles -->
    <section class="card">
      <h2 class="card-title mb-3">Pay cycles</h2>
      <table class="w-full text-sm">
        <thead class="text-left text-xs text-slate-500">
          <tr>
            <th class="pb-2 font-medium">Period</th>
            <th class="pb-2 text-right font-medium">Salary</th>
            <th class="pb-2" />
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in cycles" :key="c.id" class="border-t border-slate-100">
            <td class="py-2">
              <RouterLink :to="{ name: 'transactions', query: { cycle_id: c.id } }" class="hover:underline">
                {{ shortDate(c.start_date) }} – {{ shortDate(c.end_date) }} {{ c.start_date.slice(0, 4) }}
              </RouterLink>
              <span v-if="c.note" class="ml-1 text-xs text-slate-500">· {{ c.note }}</span>
            </td>
            <td class="py-2 text-right num">{{ ref$.money(c.salary_amount, c.salary_currency) }}</td>
            <td class="w-16 py-2 text-right">
              <button class="btn-danger px-2 py-1 text-xs" @click="deleteCycle(c)">Delete</button>
            </td>
          </tr>
          <template v-if="!cyclesLoaded">
            <tr v-for="i in 3" :key="`sk${i}`" class="border-t border-slate-100" aria-hidden="true">
              <td class="py-2.5"><SkeletonBlock class="h-3.5 w-40" /></td>
              <td class="py-2.5"><SkeletonBlock class="ml-auto h-3.5 w-16" /></td>
              <td />
            </tr>
          </template>
          <tr v-else-if="!cycles.length">
            <td colspan="3" class="py-3 text-slate-500">No paydays recorded yet.</td>
          </tr>
        </tbody>
      </table>
    </section>

    <BaseModal v-if="form" :title="form.id ? 'Edit rule' : 'New rule'" @close="form = null">
      <form class="space-y-3" @submit.prevent="saveRule">
        <div>
          <label class="label" for="r-name">Name</label>
          <input id="r-name" v-model="form.name" class="input" required maxlength="80" placeholder="e.g. Emergency fund" />
        </div>
        <div class="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
          <button
            v-for="m in ['percent', 'fixed'] as const"
            :key="m"
            type="button"
            class="rounded-md py-1.5 text-sm font-medium"
            :class="form.method === m ? 'bg-white shadow-sm' : 'text-slate-600'"
            @click="form.method = m"
          >
            {{ m === 'percent' ? 'Percent of salary' : 'Fixed amount' }}
          </button>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="label" for="r-value">{{ form.method === 'percent' ? 'Percent' : 'Amount' }}</label>
            <input id="r-value" v-model="form.value" class="input num" type="number" min="0" :max="form.method === 'percent' ? 100 : undefined" step="any" required />
          </div>
          <div v-if="form.method === 'fixed'">
            <label class="label" for="r-cur">Currency</label>
            <select id="r-cur" v-model="form.currency" class="input">
              <option v-for="c in ref$.currencies" :key="c.code" :value="c.code">{{ c.code }}</option>
            </select>
          </div>
        </div>
        <div>
          <label class="label" for="r-target">Send to account</label>
          <select id="r-target" v-model="form.target_account_id" class="input" required>
            <option v-for="a in ref$.activeAccounts" :key="a.id" :value="a.id">{{ a.name }} ({{ a.currency }})</option>
          </select>
        </div>
        <label class="flex items-center gap-2 text-sm"><input v-model="form.active" type="checkbox" class="h-4 w-4 accent-slate-900" /> Active</label>
        <div class="flex justify-between pt-2">
          <button v-if="form.id" type="button" class="btn-danger" @click="deleteRule(ref$.rules.find((r) => r.id === form!.id)!)">Delete</button>
          <span v-else />
          <button type="submit" class="btn-primary">Save</button>
        </div>
      </form>
    </BaseModal>
  </div>
</template>
