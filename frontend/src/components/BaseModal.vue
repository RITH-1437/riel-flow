<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue';
import AppIcon from './AppIcon.vue';

defineProps<{ title: string; subtitle?: string; wide?: boolean }>();
const emit = defineEmits<{ close: [] }>();

const onKey = (e: KeyboardEvent) => e.key === 'Escape' && emit('close');
onMounted(() => {
  window.addEventListener('keydown', onKey);
  document.body.style.overflow = 'hidden';
});
onUnmounted(() => {
  window.removeEventListener('keydown', onKey);
  document.body.style.overflow = '';
});
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 backdrop-blur-[2px] sm:items-center sm:p-6" @mousedown.self="emit('close')">
      <div
        role="dialog"
        aria-modal="true"
        :aria-label="title"
        class="max-h-[calc(100dvh-env(safe-area-inset-top)-0.75rem)] w-full overflow-y-auto overscroll-contain rounded-t-2xl border border-line bg-surface shadow-pop sm:max-h-[92dvh] sm:rounded-2xl"
        :class="wide ? 'sm:max-w-2xl' : 'sm:max-w-[440px]'"
      >
        <div class="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-line bg-surface/95 px-4 pt-4 pb-3 backdrop-blur sm:px-5">
          <span class="absolute top-1.5 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-ink/15 sm:hidden" aria-hidden="true" />
          <div class="min-w-0">
            <h2 class="text-[15px] font-bold tracking-tight">{{ title }}</h2>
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
