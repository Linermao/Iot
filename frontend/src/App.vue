<script setup lang="ts">
import { reactive, ref } from 'vue'
import ApartmentScene from './components/ApartmentScene.vue'
import DataDashboard from './components/DataDashboard.vue'
import { useTelemetry } from './telemetry'
import type { DeviceId, RoomId } from './telemetry'

const { latest, mode, history } = useTelemetry()
const dashboardOpen = ref(false)
const room = ref<RoomId>('kitchen')
const selection = ref<DeviceId | null>(null)
const active = reactive<Record<DeviceId, boolean>>({ fan: false, ac: false, humidifier: false })

function openDashboard(id: RoomId) {
  room.value = id
  selection.value = null
  dashboardOpen.value = true
}

function toggle(id: DeviceId) {
  active[id] = !active[id]
}
</script>

<template>
  <main class="studio" aria-label="家庭环境三维户型">
    <ApartmentScene :latest="latest" :selected="selection" :active="active"
      :suspended="dashboardOpen" @room="openDashboard" @device="selection = $event"
      @toggle="toggle" />
    <DataDashboard :open="dashboardOpen" :room="room" :latest="latest[room]" :source="mode"
      :history="history" @room="room = $event" @close="dashboardOpen = false" />
  </main>
</template>
