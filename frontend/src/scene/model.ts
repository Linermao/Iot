import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { DeviceId, RoomId } from '../telemetry'

type Point = [number, number, number]
type Finish = T.MeshStandardMaterial

export interface Appliance {
  root: T.Group
  anchor: T.Vector3
  highlight: Finish
  animate: (on: boolean, seconds: number, elapsed: number) => void
}

export function createApartment() {
  const root = new T.Group()
  const boxes = new Map<string, T.BufferGeometry>()
  const clay = (color: string) => new T.MeshStandardMaterial({ color, roughness: 0.84 })
  const ivory = clay('#f3e5cd')
  const trim = clay('#f8ebd9')
  const hardwood = clay('#bd8b57')
  const oak = clay('#d9a56e')
  const cream = clay('#f0d9b4')
  const linen = clay('#f4e6ce')
  const dark = clay('#454439')
  const moss = clay('#6c7550')
  const leaf = clay('#73864e')
  const sage = clay('#b0b890')
  const terra = clay('#c97d5d')
  const ginger = clay('#dd9862')

  function add(parent: T.Object3D, geometry: T.BufferGeometry, material: T.Material, point: Point) {
    const mesh = new T.Mesh(geometry, material)
    mesh.position.set(...point)
    mesh.castShadow = true
    mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  function box(size: Point, point: Point, material: T.Material, radius = 0.06, parent = root) {
    const key = [...size, radius].join(':')
    let geometry = boxes.get(key)
    if (!geometry) {
      geometry = radius
        ? new RoundedBoxGeometry(...size, 2, Math.min(radius, ...size.map((value) => value / 2)))
        : new T.BoxGeometry(...size)
      boxes.set(key, geometry)
    }
    return add(parent, geometry, material, point)
  }

  function cylinder(top: number, bottom: number, height: number, point: Point, material: T.Material, parent = root) {
    return add(parent, new T.CylinderGeometry(top, bottom, height, 24), material, point)
  }

  function orb(size: Point, point: Point, material: T.Material, parent = root) {
    const mesh = add(parent, new T.SphereGeometry(1, 16, 10), material, point)
    mesh.scale.set(...size)
    return mesh
  }

  function group(point: Point) {
    const object = new T.Group()
    object.position.set(...point)
    root.add(object)
    return object
  }

  function wall(from: [number, number], to: [number, number], height: number, material: Finish) {
    const horizontal = from[1] === to[1]
    const x = (from[0] + to[0]) / 2
    const z = (from[1] + to[1]) / 2
    const length = Math.hypot(to[0] - from[0], to[1] - from[1])
    box(horizontal ? [length, height, 0.24] : [0.24, height, length], [x, height / 2, z], material, 0.055)
    box(horizontal ? [length + 0.02, 0.105, 0.27] : [0.27, 0.105, length + 0.02], [x, height, z], trim)
  }

  function plant(x: number, y: number, z: number, scale = 1) {
    const pot = group([x, y, z])
    pot.scale.setScalar(scale)
    cylinder(0.25, 0.2, 0.37, [0, 0.18, 0], cream, pot)
    cylinder(0.23, 0.23, 0.035, [0, 0.36, 0], hardwood, pot)
    for (let i = 0; i < 7; i++) {
      const angle = i * 2.399
      const height = 0.56 + (i % 3) * 0.14
      const blade = orb([0.13, 0.28, 0.065], [Math.cos(angle) * 0.22, height, Math.sin(angle) * 0.22], i % 2 ? moss : leaf, pot)
      blade.rotation.set(Math.sin(angle) * 0.65, angle, -Math.cos(angle) * 0.75)
    }
  }

  function artwork(x: number, y: number, z: number, color: Finish, width = 0.68) {
    box([width, 0.76, 0.085], [x, y, z], oak)
    box([width - 0.095, 0.66, 0.045], [x, y, z + 0.045], linen, 0.018)
    orb([width * 0.19, 0.14, 0.012], [x + 0.06, y + 0.10, z + 0.072], color)
    const slope = box([width * 0.65, 0.19, 0.025], [x, y - 0.13, z + 0.074], sage)
    slope.rotation.z = 0.14
  }

  function tableLegs(x: number, z: number, width: number, length: number, height: number) {
    for (const dx of [-width, width]) {
      for (const dz of [-length, length]) cylinder(0.071, 0.059, height, [x + dx, height / 2, z + dz], hardwood)
    }
  }

  const woodTones = ['#d8ab77', '#dcb181', '#d4a471', '#d9ad79', '#d8a974'].map(clay)
  function floor(x1: number, x2: number, z1: number, z2: number, tiled = false) {
    const width = x2 - x1
    const length = z2 - z1
    const cx = (x1 + x2) / 2
    const cz = (z1 + z2) / 2
    box([width + 0.13, 0.35, length + 0.11], [cx, -0.235, cz], ivory, 0.10)
    const columns = tiled ? Math.ceil(width / 0.8) : 1
    const rows = Math.ceil(length / (tiled ? 0.77 : 0.27))
    const tiles = ['#e6cdb0', '#e9d2b7', '#e2c6a8'].map(clay)
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < columns; i++) {
        const colors = tiled ? tiles : woodTones
        box(
          [width / columns - 0.018, 0.075, length / rows - 0.014],
          [x1 + (i + 0.5) * width / columns, -0.035, z1 + (j + 0.5) * length / rows],
          colors[(i * 7 + j * 3) % colors.length], 0,
        )
      }
    }
  }

  floor(-7.6, -1.7, -1.52, 4.52, true)
  floor(-1.7, -0.42, -3.93, 4.52)
  floor(-0.42, 7.53, -0.54, 4.52)
  floor(-0.42, 7.53, -6.38, -0.54)
  wall([-7.67, -1.52], [-1.7, -1.52], 2.48, terra)
  wall([-7.67, -1.6], [-7.67, 4.62], 0.66, ivory)
  wall([-7.78, 4.62], [-1.7, 4.62], 0.57, ivory)
  wall([-1.7, -1.46], [-1.7, 0.27], 1.72, ivory)
  wall([-1.7, 1.5], [-1.7, 4.60], 0.67, ivory)
  wall([-1.7, -3.95], [-1.7, -1.52], 2.16, ivory)
  wall([-1.82, -3.95], [-0.42, -3.95], 2.16, sage)
  wall([-0.42, -6.42], [7.62, -6.42], 2.63, sage)
  wall([-0.42, -6.54], [-0.42, -3.45], 2.24, sage)
  wall([-0.42, -2.25], [-0.42, -0.53], 1.63, sage)
  wall([0.37, -0.54], [7.62, -0.54], 1.63, ivory)
  wall([7.62, -6.54], [7.62, -0.54], 0.74, ivory)
  wall([7.62, -0.54], [7.62, 4.62], 0.96, ivory)
  wall([-0.46, 4.62], [7.74, 4.62], 0.48, ivory)

  for (const x of [1.01, 4.98]) {
    box([2.5, 0.49, 0.10], [x, 0.48, 4.59], oak, 0.02)
    for (const dx of [-0.76, 0.77]) box([0.85, 0.33, 0.06], [x + dx, 0.50, 4.53], linen, 0.03)
  }
  box([0.12, 0.90, 2.12], [7.60, 0.99, -4.55], oak)
  box([0.08, 0.74, 1.87], [7.53, 1.02, -4.55], linen)

  function kitchenCabinet(x: number, z: number, width: number, depth: number) {
    box([width, 0.78, depth], [x, 0.41, z], terra)
    box([width + 0.05, 0.13, depth + 0.06], [x, 0.86, z], linen)
    for (let i = 0; i < Math.round(width / 0.83); i++) {
      const count = Math.round(width / 0.83)
      const cx = x - width / 2 + (i + 0.5) * width / count
      box([width / count - 0.045, 0.61, 0.075], [cx, 0.44, z + depth / 2], terra, 0.032)
      box([0.28, 0.06, 0.075], [cx, 0.63, z + depth / 2 + 0.067], cream, 0.023)
    }
  }

  kitchenCabinet(-4.68, -0.88, 5.36, 1.05)
  kitchenCabinet(-6.95, 0.31, 1, 1.37)
  box([1.93, 0.081, 0.77], [-4.19, 0.944, -0.88], dark)
  for (const x of [-4.69, -3.72]) {
    cylinder(0.24, 0.24, 0.036, [x, 1.00, -0.9], hardwood)
    box([0.53, 0.035, 0.055], [x, 1.032, -0.9], dark)
    box([0.055, 0.035, 0.53], [x, 1.032, -0.9], dark)
  }
  cylinder(0.31, 0.28, 0.31, [-4.69, 1.20, -0.89], ginger)
  cylinder(0.34, 0.34, 0.05, [-4.69, 1.38, -0.89], cream)
  orb([0.09, 0.052, 0.09], [-4.69, 1.44, -0.89], oak)
  box([0.65, 0.048, 0.65], [-6.8, 0.945, 0.26], hardwood, 0.05)
  box([0.52, 0.028, 0.52], [-6.8, 0.964, 0.26], dark, 0.07)
  const tap = add(root, new T.TorusGeometry(0.145, 0.031, 8, 16, Math.PI), trim, [-7.13, 1.17, 0.24])
  tap.rotation.y = Math.PI / 2
  box([0.9, 1.65, 1.01], [-6.9, 0.83, 2.65], linen, 0.13)
  box([0.91, 0.035, 1.015], [-6.9, 1.14, 2.65], oak)
  box([0.09, 0.27, 0.12], [-6.59, 1.36, 3.17], oak)
  box([1.66, 0.10, 0.42], [-6.25, 1.75, -1.21], oak)
  cylinder(0.16, 0.16, 0.22, [-5.93, 1.91, -1.19], cream)
  cylinder(0.17, 0.17, 0.04, [-5.93, 2.025, -1.19], oak)
  plant(-6.69, 1.80, -1.18, 0.65)
  box([1.27, 0.042, 1.23], [-5.35, 0.029, 1.62], cream, 0.12)

  const fan = group([-3.3, 1.84, -1.355])
  const fanHousing = cream.clone()
  const fanPlate = cylinder(0.47, 0.47, 0.125, [0, 0, 0], fanHousing, fan)
  fanPlate.rotation.x = Math.PI / 2
  const recess = cylinder(0.39, 0.39, 0.08, [0, 0, 0.086], dark, fan)
  recess.rotation.x = Math.PI / 2
  const blades = new T.Group()
  blades.position.z = 0.127
  fan.add(blades)
  for (let i = 0; i < 5; i++) {
    const angle = i * Math.PI * 2 / 5
    const blade = orb([0.082, 0.166, 0.042], [Math.sin(angle) * 0.19, Math.cos(angle) * 0.19, 0], hardwood, blades)
    blade.rotation.z = -angle + 0.45
  }
  const hub = cylinder(0.096, 0.096, 0.073, [0, 0, 0.041], oak, blades)
  hub.rotation.x = Math.PI / 2
  add(fan, new T.TorusGeometry(0.421, 0.026, 10, 45), fanHousing, [0, 0, 0.11])

  const bedX = 4.26
  box([3.14, 0.41, 3.48], [bedX, 0.33, -4.32], oak, 0.17)
  box([3.22, 1.03, 0.22], [bedX, 0.79, -6.0], cream, 0.18)
  box([3.09, 0.29, 3.38], [bedX, 0.64, -4.29], linen, 0.17)
  box([3.04, 0.19, 1.87], [bedX, 0.83, -3.70], sage, 0.13)
  box([3.05, 0.15, 0.17], [bedX, 0.91, -4.59], moss, 0.052)
  for (const x of [bedX - 0.70, bedX + 0.70]) box([1.24, 0.26, 0.62], [x, 0.91, -5.48], linen, 0.15)
  box([0.87, 0.24, 0.42], [bedX, 1.0, -5.12], sage, 0.11).rotation.y = 0.1
  box([3.96, 0.048, 3.12], [bedX, 0.034, -3.61], cream, 0.16)
  box([1.01, 0.70, 0.81], [6.52, 0.39, -5.43], oak, 0.09)
  box([0.88, 0.26, 0.08], [6.52, 0.50, -5], hardwood)
  box([0.23, 0.043, 0.065], [6.52, 0.50, -4.943], cream)
  box([1.16, 1.99, 1.23], [0.42, 1.0, -5.25], oak, 0.1)
  box([0.037, 1.70, 0.045], [0.42, 1.0, -4.61], hardwood)
  for (const x of [0.29, 0.56]) box([0.064, 0.23, 0.071], [x, 1.03, -4.58], cream)
  artwork(2.11, 1.68, -6.264, moss)
  plant(0.13, 0, -3.0)
  box([0.83, 0.029, 1.80], [-1.04, 0.016, -2.22], cream, 0.075)

  const ac = group([4.46, 2.06, -6.157])
  const acHousing = linen.clone()
  box([2.11, 0.54, 0.33], [0, 0, 0], acHousing, 0.13, ac)
  box([1.86, 0.08, 0.066], [0, -0.136, 0.18], dark, 0.024, ac)
  const acLight = clay('#9da58a')
  box([0.17, 0.037, 0.037], [0.74, 0.095, 0.171], acLight, 0.015, ac)

  const humidifier = group([6.52, 0.76, -5.36])
  const humidifierHousing = linen.clone()
  cylinder(0.245, 0.233, 0.52, [0, 0.28, 0], humidifierHousing, humidifier)
  cylinder(0.246, 0.246, 0.044, [0, 0.55, 0], trim, humidifier)
  cylinder(0.078, 0.078, 0.012, [0, 0.577, 0], dark, humidifier)
  const humidifierLight = clay('#9da58a')
  box([0.043, 0.22, 0.036], [0, 0.30, 0.235], humidifierLight, 0.02, humidifier)
  const mistMaterial = new T.MeshBasicMaterial({ color: '#fff8ed', transparent: true, opacity: 0.31, depthWrite: false })
  const mist = Array.from({ length: 4 }, () => {
    const puff = orb([0.105, 0.12, 0.105], [0, 0.65, 0], mistMaterial, humidifier)
    puff.castShadow = false
    puff.visible = false
    return puff
  })

  const sofaX = 3.43
  box([4.76, 0.054, 2.81], [3.71, 0.034, 2.70], cream, 0.13)
  tableLegs(sofaX, 0.55, 1.28, 0.37, 0.21)
  box([3.46, 0.48, 1.30], [sofaX, 0.43, 0.55], moss, 0.19)
  box([3.41, 0.91, 0.42], [sofaX, 0.88, 0.10], moss, 0.18)
  for (const offset of [-0.72, 0.72]) {
    box([1.35, 0.25, 0.97], [sofaX + offset, 0.71, 0.67], moss, 0.13)
    const pillow = box([0.62, 0.62, 0.26], [sofaX + offset * 1.45, 0.99, 0.55], offset < 0 ? linen : ginger, 0.14)
    pillow.rotation.set(-0.19, 0, offset * 0.23)
  }
  for (const offset of [-1.57, 1.57]) box([0.36, 0.65, 1.24], [sofaX + offset, 0.61, 0.56], moss, 0.15)
  artwork(2.98, 1.20, -0.392, sage, 0.82)
  artwork(4.09, 1.15, -0.392, ginger, 0.59)
  plant(1.09, 0, 0.61, 1.15)
  const lamp = group([5.76, 0, 0.85])
  cylinder(0.27, 0.27, 0.08, [0, 0.045, 0], hardwood, lamp)
  cylinder(0.048, 0.048, 1.68, [0, 0.88, 0], hardwood, lamp)
  cylinder(0.19, 0.37, 0.38, [0, 1.71, 0], cream, lamp)
  cylinder(0.87, 0.87, 0.15, [3.78, 0.56, 2.54], oak)
  tableLegs(3.78, 2.54, 0.39, 0.30, 0.48)
  box([0.42, 0.08, 0.28], [3.51, 0.675, 2.55], terra)
  box([0.31, 0.065, 0.24], [3.49, 0.746, 2.48], linen).rotation.y = -0.23
  plant(4.00, 0.635, 2.52, 0.62)
  box([0.65, 0.53, 2.24], [7.13, 0.32, 2.54], oak, 0.10)
  box([0.12, 0.88, 1.79], [7.2, 1.04, 2.49], dark, 0.065)
  box([0.035, 0.77, 1.68], [7.127, 1.06, 2.49], clay('#656958'), 0.033)
  box([0.32, 0.065, 0.65], [7.18, 0.615, 2.49], dark)
  plant(7.09, 0, 4.04, 0.84)

  const appliances: Record<DeviceId, Appliance> = {
    fan: {
      root: fan, anchor: new T.Vector3(-3.3, 2.52, -1.2), highlight: fanHousing,
      animate(on, seconds) { if (on) blades.rotation.z -= seconds * 10 },
    },
    ac: {
      root: ac, anchor: new T.Vector3(4.45, 2.68, -6.05), highlight: acHousing,
      animate(on) { acLight.color.set(on ? '#789953' : '#9da58a') },
    },
    humidifier: {
      root: humidifier, anchor: new T.Vector3(6.52, 1.47, -5.27), highlight: humidifierHousing,
      animate(on, _seconds, elapsed) {
        humidifierLight.color.set(on ? '#789953' : '#9da58a')
        mist.forEach((puff, index) => {
          const phase = (elapsed * 0.55 + index * 0.25) % 1
          puff.visible = on
          puff.position.set(Math.sin(phase * 4 + index) * phase * 0.12, 0.64 + phase * 0.73, phase * 0.14)
          puff.scale.setScalar(0.058 + phase * 0.10)
        })
      },
    },
  }

  const roomAnchors: Record<RoomId, T.Vector3> = {
    kitchen: new T.Vector3(-5.12, 1.22, 1.55),
    bedroom: new T.Vector3(3.25, 1.65, -3.15),
    'living-room': new T.Vector3(3.18, 1.48, 3.15),
  }

  return { root, appliances, roomAnchors }
}
