<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import AppIcon, { type IconName } from '@/components/AppIcon.vue';
import DashboardSkeleton from '@/components/DashboardSkeleton.vue';
import PageSkeleton from '@/components/PageSkeleton.vue';
import QuickAddModal from '@/components/QuickAddModal.vue';
import { shortDate } from '@/lib/format';
import { useReferenceStore } from '@/stores/reference';
import { useUiStore } from '@/stores/ui';

const ref$ = useReferenceStore();
const ui = useUiStore();
const route = useRoute();
const error = ref<string | null>(null);
// Before the router resolves, route.path is '/' — read the real URL for the first skeleton.
const isDashboard = computed(() => (route.matched.length ? route.path : location.pathname) === '/');

const nav: { to: string; label: string; short: string; icon: IconName }[] = [
  { to: '/', label: 'Home', short: 'Home', icon: 'home' },
  { to: '/transactions', label: 'Activity', short: 'Activity', icon: 'list' },
  { to: '/rules', label: 'Payday', short: 'Payday', icon: 'calendar' },
  { to: '/settings', label: 'Settings', short: 'Settings', icon: 'settings' },
];

const cycleLabel = computed(() => {
  const c = ref$.currentCycle;
  return c ? `${shortDate(c.start_date)} – ${shortDate(c.end_date)}` : null;
});

async function load() {
  try {
    error.value = null;
    await ref$.load();
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
}
// Keep the shell's cycle/rate pills fresh after any data change.
watch(
  () => ui.dataVersion,
  () => ref$.loaded && ref$.reloadCycles().catch(() => {}),
);

// ⌘K / Ctrl+K anywhere, or "n" when not typing, opens quick add.
function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName);
  const cmdK = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k';
  const n = e.key === 'n' && !e.metaKey && !e.ctrlKey && !e.altKey && !typing;
  if ((cmdK || n) && !ui.quickAddOpen && ref$.loaded) {
    e.preventDefault();
    ui.openQuickAdd();
  }
}
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
onMounted(() => {
  load();
  window.addEventListener('keydown', onKey);
});
onUnmounted(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div class="min-h-dvh pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-10">
    <header class="sticky top-0 z-30 border-b border-line bg-canvas/85 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div class="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:h-15 sm:px-6">
        <RouterLink to="/" class="flex shrink-0 items-center gap-2.5" aria-label="Salary Flow home">
          <svg viewBox="0 0 32 32" class="h-7 w-7" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="#0b1120" />
            <path d="M7 21.5c5 0 6-11 11-11s5 5.5 7 5.5" stroke="#10b981" stroke-width="2.75" fill="none" stroke-linecap="round" />
          </svg>
          <span class="text-[15px] font-bold tracking-tight">Salary Flow</span>
        </RouterLink>

        <nav class="ml-4 hidden items-center gap-0.5 md:flex" aria-label="Main">
          <RouterLink
            v-for="n in nav"
            :key="n.to"
            :to="n.to"
            class="rounded-lg px-3 py-1.5 text-[13px] font-semibold text-muted transition-colors hover:bg-hover hover:text-ink"
            exact-active-class="!bg-surface !text-ink shadow-card ring-1 ring-line"
          >
            {{ n.label }}
          </RouterLink>
        </nav>

        <div class="ml-auto flex min-w-0 items-center gap-2">
          <div v-if="ref$.loaded" class="hidden items-center gap-2 lg:flex">
            <RouterLink v-if="cycleLabel" :to="{ name: 'transactions', query: { cycle_id: ref$.currentCycle!.id } }" class="pill hover:border-line-strong" title="Current pay cycle">
              <span class="dot bg-good" />
              <span class="num">{{ cycleLabel }}</span>
            </RouterLink>
            <RouterLink v-if="ref$.rateLabel()" to="/settings" class="pill hover:border-line-strong" title="Exchange rate used for conversions">
              <span class="num">{{ ref$.rateLabel() }}</span>
            </RouterLink>
          </div>
          <button class="btn-primary hidden sm:inline-flex" title="Quick add (N)" @click="ui.openQuickAdd()">
            <AppIcon name="plus" />Quick Add
            <kbd class="ml-1 rounded border border-white/20 px-1 font-mono text-[10px] text-white/60">{{ isMac ? '⌘K' : 'Ctrl K' }}</kbd>
          </button>
        </div>
      </div>
    </header>

    <main class="mx-auto max-w-6xl px-3.5 pt-4 min-[400px]:px-4 sm:px-6 sm:pt-7">
      <div v-if="error" class="card card-pad mx-auto mt-6 max-w-lg text-sm">
        <div class="flex items-start gap-3">
          <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-bad/10 text-bad-ink"><AppIcon name="alert" /></span>
          <div class="min-w-0">
            <p class="text-[15px] font-bold">Salary Flow can't reach its server</p>
            <p class="mt-1 text-muted">If you're away from home, open Tailscale and try again. Your data is safe — the app just can't connect right now.</p>
          </div>
        </div>
        <button class="btn-primary mt-4" @click="load">Try again</button>
        <details class="mt-4 text-[13px]">
          <summary class="cursor-pointer font-semibold text-muted">Technical details</summary>
          <ul class="mt-2 space-y-1.5 rounded-xl bg-canvas p-3.5 text-ink-2">
            <li>• Docker: run <code class="num text-xs">docker compose ps</code> — the backend should be <i>healthy</i>.</li>
            <li>• Dev: make sure <code class="num text-xs">npm run dev</code> is running in <code class="num text-xs">backend/</code>.</li>
            <li>• On another device? Check you're on the same Wi-Fi or Tailscale is connected.</li>
            <li>• Only run one backend at a time against the same database file (<code class="num text-xs">data/finance.db</code>).</li>
          </ul>
          <p class="num mt-3 truncate text-xs text-muted">{{ error }}</p>
        </details>
      </div>
      <RouterView v-else-if="ref$.loaded" />
      <template v-else>
        <DashboardSkeleton v-if="isDashboard" />
        <PageSkeleton v-else />
      </template>
    </main>

    <!-- mobile tab bar -->
    <nav class="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" aria-label="Main">
      <template v-for="(n, i) in nav" :key="n.to">
        <div v-if="i === 2" class="flex items-center justify-center">
          <button class="-mt-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-ink text-white shadow-pop" aria-label="Add expense, income or transfer" @click="ui.openQuickAdd()">
            <AppIcon name="plus" :size="22" />
          </button>
        </div>
        <RouterLink :to="n.to" class="flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-semibold text-muted" exact-active-class="!text-ink">
          <AppIcon :name="n.icon" :size="22" />
          {{ n.short }}
        </RouterLink>
      </template>
    </nav>

    <QuickAddModal v-if="ui.quickAddOpen && ref$.loaded" />

    <div class="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-2 px-4 sm:bottom-6" aria-live="polite">
      <TransitionGroup
        enter-from-class="translate-y-2 opacity-0"
        enter-active-class="transition duration-200"
        leave-to-class="opacity-0"
        leave-active-class="transition duration-150"
      >
        <div
          v-for="t in ui.toasts"
          :key="t.id"
          class="flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold text-white shadow-pop"
          :class="t.tone === 'error' ? 'bg-bad-ink' : 'bg-ink'"
        >
          <AppIcon :name="t.tone === 'error' ? 'alert' : 'check'" :class="t.tone === 'error' ? '' : 'text-good'" />
          <span>{{ t.text }}</span>
          <button
            v-if="t.action"
            class="pointer-events-auto -my-1 -mr-1.5 ml-2 rounded-lg px-2.5 py-1 text-[13px] font-bold text-good hover:bg-white/10"
            @click="ui.runAction(t)"
          >
            {{ t.action.label }}
          </button>
        </div>
      </TransitionGroup>
    </div>
  </div>
</template>
