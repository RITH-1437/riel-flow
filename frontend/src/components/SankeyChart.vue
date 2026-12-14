<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';
import * as echarts from 'echarts/core';
import { SankeyChart } from 'echarts/charts';
import { TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { SankeyData } from '@/types';

echarts.use([SankeyChart, TooltipComponent, CanvasRenderer]);

const props = defineProps<{ data: SankeyData; format: (v: number) => string }>();
const el = ref<HTMLDivElement>();
let chart: echarts.ECharts | null = null;
let ro: ResizeObserver | null = null;

function render() {
  if (!chart) return;
  const labels = new Map(props.data.nodes.map((n) => [n.name, n.label]));
  const narrow = (el.value?.clientWidth ?? 800) < 520;
  chart.setOption(
    {
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: '#ffffff',
        borderColor: '#e2e8f0',
        textStyle: { color: '#0f172a', fontSize: 12 },
        formatter: (p: { dataType: string; data: { source?: string; target?: string; label?: string; value?: number }; value: number }) =>
          p.dataType === 'edge'
            ? `${labels.get(p.data.source!)} → ${labels.get(p.data.target!)}<br/><b>${props.format(p.value)}</b>`
            : `${p.data.label}<br/><b>${props.format(p.value)}</b>`,
      },
      series: [
        {
          type: 'sankey',
          left: 4,
          right: narrow ? 90 : 140,
          top: 8,
          bottom: 8,
          nodeWidth: 10,
          nodeGap: 12,
          nodeAlign: 'justify',
          draggable: false,
          emphasis: { focus: 'adjacency' },
          data: props.data.nodes.map((n) => ({ ...n, itemStyle: { color: n.color ?? '#8a8a8a', borderRadius: 2 } })),
          links: props.data.links,
          lineStyle: { color: 'gradient', opacity: 0.28, curveness: 0.5 },
          label: {
            color: '#334155',
            fontSize: narrow ? 11 : 12,
            formatter: (p: { data: { label: string }; value: number }) =>
              narrow ? p.data.label : `{name|${p.data.label}}\n{val|${props.format(p.value)}}`,
            rich: { name: { color: '#334155', fontSize: 12 }, val: { color: '#64748b', fontSize: 11, padding: [2, 0, 0, 0] } },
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
watch(() => props.data, render, { deep: true });
</script>

<template>
  <div v-if="data.links.length" ref="el" class="h-80 w-full sm:h-96" role="img" aria-label="Money flow from salary into accounts and spending categories" />
  <div v-else class="flex h-48 items-center justify-center text-sm text-slate-500">No flows yet for this cycle.</div>
</template>
