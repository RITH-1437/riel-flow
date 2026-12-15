<script setup lang="ts">
import { computed, ref } from 'vue';
import AppIcon from './AppIcon.vue';
import { longDate } from '@/lib/format';

const props = defineProps<{
  date: string;
  days: number;
  period?: { days_total: number; days_elapsed: number; days_left: number } | null;
  safeDaily?: string | null;
  spendableRemaining?: string | null;
}>();
defineEmits<{ record: [] }>();

const progress = computed(() =>
  props.period && props.period.days_total ? Math.min(1, props.period.days_elapsed / props.period.days_total) : null,
);
const showMath = ref(false);
</script>

<template>
  <div class="relative flex flex-col overflow-hidden rounded-2xl bg-ink p-4 text-white shadow-pop min-[400px]:p-5 sm:p-6">
    <div class="pointer-events-none absolute -top-24 -right-20 h-56 w-56 rounded-full bg-good/20 blur-3xl" aria-hidden="true" />

    <div class="relative flex items-start justify-between gap-4">
      <div class="min-w-0">
        <p class="eyebrow !text-white/50">Next payday</p>
        <p v-if="days === 0" class="mt-2 text-[34px] leading-none font-bold tracking-tight">Today 🎉</p>
        <p v-else class="mt-2 flex items-baseline gap-2">
          <span class="num text-[40px] leading-none font-semibold min-[400px]:text-[44px]">{{ days }}</span>
          <span class="text-[15px] font-semibold text-white/60">{{ days === 1 ? 'day' : 'days' }}</span>
        </p>
        <p class="num mt-2 text-[13px] text-white/60">{{ longDate(date) }}</p>
      </div>
      <button class="btn-accent shrink-0 px-3 min-[400px]:px-3.5" @click="$emit('record')"><AppIcon name="plus" />Record<span class="hidden min-[360px]:inline">&nbsp;payday</span></button>
    </div>

    <div v-if="progress !== null" class="relative mt-6 space-y-4">
      <div>
        <div class="mb-2 flex items-center justify-between text-xs font-semibold text-white/55">
          <span class="num">Day {{ period!.days_elapsed }} of {{ period!.days_total }}</span>
          <span class="num">{{ period!.days_left }} left</span>
        </div>
        <div class="h-1.5 overflow-hidden rounded-full bg-white/10" role="progressbar" :aria-valuenow="Math.round(progress * 100)" aria-valuemin="0" aria-valuemax="100" aria-label="Cycle progress">
          <div class="h-full rounded-full bg-good" :style="{ width: `${progress * 100}%` }" />
        </div>
      </div>

      <button
        v-if="safeDaily"
        type="button"
        class="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl bg-white/[0.06] px-3.5 py-3 text-left min-[400px]:px-4 ring-1 ring-white/10 transition hover:bg-white/[0.09]"
        :aria-expanded="showMath"
        @click="showMath = !showMath"
      >
        <span>
          <span class="block text-xs font-semibold text-white/55">Safe to spend / day</span>
          <span v-if="showMath && spendableRemaining" class="num mt-0.5 block text-[11px] text-white/60 max-sm:text-xs">
            {{ spendableRemaining }} left in spending wallets ÷ {{ period!.days_left }} days
          </span>
          <span v-else class="mt-0.5 block text-[11px] text-white/60 max-sm:text-xs">What you can spend each day until payday and still stay on budget.</span>
        </span>
        <span class="num shrink-0 text-[22px] font-semibold text-good">{{ safeDaily }}</span>
      </button>
    </div>
    <p v-else class="relative mt-6 text-[13px] text-white/55">Record your first payday to start a cycle and see your daily safe-to-spend.</p>
  </div>
</template>
