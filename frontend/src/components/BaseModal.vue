<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, useId } from 'vue';
import AppIcon from './AppIcon.vue';

defineProps<{ title: string; subtitle?: string; wide?: boolean }>();
const emit = defineEmits<{ close: [] }>();

const titleId = useId();
const dialog = ref<HTMLElement | null>(null);
/** Where focus was before opening; it goes back there on close. */
const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
const onKey = (e: KeyboardEvent) => e.key === 'Escape' && emit('close');
onMounted(() => {
  window.addEventListener('keydown', onKey);
  document.body.style.overflow = 'hidden';
  // Move focus into the dialog unless the content already focused a field (e.g. autofocus).
  nextTick(() => {
    if (dialog.value && !dialog.value.contains(document.activeElement)) dialog.value.focus({ preventScroll: true });
  });
});
onUnmounted(() => {
  window.removeEventListener('keydown', onKey);
  document.body.style.overflow = '';
  if (opener?.isConnected) opener.focus({ preventScroll: true });
});

/** Keep Tab / Shift+Tab inside the dialog. */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
function trapTab(e: KeyboardEvent) {
  if (e.key !== 'Tab' || !dialog.value) return;
  const els = [...dialog.value.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
  if (!els.length) return;
  const first = els[0];
  const last = els[els.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && (active === first || active === dialog.value)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 backdrop-blur-[2px] sm:items-center sm:p-6" @mousedown.self="emit('close')">
      <div
        ref="dialog"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="titleId"
        tabindex="-1"
        @keydown="trapTab"
        class="outline-none max-h-[calc(100dvh-env(safe-area-inset-top)-0.75rem)] w-full overflow-y-auto overscroll-contain rounded-t-2xl border border-line bg-surface shadow-pop sm:max-h-[92dvh] sm:rounded-2xl"
        :class="wide ? 'sm:max-w-2xl' : 'sm:max-w-[440px]'"
      >
        <div class="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-line bg-surface/95 px-4 pt-4 pb-3 backdrop-blur sm:px-5">
          <span class="absolute top-1.5 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-ink/15 sm:hidden" aria-hidden="true" />
          <div class="min-w-0">
            <h2 :id="titleId" class="text-[15px] font-bold tracking-tight">{{ title }}</h2>
            <p v-if="subtitle" class="mt-0.5 text-xs text-muted">{{ subtitle }}</p>
          </div>
          <button class="btn-icon -mr-1.5" aria-label="Close" @click="emit('close')"><AppIcon name="x" /></button>
        </div>
        <div class="px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-5 sm:pb-5">
          <slot />
        </div>
      </div>
    </div>
  </Teleport>
</template>
