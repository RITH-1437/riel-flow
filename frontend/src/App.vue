<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import DashboardSkeleton from '@/components/DashboardSkeleton.vue';
import PageSkeleton from '@/components/PageSkeleton.vue';
import QuickAddModal from '@/components/QuickAddModal.vue';
import { useReferenceStore } from '@/stores/reference';
import { useUiStore } from '@/stores/ui';

const ref$ = useReferenceStore();
const ui = useUiStore();
const route = useRoute();
const error = ref<string | null>(null);

const nav = [
  { to: '/', label: 'Dashboard', icon: 'M3 12l9-9 9 9M5 10v10h14V10' },
  { to: '/transactions', label: 'Transactions', icon: 'M4 6h16M4 12h16M4 18h10' },
  { to: '/rules', label: 'Payday', icon: 'M12 3v18M17 7H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6' },
  { to: '/settings', label: 'Settings', icon: 'M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6' },
];

async function load() {
  try {
    error.value = null;
    await ref$.load();
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
}

// "n" opens quick add from anywhere (unless typing in a field).
function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  if (e.key === 'n' && !e.metaKey && !e.ctrlKey && !ui.quickAddOpen && !['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) {
    e.preventDefault();
    ui.openQuickAdd();
  }
}
onMounted(() => {
  load();
  window.addEventListener('keydown', onKey);
});
onUnmounted(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div class="min-h-dvh pb-20 sm:pb-0">
    <header class="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div class="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4">
        <RouterLink to="/" class="flex items-center gap-2 font-semibold tracking-tight">
          <svg viewBox="0 0 32 32" class="h-7 w-7" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="#0f172a" />
            <path d="M7 22c5 0 6-12 11-12s5 6 7 6" stroke="#34d399" stroke-width="3" fill="none" stroke-linecap="round" />
          </svg>
          Salary Flow
        </RouterLink>
        <nav class="hidden gap-1 sm:flex">
          <RouterLink
            v-for="n in nav"
            :key="n.to"
            :to="n.to"
            class="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            exact-active-class="!bg-slate-900 !text-white"
          >
            {{ n.label }}
          </RouterLink>
        </nav>
        <button class="btn-primary ml-auto hidden sm:inline-flex" title="Quick add (N)" @click="ui.openQuickAdd()">+ Add</button>
      </div>
    </header>

    <main class="mx-auto max-w-6xl px-4 py-5 sm:py-8">
      <div v-if="error" class="card border-red-200 bg-red-50 text-sm text-red-800">
        <p class="font-medium">Can't reach the API.</p>
        <p class="mt-1">{{ error }}</p>
        <button class="btn-ghost mt-3" @click="load">Retry</button>
      </div>
      <RouterView v-else-if="ref$.loaded" />
      <template v-else>
        <DashboardSkeleton v-if="route.path === '/'" />
        <PageSkeleton v-else />
      </template>
    </main>

    <!-- mobile tab bar -->
    <nav class="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] sm:hidden">
      <RouterLink
        v-for="(n, i) in nav.slice(0, 2)"
        :key="i"
        :to="n.to"
        class="flex flex-col items-center gap-0.5 py-2 text-[11px] text-slate-500"
        exact-active-class="!text-slate-900 font-medium"
      >
        <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path :d="n.icon" /></svg>
        {{ n.label }}
      </RouterLink>
      <div class="flex items-center justify-center">
        <button class="-mt-6 flex h-12 w-12 items-center justify-center rounded-full bg-slate-900 text-2xl text-white shadow-lg" aria-label="Quick add" @click="ui.openQuickAdd()">+</button>
      </div>
      <RouterLink
        v-for="(n, i) in nav.slice(2)"
        :key="i + 2"
        :to="n.to"
        class="flex flex-col items-center gap-0.5 py-2 text-[11px] text-slate-500"
        exact-active-class="!text-slate-900 font-medium"
      >
        <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path :d="n.icon" /></svg>
        {{ n.label }}
      </RouterLink>
    </nav>

    <QuickAddModal v-if="ui.quickAddOpen && ref$.loaded" />

    <div class="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex flex-col items-center gap-2 px-4 sm:bottom-6" aria-live="polite">
      <div
        v-for="t in ui.toasts"
        :key="t.id"
        class="rounded-lg px-4 py-2 text-sm shadow-lg"
        :class="t.tone === 'error' ? 'bg-red-700 text-white' : 'bg-slate-900 text-white'"
      >
        {{ t.text }}
      </div>
    </div>
  </div>
</template>
