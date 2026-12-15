<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { createApartment } from '../scene/model'
import { cameraRadius, fieldOfView, polar, spread, target, yaw } from '../scene/view'
import { deviceIds, devices, humidity, roomIds, rooms, temperature } from '../telemetry'
import type { DeviceId, Latest, RoomId } from '../telemetry'
import fallback from '../../../docs/visual-reference/apartment-clay.png'

const props = defineProps<{
  latest: Latest
  active: Record<DeviceId, boolean>
  selected: DeviceId | null
  suspended: boolean
}>()
const emit = defineEmits<{ room: [id: RoomId]; device: [id: DeviceId | null]; toggle: [id: DeviceId] }>()
const host = ref<HTMLElement>()
const unavailable = ref(false)
const hovered = ref<DeviceId | null>(null)
let clean: (() => void) | undefined
let controls: OrbitControls | undefined

watch(() => props.suspended, (suspended) => {
  if (controls) controls.enabled = !suspended
  if (suspended) hovered.value = null
})

onMounted(() => {
  const surface = host.value!
  let renderer: T.WebGLRenderer
  try {
    renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
  } catch {
    unavailable.value = true
    return
  }

  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(fieldOfView, 1, 0.1, 180)
  const offset = new T.Vector3()
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.13
  renderer.domElement.setAttribute('aria-label', '三维户型，拖动可左右旋转')
  surface.prepend(renderer.domElement)

  const apartment = createApartment()
  scene.add(apartment.root, new T.HemisphereLight('#fff3db', '#c5a68e', 2.05))
  const sun = new T.DirectionalLight('#fff1d3', 2.55)
  sun.position.set(-7, 13, 5)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, far: 35 })
  sun.shadow.normalBias = 0.035
  sun.shadow.bias = -0.00013
  scene.add(sun)
  const fill = new T.DirectionalLight('#f9e4d0', 0.48)
  fill.position.set(7, 5, -9)
  scene.add(fill)
  const ground = new T.Mesh(new T.PlaneGeometry(120, 120), new T.ShadowMaterial({ opacity: 0.18 }))
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.425
  ground.receiveShadow = true
  scene.add(ground)

  let radius = cameraRadius(1)
  function aim(azimuth: number) {
    camera.position.copy(target).add(offset.setFromSphericalCoords(radius, polar, azimuth))
  }
  aim(yaw)
  const orbit = new OrbitControls(camera, renderer.domElement)
  controls = orbit
  orbit.target.copy(target)
  orbit.enableDamping = true
  orbit.dampingFactor = 0.095
  orbit.enablePan = false
  orbit.enableZoom = false
  orbit.rotateSpeed = 0.53
  orbit.minAzimuthAngle = yaw - spread
  orbit.maxAzimuthAngle = yaw + spread
  orbit.minPolarAngle = orbit.maxPolarAngle = polar
  orbit.update()
  function resetCamera() {
    orbit.enableDamping = false
    orbit.update()
    aim(yaw)
    orbit.update()
    orbit.enableDamping = true
  }

  const projected = new T.Vector3()
  const cursor = new T.Vector2()
  const ray = new T.Raycaster()
  const pickRoots = deviceIds.map((id) => apartment.appliances[id].root)
  for (const id of deviceIds) apartment.appliances[id].root.userData.device = id
  let width = 1
  let height = 1
  const labels = new Map(roomIds.map((id) => [id, surface.querySelector<HTMLElement>(`[data-room="${id}"]`)!]))
  const deviceLabels = new Map(deviceIds.map((id) => [id, surface.querySelector<HTMLElement>(`[data-device="${id}"]`)!]))

  function resize() {
    width = Math.max(surface.clientWidth, 1)
    height = Math.max(surface.clientHeight, 1)
    camera.aspect = width / height
    radius = cameraRadius(camera.aspect)
    const angle = orbit.getAzimuthalAngle()
    aim(angle)
    camera.updateProjectionMatrix()
    orbit.update()
    renderer.setSize(width, height)
  }

  function position(element: HTMLElement, point: T.Vector3, popup = false) {
    projected.copy(point).project(camera)
    const x = (projected.x + 1) * width / 2
    const y = (1 - projected.y) * height / 2
    element.style.setProperty('--screen-x', `${popup ? T.MathUtils.clamp(x, 100, width - 100) : x}px`)
    element.style.setProperty('--screen-y', `${popup ? Math.max(y, 98) : y}px`)
  }

  function pick(event: MouseEvent): DeviceId | null {
    const rect = renderer.domElement.getBoundingClientRect()
    cursor.set(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height)
    ray.setFromCamera(cursor, camera)
    if (!ray.intersectObjects(pickRoots, true).length) return null
    let object: T.Object3D | null = ray.intersectObject(apartment.root, true).find((hit) => hit.object.visible)?.object ?? null
    while (object && !object.userData.device) object = object.parent
    return object?.userData.device ?? null
  }

  let start: [number, number] | undefined
  let dragged = false
  function down(event: PointerEvent) {
    if (event.button !== 0) return
    start = [event.clientX, event.clientY]
    dragged = false
  }
  function move(event: PointerEvent) {
    if (start && Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 5) dragged = true
    hovered.value = dragged && start ? null : pick(event)
    renderer.domElement.style.cursor = start && dragged ? 'grabbing' : hovered.value ? 'pointer' : 'grab'
  }
  function up(event: PointerEvent) {
    if (start && !dragged) emit('device', pick(event))
    start = undefined
  }
  function leave() { hovered.value = null }
  function cancel() { start = undefined; leave() }
  function doubleClick(event: MouseEvent) { if (!pick(event)) resetCamera() }
  const canvas = renderer.domElement
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointerleave', leave)
  canvas.addEventListener('pointercancel', cancel)
  canvas.addEventListener('dblclick', doubleClick)
  const observer = new ResizeObserver(resize)
  observer.observe(surface)
  resize()

  let last = performance.now()
  let frame = 0
  function draw(now: number) {
    const elapsed = Math.min((now - last) / 1000, 0.05)
    last = now
    orbit.update()
    camera.updateMatrixWorld()
    for (const [room, label] of labels) position(label, apartment.roomAnchors[room])
    for (const id of deviceIds) {
      const item = apartment.appliances[id]
      position(deviceLabels.get(id)!, item.root.position)
      const focused = id === hovered.value || id === props.selected
      item.highlight.emissive.set(focused ? '#cb643c' : '#000000')
      item.highlight.emissiveIntensity = focused ? 0.39 : 0
      item.animate(props.active[id], elapsed, now / 1000)
    }
    const popup = surface.querySelector<HTMLElement>('[data-device-popup]')
    if (popup && props.selected) position(popup, apartment.appliances[props.selected].anchor, true)
    renderer.render(scene, camera)
    frame = requestAnimationFrame(draw)
  }
  frame = requestAnimationFrame(draw)

  clean = () => {
    cancelAnimationFrame(frame)
    observer.disconnect()
    orbit.dispose()
    canvas.remove()
    const geometries = new Set<T.BufferGeometry>()
    const materials = new Set<T.Material>()
    scene.traverse((object) => {
      if (!(object instanceof T.Mesh)) return
      geometries.add(object.geometry)
      for (const material of [object.material].flat()) materials.add(material)
    })
    geometries.forEach((geometry) => geometry.dispose())
    materials.forEach((material) => material.dispose())
    sun.shadow.dispose()
    renderer.dispose()
  }
})

onUnmounted(() => clean?.())
</script>

<template>
  <div ref="host" class="scene-surface" :class="{ 'scene-fallback': unavailable }">
    <img v-if="unavailable" :src="fallback" alt="厨房在左、客厅在前、卧室在后的暖色户型概念图" />
    <p v-if="unavailable" class="webgl-notice">当前浏览器无法启动 WebGL，正在显示户型参考图。</p>
    <button
      v-for="id in roomIds" :key="id" type="button" class="room-tag" :data-room="id"
      :style="{ '--room-accent': rooms[id].color, '--room-tint': rooms[id].tint }"
      aria-haspopup="dialog" :aria-label="`查看${rooms[id].name}数据`" @click="emit('room', id)"
    >
      <span class="room-tag-name"><i></i>{{ rooms[id].name }}</span>
      <span class="room-tag-readings">
        <span>{{ latest[id] ? temperature(latest[id].temperature_c) : '—' }}<small>°C</small></span>
        <span>{{ latest[id] ? humidity(latest[id].humidity_pct) : '—' }}<small>%</small></span>
      </span>
    </button>
    <template v-if="!unavailable">
      <button v-for="id in deviceIds" :key="id" class="device-focus" type="button" :data-device="id"
        :aria-label="`控制${devices[id].name}`" @click="emit('device', id)">{{ devices[id].name }}</button>
    </template>
    <section v-if="selected" class="device-popover" data-device-popup :aria-label="devices[selected].name">
      <div class="device-popover-title">
        <strong>{{ devices[selected].name }}</strong>
        <button class="icon-button small" type="button" aria-label="关闭设备控制" @click="emit('device', null)">×</button>
      </div>
      <div class="device-popover-state">
        <span>{{ active[selected] ? '打开' : '关闭' }}</span>
        <button class="switch" type="button" role="switch" :aria-checked="active[selected]"
          :aria-label="`控制${devices[selected].name}`" @click="emit('toggle', selected)"></button>
      </div>
    </section>
  </div>
</template>
