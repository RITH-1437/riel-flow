import { defineStore } from 'pinia';
import { ref } from 'vue';
import type { Transaction } from '@/types';

interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'error';
}

export const useUiStore = defineStore('ui', () => {
  const quickAddOpen = ref(false);
  const editing = ref<Transaction | null>(null);
  /** Bumped whenever data changes so views can refetch. */
  const dataVersion = ref(0);
  const toasts = ref<Toast[]>([]);
  let seq = 0;

  function openQuickAdd(tx: Transaction | null = null) {
    editing.value = tx;
    quickAddOpen.value = true;
  }
  function closeQuickAdd() {
    quickAddOpen.value = false;
    editing.value = null;
  }
  function changed() {
    dataVersion.value++;
  }
  function toast(text: string, tone: Toast['tone'] = 'ok') {
    const id = ++seq;
    toasts.value.push({ id, text, tone });
    setTimeout(() => (toasts.value = toasts.value.filter((t) => t.id !== id)), tone === 'error' ? 6000 : 3000);
  }
  function fail(e: unknown) {
    toast(e instanceof Error ? e.message : String(e), 'error');
  }

  return { quickAddOpen, editing, dataVersion, toasts, openQuickAdd, closeQuickAdd, changed, toast, fail };
});
