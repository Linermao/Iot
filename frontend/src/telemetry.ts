import { onMounted, onUnmounted, ref } from 'vue'

export const rooms = {
  kitchen: { name: '厨房', color: '#b95f3f', tint: '#fff0e4' },
  bedroom: { name: '卧室', color: '#657647', tint: '#eaf0df' },
  'living-room': { name: '客厅', color: '#a46a2d', tint: '#f8ecd4' },
} as const
export type RoomId = keyof typeof rooms
export const roomIds = Object.keys(rooms) as RoomId[]

export const devices = {
  fan: { name: '通风器' },
  ac: { name: '空调' },
  humidifier: { name: '加湿器' },
} as const
export type DeviceId = keyof typeof devices
export const deviceIds = Object.keys(devices) as DeviceId[]

export interface Reading {
  event_id: string
  room_id: RoomId
  observed_at: string
  temperature_c: number
  humidity_pct: number
}

export type Latest = Record<RoomId, Reading | null>
type RoomSummary = { room_id: RoomId; latest: Reading | null }

const timeOptions = { timeZone: 'Asia/Shanghai', hour12: false } as const
export const hour = new Intl.DateTimeFormat('zh-CN', { ...timeOptions, hour: '2-digit', minute: '2-digit' })
export const dateTime = new Intl.DateTimeFormat('zh-CN', { ...timeOptions, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
export const temperature = (value: number) => value.toFixed(1)
export const humidity = (value: number) => Math.round(value)

async function readJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]) })
  if (!response.ok) throw new Error(`API returned ${response.status}`)
  return response.json() as Promise<T>
}

export function useTelemetry() {
  const mode = ref<'connecting' | 'connected' | 'offline'>('connecting')
  const latest = ref<Latest>({ kitchen: null, bedroom: null, 'living-room': null })
  const signal = new AbortController()
  let timer: ReturnType<typeof setTimeout>

  async function poll() {
    try {
      const records = await readJson<RoomSummary[]>('/api/rooms', signal.signal)
      const next: Latest = { kitchen: null, bedroom: null, 'living-room': null }
      for (const { room_id, latest: reading } of records) next[room_id] = reading
      latest.value = next
      mode.value = 'connected'
    } catch {
      if (!signal.signal.aborted) mode.value = 'offline'
    } finally {
      if (!signal.signal.aborted) timer = setTimeout(poll, 12_000)
    }
  }

  onMounted(poll)
  onUnmounted(() => {
    signal.abort()
    clearTimeout(timer)
  })

  async function history(room: RoomId, hours: number, reading: Reading, requestSignal: AbortSignal) {
    const start = new Date(Date.parse(reading.observed_at) - hours * 3_600_000)
    const end = new Date(Date.parse(reading.observed_at) + 1)
    const query = new URLSearchParams({ start: start.toISOString(), end: end.toISOString(), limit: '1000' })
    return readJson<Reading[]>(`/api/rooms/${room}/readings?${query}`, requestSignal)
  }

  return { mode, latest, history }
}
