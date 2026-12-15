<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { roomIds, rooms, temperature, humidity, dateTime } from '../telemetry'
import type { Reading, RoomId } from '../telemetry'

const TrendChart = defineAsyncComponent(() => import('./TrendChart.vue'))

const props = defineProps<{
  open: boolean
  room: RoomId
  latest: Reading | null
  source: string
  history: (room: RoomId, hours: number, reading: Reading, signal: AbortSignal) => Promise<Reading[]>
}>()
const emit = defineEmits<{ close: []; room: [id: RoomId] }>()
const dialog = ref<HTMLDialogElement>()
const range = ref(6)
const readings = ref<Reading[]>([])
const historyState = ref<'loading' | 'ready' | 'error'>('loading')
const details = computed(() => rooms[props.room])
const requestToken = ref(0)

watch(() => props.open, (open) => {
  if (open && !dialog.value?.open) dialog.value?.showModal()
  if (!open && dialog.value?.open) dialog.value.close()
}, { flush: 'post' })

watch(() => [props.open, props.room, props.latest?.event_id, props.source, range.value, requestToken.value], async (_, __, onCleanup) => {
  if (!props.open) return
  const signal = new AbortController()
  onCleanup(() => signal.abort())
  readings.value = []
  if (!props.latest) {
    historyState.value = 'ready'
    return
  }
  historyState.value = 'loading'
  try {
    const result = await props.history(props.room, range.value, props.latest, signal.signal)
    if (signal.signal.aborted) return
    readings.value = result
    historyState.value = 'ready'
  } catch {
    if (!signal.signal.aborted) historyState.value = 'error'
  }
})
</script>

<template>
  <dialog ref="dialog" class="dashboard" aria-labelledby="dashboard-title" @close="emit('close')"
    @click.self="dialog?.close()">
    <div class="dashboard-inner" :style="{ '--room-accent': details.color, '--room-tint': details.tint }">
      <header class="dashboard-header">
        <div>
          <h2 id="dashboard-title">数据看板</h2>
          <p v-if="latest">最近读数 · {{ dateTime.format(new Date(latest.observed_at)) }}<span v-if="source === 'offline'"> · 连接中断</span></p>
          <p v-else-if="source === 'offline'" role="status">数据服务未连接</p>
          <p v-else-if="source === 'connecting'" role="status">正在连接数据服务</p>
          <p v-else>等待房间上报数据</p>
        </div>
        <button class="icon-button" type="button" aria-label="关闭看板" autofocus @click="dialog?.close()">×</button>
      </header>
      <nav class="dashboard-tabs" aria-label="选择房间">
        <button v-for="id in roomIds" :key="id" type="button" :aria-pressed="id === room" @click="emit('room', id)">
          <i :style="{ backgroundColor: rooms[id].color }"></i>{{ rooms[id].name }}
        </button>
      </nav>
      <section class="metric-grid" aria-label="最新温湿度">
        <article class="metric metric-temperature">
          <span>当前温度</span>
          <strong>{{ latest ? temperature(latest.temperature_c) : '—' }} <small>°C</small></strong>
        </article>
        <article class="metric metric-humidity">
          <span>相对湿度</span>
          <strong>{{ latest ? humidity(latest.humidity_pct) : '—' }} <small>%</small></strong>
        </article>
      </section>
      <section class="history" aria-labelledby="history-title">
        <header class="history-header">
          <h3 id="history-title">历史记录</h3>
          <div class="period" aria-label="时间范围">
            <button v-for="hours in [1, 6]" :key="hours" type="button" :aria-pressed="range === hours" @click="range = hours">{{ hours }} 小时</button>
          </div>
        </header>
        <template v-if="historyState === 'ready' && readings.length">
          <div class="chart-grid">
            <div class="chart-card"><h4><i></i>温度</h4><TrendChart :readings="readings" metric="temperature_c" /></div>
            <div class="chart-card chart-humidity"><h4><i></i>湿度</h4><TrendChart :readings="readings" metric="humidity_pct" /></div>
          </div>
          <table class="reading-table">
            <thead><tr><th scope="col">时间</th><th scope="col">温度</th><th scope="col">湿度</th></tr></thead>
            <tbody>
              <tr v-for="reading in readings.slice(0, 5)" :key="reading.event_id">
                <td><time :datetime="reading.observed_at">{{ dateTime.format(new Date(reading.observed_at)) }}</time></td>
                <td>{{ temperature(reading.temperature_c) }} °C</td><td>{{ humidity(reading.humidity_pct) }}%</td>
              </tr>
            </tbody>
          </table>
        </template>
        <p v-else-if="historyState === 'loading'" class="history-empty" role="status">正在读取房间历史…</p>
        <div v-else-if="historyState === 'error'" class="history-empty" role="status">
          历史记录暂时无法读取。
          <button type="button" @click="requestToken++">重试</button>
        </div>
        <p v-else class="history-empty">这段时间暂无温湿度记录。</p>
      </section>
    </div>
  </dialog>
</template>
