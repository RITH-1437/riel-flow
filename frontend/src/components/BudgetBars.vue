<script setup lang="ts">
import AppIcon from './AppIcon.vue';
import { useReferenceStore } from '@/stores/reference';
import type { Budget } from '@/types';

/** One row per funded wallet: spent vs allocated this cycle, with an even-pace marker. */
const props = defineProps<{ budgets: Budget[]; pace: number | null }>();
defineEmits<{ topUp: [accountId: number] }>();
const ref$ = useReferenceStore();

const isSaving = (b: Budget) => b.kind === 'savings' || b.kind === 'investment';
const used = (b: Budget) => (b.allocated > 0 ? b.spent / b.allocated : b.spent > 0 ? 1 : 0);
type State = 'over' | 'ahead' | 'ok' | 'saving';
function state(b: Budget): State {
  if (isSaving(b)) return b.spent > b.allocated ? 'over' : 'saving';
  if (b.spent > b.allocated) return 'over';
  if (props.pace !== null && b.allocated > 0 && used(b) > props.pace + 0.1) return 'ahead';
  return 'ok';
}
const fill = (b: Budget) => ({ over: '#f43f5e', ahead: '#f59e0b', ok: b.color ?? '#10b981', saving: b.color ?? '#10b981' })[state(b)];
const lowWallet = (b: Budget) => !isSaving(b) && (state(b) !== 'ok' || ref$.account(b.account_id)?.balance! <= 0);
</script>

<template>
  <ul class="space-y-5">
    <li v-for="b in budgets" :key="b.account_id">
      <div class="grid grid-cols-1 items-start gap-x-4 min-[400px]:grid-cols-[minmax(0,1fr)_auto]">
        <div class="min-w-0">
          <p class="flex items-center gap-2 text-[13px] font-semibold">
            <span class="dot" :style="{ background: b.color ?? '#8a8a8a' }" />
            <span class="truncate">{{ b.account_name }}</span>
          </p>
          <p v-if="b.label !== b.account_name" class="mt-0.5 truncate pl-4 text-xs text-muted" :title="b.label">{{ b.label }}</p>
        </div>
        <p class="num mt-1 pl-4 text-[13px] whitespace-nowrap min-[400px]:mt-0 min-[400px]:pl-0 min-[400px]:text-right">
          <span class="font-semibold">{{ ref$.money(b.spent, b.currency) }}</span>
          <span class="text-muted"> / {{ ref$.money(b.allocated, b.currency) }}</span>
        </p>
      </div>

      <div class="relative mt-2 h-2 rounded-full bg-ink/[0.06]" :title="`${Math.round(used(b) * 100)}% used`">
        <div class="h-full rounded-full transition-[width] duration-500" :style="{ width: `${Math.min(1, used(b)) * 100}%`, background: fill(b) }" />
        <div
          v-if="pace !== null && !isSaving(b)"
          class="absolute -top-1 h-4 w-[2px] rounded-full bg-ink/60 ring-2 ring-surface"
          :style="{ left: `calc(${pace * 100}% - 1px)` }"
          title="Where you should be today if spending is spread evenly across the cycle"
        />
      </div>

      <div class="mt-1.5 flex items-center justify-between gap-2 text-xs">
        <p class="num flex min-w-0 items-center gap-1" :class="{ 'font-semibold text-bad-ink': state(b) === 'over', 'font-semibold text-warn-ink': state(b) === 'ahead', 'text-muted': state(b) === 'ok' || state(b) === 'saving' }">
          <template v-if="state(b) === 'over'"><AppIcon name="alert" :size="13" />Over by {{ ref$.money(-b.remaining, b.currency) }}</template>
          <template v-else-if="state(b) === 'ahead'"><AppIcon name="up" :size="13" />Spending fast · {{ ref$.money(b.remaining, b.currency) }} left</template>
          <template v-else-if="state(b) === 'saving'">{{ ref$.money(b.allocated - b.spent, b.currency) }} saved this cycle</template>
          <template v-else>{{ ref$.money(b.remaining, b.currency) }} left</template>
        </p>
        <button v-if="lowWallet(b)" class="hit -my-2 shrink-0 rounded-md px-2 py-2 font-semibold text-ink-2 hover:bg-hover sm:my-0 sm:px-1.5 sm:py-0.5" @click="$emit('topUp', b.account_id)">
          Top up →
        </button>
      </div>
    </li>
  </ul>
</template>
