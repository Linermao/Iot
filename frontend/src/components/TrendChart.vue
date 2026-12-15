<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { init, use } from 'echarts/core'
import type { EChartsType } from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { hour } from '../telemetry'
import type { Reading } from '../telemetry'

use([LineChart, GridComponent, TooltipComponent, CanvasRenderer])
const props = defineProps<{ readings: Reading[]; metric: 'temperature_c' | 'humidity_pct' }>()
const element = ref<HTMLElement>()
let chart: EChartsType | undefined
let resize: ResizeObserver | undefined

function draw() {
  const temp = props.metric === 'temperature_c'
  const color = temp ? '#bb6445' : '#708052'
  const unit = temp ? '°C' : '%'
  chart?.setOption({
    animationDuration: 350,
    grid: { left: 42, right: 15, top: 12, bottom: 28 },
    tooltip: {
      trigger: 'axis',
      confine: true,
      backgroundColor: '#fffaf3',
      borderColor: '#e8d8c5',
      textStyle: { color: '#44352c', fontSize: 12 },
      valueFormatter: (value: unknown) => `${value}${unit}`,
    },
    xAxis: {
      type: 'time',
      splitNumber: 4,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: '#dfd0bc' } },
      axisLabel: { color: '#827365', fontSize: 10, formatter: (value: number) => hour.format(value) },
    },
    yAxis: {
      type: 'value',
      scale: true,
      splitNumber: 4,
      axisLabel: { color: '#827365', fontSize: 10, formatter: `{value}${unit}` },
      splitLine: { lineStyle: { color: '#e8dbca', type: 'dashed' } },
    },
    series: [{
      type: 'line',
      data: [...props.readings].reverse().map((reading) => [Date.parse(reading.observed_at), reading[props.metric]]),
      showSymbol: props.readings.length < 4,
      symbolSize: 7,
      lineStyle: { color, width: 2.5 },
      itemStyle: { color },
      areaStyle: { color, opacity: 0.10 },
    }],
  })
}

onMounted(() => {
  chart = init(element.value!)
  draw()
  resize = new ResizeObserver(() => chart?.resize())
  resize.observe(element.value!)
})
watch(() => [props.readings, props.metric], draw)
onUnmounted(() => { resize?.disconnect(); chart?.dispose() })
</script>

<template>
  <div ref="element" class="trend-chart" role="img" :aria-label="metric === 'temperature_c' ? '历史温度趋势图' : '历史湿度趋势图'"></div>
</template>
