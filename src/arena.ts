import { engine, GltfContainer, Transform, type Entity } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { keepOnQuarry, quarryClearance, QUARRY_RIM_HEIGHT, QUARRY_RIM_WIDTH } from './quarry-outline'

export const WIDTH = 48
export const DEPTH = 96
export const FLOOR = 0.16
export const SPAWN = Vector3.create(24, 0.35, 5.5)
export const NEST = Vector3.create(24, FLOOR + 1.9, 16.1)
export const MODELS = 'assets/models/quarry/'

interface Surface {
  center: Vector3
  size: Vector3
  ridge: boolean
}

export interface QuarryStone {
  entity: Entity
  home: Vector3
  rotation: Quaternion
  size: number
  state: 'available' | 'reserved' | 'flying' | 'reset'
  cooldown: number
}

export interface Contact {
  point: Vector3
  normal: Vector3
}

export interface HangingCrystal {
  entity: Entity
}

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
export const flatDistance = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z)
export function inQuarry(point: Vector3, margin = 0.5) {
  return edgeDistance(point) >= margin - 1e-6
}
export function edgeDistance(point: Vector3) {
  return quarryClearance(point.x, point.z)
}

function floorHeight(x: number, z: number) {
  const clearance = quarryClearance(x, z)
  return clearance >= 0 && clearance <= QUARRY_RIM_WIDTH ? FLOOR + QUARRY_RIM_HEIGHT : FLOOR
}

const CELL = 8
const STRIDE = WIDTH / CELL + 2
const OPEN: readonly Surface[] = []

export function readArena() {
  const cells = new Map<number, Surface[]>()
  const stones: QuarryStone[] = []
  const crystals: HangingCrystal[] = []
  const chargeCrystals: Array<{ entity: Entity; point: Vector3 }> = []

  function register(s: Surface) {
    for (let z = Math.floor((s.center.z - s.size.z / 2 - 0.8) / CELL); z <= Math.floor((s.center.z + s.size.z / 2 + 0.8) / CELL); z++) {
      for (let x = Math.floor((s.center.x - s.size.x / 2 - 0.8) / CELL); x <= Math.floor((s.center.x + s.size.x / 2 + 0.8) / CELL); x++) {
        const key = x + z * STRIDE
        if (!cells.has(key)) cells.set(key, [])
        cells.get(key)!.push(s)
      }
    }
  }

  for (const [entity, model, transform] of engine.getEntitiesWith(GltfContainer, Transform)) {
    if (!model.src.startsWith(MODELS)) continue
    const asset = model.src.slice(MODELS.length)
    if (asset.startsWith('stone-')) {
      stones.push({
        entity, home: Vector3.clone(transform.position), rotation: { ...transform.rotation },
        size: transform.scale.x, state: 'available', cooldown: 0
      })
    } else if (asset === 'rift-chime.glb') {
      crystals.push({ entity })
    } else if (asset === 'crystals.glb' && transform.position.y < 1.5 && inQuarry(transform.position, 1.4)) {
      chargeCrystals.push({ entity, point: Vector3.clone(transform.position) })
    } else if (/^(shelf|pillar|ridge|rift-monolith)\.glb$/.test(asset)) {
      register({ center: Vector3.clone(transform.position), size: Vector3.clone(transform.scale), ridge: asset === 'ridge.glb' })
    }
  }

  function surfaces(x: number, z: number) {
    return cells.get(Math.floor(x / CELL) + Math.floor(z / CELL) * STRIDE) ?? OPEN
  }

  function surfaceHeight(s: Surface, x: number, z: number): number {
    const u = Math.abs(x - s.center.x) * 2 / s.size.x
    if (u > 1 || Math.abs(z - s.center.z) > s.size.z / 2) return FLOOR
    const profile = s.ridge ? clamp((1 - u) / 0.67, 0, 1) : 1
    return s.center.y + s.size.y * (profile - 0.5)
  }

  function top(x: number, z: number): Contact {
    let height = floorHeight(x, z)
    let slope = 0
    for (const s of surfaces(x, z)) {
      const y = surfaceHeight(s, x, z)
      if (y <= height) continue
      height = y
      const u = (x - s.center.x) * 2 / s.size.x
      slope = s.ridge && Math.abs(u) > 0.33 ? Math.sign(u) * s.size.y * 2 / (s.size.x * 0.67) : 0
    }
    return { point: Vector3.create(x, height + 0.07, z), normal: Vector3.normalize(Vector3.create(slope, 1, 0)) }
  }

  function foothold(x: number, z: number, body: Vector3): Contact {
    const safe = keepOnQuarry(x, z, QUARRY_RIM_WIDTH + 0.08)
    x = safe.x
    z = safe.z
    const ground = top(x, z)
    for (const s of surfaces(x, z)) {
      if (s.ridge || s.size.y < 1.12) continue
      const halfX = s.size.x / 2
      const halfZ = s.size.z / 2
      const dx = x - s.center.x
      const dz = z - s.center.z
      const gapX = Math.abs(dx) - halfX
      const gapZ = Math.abs(dz) - halfZ
      const gap = Math.max(gapX, gapZ)
      if (gap > 0.48 || gap < -0.72) continue
      const xFace = gapX > gapZ
      const normal = xFace ? Vector3.create(Math.sign(dx), 0, 0) : Vector3.create(0, 0, Math.sign(dz))
      if (Vector3.dot(Vector3.subtract(body, s.center), normal) <= 0) continue
      const y = clamp(body.y - 0.58, s.center.y - s.size.y * 0.5 + 0.15, s.center.y + s.size.y * 0.5 - 0.08)
      const point = Vector3.create(
        s.center.x + (xFace ? normal.x * (halfX + 0.06) : clamp(dx, -halfX + 0.08, halfX - 0.08)), y,
        s.center.z + (xFace ? clamp(dz, -halfZ + 0.08, halfZ - 0.08) : normal.z * (halfZ + 0.06))
      )
      if (Vector3.distance(point, body) < 4.1) return { point, normal }
    }
    return ground
  }

  function heightAt(x: number, z: number) {
    let height = floorHeight(x, z)
    for (const s of surfaces(x, z)) height = Math.max(height, surfaceHeight(s, x, z))
    return height
  }

  function walkHeight(x: number, z: number, margin = 0.53): number {
    const center = heightAt(x, z)
    return margin ? Math.max(center, heightAt(x - margin, z), heightAt(x + margin, z),
      heightAt(x, z - margin), heightAt(x, z + margin)) : center
  }

  function obstruction(point: Vector3, radius: number): boolean {
    return !inQuarry(point) || walkHeight(point.x, point.z, radius * 0.8) > point.y - radius
  }

  function clearPath(from: Vector3, to: Vector3, radius = 0.15) {
    const count = Math.ceil(Vector3.distance(from, to) / 0.65)
    for (let i = 1; i < count; i++) {
      if (obstruction(Vector3.lerp(from, to, i / count), radius)) return false
    }
    return true
  }

  function crystalGrip(crystal: HangingCrystal, side = 0): Contact {
    const tr = Transform.get(crystal.entity)
    // Grip the faceted bottom half of the GLB in its current, swaying pose.
    const offset = Vector3.create(tr.scale.x * side * 0.21, -tr.scale.y * 0.56, 0)
    return {
      point: Vector3.add(tr.position, Vector3.rotate(offset, tr.rotation)),
      normal: Vector3.rotate(Vector3.Down(), tr.rotation)
    }
  }

  return { stones, crystals, chargeCrystals, crystalGrip, foothold, walkHeight, obstruction, clearPath }
}

export type Arena = ReturnType<typeof readArena>

