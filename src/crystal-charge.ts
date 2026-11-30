import { Vector3 } from '@dcl/sdk/math'
import { flatDistance, type Arena } from './arena'
import type { createEffects } from './effects'
import type { Cue } from './chiri-audio'

const HOLD_SECONDS = 1.15
const RECHARGE_SECONDS = 7
const RADIUS = 1.65

export function crystalCharge(arena: Arena, effects: ReturnType<typeof createEffects>,
  sound: (cue: Cue, position?: Vector3) => void) {
  const crystals = arena.chargeCrystals
    .filter(({ point }) => Math.abs(arena.walkHeight(point.x, point.z, 0) - point.y) < 0.45)
    .map(crystal => ({ ...crystal, cooldown: 0 }))
  let target: typeof crystals[number] | undefined
  let progress = 0
  let ready = false

  function update(dt: number, player: Vector3, inside: boolean) {
    let nearest: typeof target
    let closest = RADIUS
    for (const crystal of crystals) {
      if (crystal.cooldown > 0) {
        crystal.cooldown = Math.max(0, crystal.cooldown - dt)
        if (crystal.cooldown === 0) {
          effects.setCrystalSpent(crystal.entity, false)
          if (flatDistance(crystal.point, player) < 13) {
            effects.crystalRestored(crystal.point)
            sound('charge-restored', crystal.point)
          }
        }
      }
      if (!inside || ready || crystal.cooldown > 0) continue
      const distance = flatDistance(crystal.point, player)
      if (distance >= closest || Math.abs(player.y - crystal.point.y) > 0.65) continue
      nearest = crystal
      closest = distance
    }
    if (nearest !== target) {
      progress = 0
      if (nearest) sound('charge-start')
    }
    target = nearest
    if (target) {
      progress += dt
      if (progress >= HOLD_SECONDS) {
        target.cooldown = RECHARGE_SECONDS
        effects.setCrystalSpent(target.entity, true)
        effects.crystalCharged(target.point, player)
        sound('charge-ready')
        ready = true
        target = undefined
        progress = 0
      }
    }
    effects.chargeAura(ready ? 1 : progress / HOLD_SECONDS, ready)
    return { ready, progress: progress / HOLD_SECONDS }
  }

  function consume() {
    if (!ready) return false
    ready = false
    effects.hideChargeAura()
    return true
  }

  function reset() {
    for (const crystal of crystals) {
      if (crystal.cooldown > 0) effects.setCrystalSpent(crystal.entity, false)
      crystal.cooldown = 0
    }
    ready = false
    target = undefined
    progress = 0
    effects.hideChargeAura()
  }

  return { update, consume, reset }
}
