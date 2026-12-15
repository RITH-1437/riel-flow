<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import * as echarts from 'echarts/core';
import { SankeyChart } from 'echarts/charts';
import { TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { SankeyData } from '@/types';

echarts.use([SankeyChart, TooltipComponent, CanvasRenderer]);

const props = defineProps<{
  data: SankeyData;
  /** Base-currency amount. */
  format: (v: number) => string;
  /** Amount in a wallet's own currency (e.g. 100,000 ៛). */
  formatNative: (v: number, currency: string) => string;
}>();
const el = ref<HTMLDivElement>();
/** Grow the chart with its busiest column so small nodes keep readable labels. */
const height = computed(() => {
  const n = props.data.nodes;
  const accts = n.filter((x) => x.name.startsWith('acct:')).length;
  const outs = n.filter((x) => !x.name.startsWith('acct:')).length;
  // Two-line labels need ~30px each plus the gap, so small nodes never overlap.
  return Math.max(380, Math.min(960, Math.max(accts, outs) * 64));
});
let chart: echarts.ECharts | null = null;
let ro: ResizeObserver | null = null;

const SANS = "'Plus Jakarta Sans Variable', system-ui, sans-serif";
const MONO = "'JetBrains Mono Variable', ui-monospace, monospace";

function render() {
  if (!chart) return;
  // Labels are user-entered wallet/category names: escape them before they go into tooltip HTML.
  const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
  const labels = new Map(props.data.nodes.map((n) => [n.name, esc(n.label)]));
  const colors = new Map(props.data.nodes.map((n) => [n.name, n.color ?? '#94a3b8']));
  const byName = new Map(props.data.nodes.map((n) => [n.name, n]));
  const mono = (s: string) => `<div style="font-family:${MONO};font-size:13px;font-weight:600;margin-top:4px">${s}</div>`;
  /** "100,000 ៛ ($25.00)" for a non-base wallet, else "$25.00". */
  const amount = (base: number, native?: { amount: number; currency: string }) =>
    native ? `${props.formatNative(native.amount, native.currency)} <span style="opacity:.6">(${props.format(base)})</span>` : props.format(base);
  const narrow = (el.value?.clientWidth ?? 800) < 560;
  const dot = (c: string) => `<span style="display:inline-block;width:8px;height:8px;border-radius:9px;background:${c};margin-right:6px"></span>`;
  chart.setOption(
    {
      textStyle: { fontFamily: SANS },
      tooltip: {
        trigger: 'item',
        confine: true,
        padding: [8, 12],
        backgroundColor: '#0b1120',
        borderWidth: 0,
        textStyle: { color: '#fff', fontSize: 12, fontFamily: SANS },
        extraCssText: 'border-radius:10px;box-shadow:0 12px 32px -8px rgba(15,23,42,.35);',
        formatter: (p: {
          dataType: string;
          data: { source?: string; target?: string; label?: string; name?: string; native?: { amount: number; currency: string } };
          value: number;
        }) => {
          if (p.dataType === 'edge') {
            const s = p.data.source!;
            const t = p.data.target!;
            return `<div style="opacity:.7">${dot(colors.get(s)!)}${labels.get(s)} → ${dot(colors.get(t)!)}${labels.get(t)}</div>${mono(amount(p.value, p.data.native))}`;
          }
          const n = byName.get(p.data.name!);
          const head = `<div>${dot(colors.get(p.data.name!)!)}${esc(p.data.label ?? '')}</div>`;
          if (n?.balance == null || !n.currency) return head + mono(props.format(p.value));
          // Wallet: money that moved through it, and what is left in it.
          const left = props.data.links.find((l) => l.source === n.name && l.target.startsWith('left:'));
          const leftText = left ? amount(left.value, left.native) : props.formatNative(n.balance, n.currency);
          return `${head}<div style="opacity:.7;margin-top:4px">Moved through · ${props.format(p.value)}</div><div style="opacity:.7">Left in wallet · <b style="font-family:${MONO}">${leftText}</b></div>`;
        },
      },
      series: [
        {
          type: 'sankey',
          left: 2,
          right: narrow ? 96 : 176,
          top: 6,
          bottom: 6,
          nodeWidth: 10,
          nodeGap: narrow ? 16 : 22,
          nodeAlign: 'justify',
          layoutIterations: 64,
          draggable: false,
          emphasis: { focus: 'adjacency', lineStyle: { opacity: 0.55 } },
          blur: { lineStyle: { opacity: 0.06 }, itemStyle: { opacity: 0.35 } },
          data: props.data.nodes.map((n) => ({ ...n, itemStyle: { color: n.color ?? '#94a3b8', borderRadius: 3, borderWidth: 0 } })),
          links: props.data.links,
          lineStyle: { color: 'gradient', opacity: 0.22, curveness: 0.55 },
          label: {
            distance: 8,
            color: '#1e293b',
            fontFamily: SANS,
            fontSize: narrow ? 11 : 12,
            fontWeight: 600,
            overflow: 'truncate',
            width: narrow ? 90 : 168,
            formatter: (p: { data: { label: string }; value: number }) =>
              narrow ? p.data.label : `${p.data.label}\n{val|${props.format(p.value)}}`,
            rich: { val: { color: '#64748b', fontFamily: MONO, fontSize: 11, fontWeight: 500, padding: [3, 0, 0, 0] } },
          },
        },
      ],
    },
    true,
  );
}

onMounted(() => {
  chart = echarts.init(el.value!, undefined, { renderer: 'canvas' });
  render();
  ro = new ResizeObserver(() => {
    chart?.resize();
    render();
  });
  ro.observe(el.value!);
});
onUnmounted(() => {
  ro?.disconnect();
  chart?.dispose();
});
watch(
  () => props.data,
  () => nextTick(() => {
    chart?.resize();
    render();
  }),
  { deep: true },
);
</script>

<template>
  <div ref="el" class="w-full" :style="{ height: `${height}px` }" role="img" aria-label="Money flow from salary into wallets and spending categories" />
</template>
