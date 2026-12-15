import { MathUtils, Vector3 } from 'three'

export const fieldOfView = 36
export const yaw = 0
export const spread = MathUtils.degToRad(25)
export const polar = MathUtils.degToRad(50)
export const target = new Vector3(-0.12, 0.86, -0.50)

export function cameraRadius(aspect: number) {
  return Math.max(25.5, 32.5 / aspect)
}
