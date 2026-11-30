import { Vector3 } from '@dcl/sdk/math'
import { clamp, flatDistance, inQuarry, type Arena, type HangingCrystal } from './arena'
import { type AirPose, type creature } from './creature'

const HANG_DROP = 2.28
const GROUND_CLEARANCE = 1.88
const smooth = (t: number) => t * t * (3 - 2 * t)
const withHeight = (at: Vector3, y: number) => Vector3.create(at.x, y, at.z)

interface Grip {
  crystal: HangingCrystal
  arms: [number, number]
}

interface Leap {
  from: Vector3
  to: Vector3
  height: number
  duration: number
  time: number
  grip?: Grip
  fromGrip?: Grip
}

interface Hanging {
  grip: Grip
  time: number
}

export function crystalVault(arena: Arena, boss: ReturnType<typeof creature>) {
  let leap: Leap | undefined
  let hanging: Hanging | undefined
  const visited = new Set<HangingCrystal>()

  function reset() {
    leap = hanging = undefined
    visited.clear()
  }

  function under(crystal: HangingCrystal) {
    const point = arena.crystalGrip(crystal).point
    return withHeight(point, point.y - HANG_DROP)
  }

  function arc(from: Vector3, to: Vector3, height: number, t: number) {
    const p = Vector3.lerp(from, to, t)
    p.y += Math.sin(Math.PI * t) * height
    return p
  }

  function clearArc(from: Vector3, to: Vector3, height: number) {
    const count = Math.max(10, Math.ceil(flatDistance(from, to) * 1.5))
    for (let i = 1; i <= count; i++) {
      const p = arc(from, to, height, i / count)
      if (!inQuarry(p, 3.65) || arena.obstruction(p, 1.06)) return false
    }
    return true
  }

  function findGrip(player: Vector3, chaining: boolean) {
    let choice: HangingCrystal | undefined
    let best = -Infinity
    for (const crystal of arena.crystals) {
      if (visited.has(crystal)) continue
      const target = under(crystal)
      const distance = flatDistance(boss.position, target)
      const climb = target.y - boss.position.y
      const ground = arena.walkHeight(target.x, target.z, 0)
      if (distance > (chaining ? 30 : 20) || climb > (chaining ? 10 : 15) || climb < -16 || target.y < ground + 2.65) continue
      const height = chaining ? 2.3 : 3.8
      if (!clearArc(boss.position, target, height)) continue
      const range = flatDistance(player, target)
      const score = -distance * 0.8 - Math.max(0, climb) * 0.37
        + Math.min(24, range) * 0.19 + (chaining && distance > 5 ? 1.4 : 0)
      if (score <= best) continue
      best = score
      choice = crystal
    }
    return choice
  }

  function leapTo(crystal: HangingCrystal, fromGrip?: Grip) {
    const from = Vector3.clone(boss.position)
    const to = under(crystal)
    const primary = boss.chooseArm(to, fromGrip?.arms[0])
    const secondary = boss.chooseArm(to, primary)
    leap = {
      from, to, height: fromGrip ? 2.3 : 3.8,
      duration: clamp(Vector3.distance(from, to) / 16.5 + 0.22, 0.62, 2.05),
      time: 0, fromGrip, grip: { crystal, arms: [primary, secondary] }
    }
    hanging = undefined
    visited.add(crystal)
  }

  function landingPoint(player: Vector3, distance: number, height: number, away: boolean) {
    const from = boss.position
    const bearing = Math.atan2(player.x - from.x, player.z - from.z) + (away ? Math.PI : 0)
    for (const reach of [distance, distance * 0.6, 2.6, 0]) {
      for (const angle of [0, 0.62, -0.62, 1.24, -1.24, Math.PI]) {
        const x = from.x + Math.sin(bearing + angle) * reach
        const z = from.z + Math.cos(bearing + angle) * reach
        const y = arena.walkHeight(x, z) + GROUND_CLEARANCE
        const target = Vector3.create(x, y, z)
        if (clearArc(from, target, height)) return target
      }
    }
    return withHeight(from, arena.walkHeight(from.x, from.z) + GROUND_CLEARANCE)
  }

  function drop(player: Vector3, hit = false) {
    const from = Vector3.clone(boss.position)
    const height = hit ? 0.24 : 0.93
    const to = landingPoint(player, hit ? 1.35 : 7.5, height, false)
    leap = {
      from, to, height, time: 0, fromGrip: hanging?.grip,
      duration: clamp(Math.sqrt(Math.max(0, from.y - to.y) * 2 / 16) + 0.12, 0.45, 1.65)
    }
    hanging = undefined
  }

  function start(player: Vector3, hop: boolean) {
    const crystal = findGrip(player, false)
    if (crystal) {
      leapTo(crystal)
      return true
    }
    if (!hop) return false
    const from = Vector3.clone(boss.position)
    const to = landingPoint(player, 8.75, 2.65, true)
    if (flatDistance(from, to) < 2.5) return false
    leap = { from, to, height: 2.65, time: 0, duration: 0.84 }
    return true
  }

  function grips(grip: Grip | undefined, a: number, b: number): NonNullable<AirPose['grips']> {
    return grip ? [
      { arm: grip.arms[0], contact: arena.crystalGrip(grip.crystal, -1), weight: a },
      { arm: grip.arms[1], contact: arena.crystalGrip(grip.crystal, 1), weight: b }
    ] : []
  }

  function step(dt: number, player: Vector3, stun: number): 'jump' | 'hanging' | 'caught' | 'landed' | undefined {
    if (hanging) {
      const { grip } = hanging
      hanging.time += dt
      if (hanging.time >= 0.84) {
        const next = visited.size < 3 ? findGrip(player, true) : undefined
        if (next) leapTo(next, grip)
        else drop(player)
      } else {
        const position = under(grip.crystal)
        position.x += Math.sin(hanging.time * 5) * 0.23
        position.z += Math.sin(hanging.time * 4) * 0.33
        boss.moveAir(dt, player, position)
        boss.render(-1, undefined, 0, stun, { tuck: 1, grips: grips(grip, 1, clamp(hanging.time * 7, 0, 1)) })
        return 'hanging'
      }
    }
    if (!leap) return undefined
    const current = leap
    current.time += dt
    const t = clamp(current.time / current.duration, 0, 1)
    const destination = current.grip ? under(current.grip.crystal) : current.to
    boss.moveAir(dt, player, arc(current.from, destination, current.height, t))
    if (t >= 1) {
      leap = undefined
      if (current.grip) {
        hanging = { grip: current.grip, time: 0 }
        boss.render(-1, undefined, 0, stun, { tuck: 1, grips: grips(current.grip, 1, 0) })
        return 'caught'
      }
      boss.plantFeet()
      boss.render(-1, undefined, 0, stun)
      visited.clear()
      return 'landed'
    }

    const takingOff = current.fromGrip || current.from.y > arena.walkHeight(current.from.x, current.from.z) + 3
      ? 1 : smooth(clamp(t * 5.7, 0, 1))
    const landing = !current.grip && t > 0.76
    const tuck = landing ? smooth(clamp((1 - t) / 0.24, 0, 1)) : takingOff
    const lettingGo = clamp(1 - t * 7, 0, 1)
    const catching = smooth(clamp((t - 0.7) / 0.3, 0, 1))
    const contacts = t < 0.18 ? grips(current.fromGrip, lettingGo, lettingGo)
      : t > 0.7 ? grips(current.grip, catching, catching * 0.4) : []
    boss.render(-1, undefined, 0, stun, { tuck, landing, grips: contacts })
    return 'jump'
  }

  return {
    active: () => leap !== undefined || hanging !== undefined,
    start, step, reset,
    interrupt: (player: Vector3) => { if (hanging || leap?.grip) drop(player, true) }
  }
}

