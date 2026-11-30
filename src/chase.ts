import { engine, InputAction, InputModifier, inputSystem, PointerEventType, PointerLock, Transform } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'
import { isMobile } from '@dcl/sdk/platform'
import { movePlayerTo } from '~system/RestrictedActions'
import { clamp, flatDistance, inQuarry, NEST, SPAWN, type Arena, type Contact, type QuarryStone } from './arena'
import { creature, fleeSpeed } from './creature'
import { createEffects } from './effects'
import { crystalVault } from './vault'
import { createAudio } from './chiri-audio'
import { createPortals } from './portals'
import { dodgeHeading } from './boss-defense'
import { PORTAL_SHUTDOWN_AT, victoryCamera, victoryFade } from './victory-camera'
import { ABSORB_AT, CELEBRATE_AT, ENTER_EXIT_AT, SHOW_EXIT_AT, VICTORY_LENGTH, WALK_AT,
  WHITE_AT, WIDE_AT, victoryFinale } from './victory-finale'
import { BOSS_HP, BOSS_HIT_DAMAGE, CHARGED_DAMAGE, PLAYER_HP, ROCK_DAMAGE } from './combat-rules'
import { crystalCharge } from './crystal-charge'
import { createLeaderboard, type RunResult } from './leaderboard'

export { BOSS_HP } from './combat-rules'
const PICKUP_RADIUS = 1.8
const BOSS_REACH = 4.2
const GRAVITY = 14
const THROW_WINDUP = 0.88
const FIXED_STEP = 1 / 30
const INTRO_SECONDS = 4.5
const UP = Vector3.Up()
const STILL = { mode: 'still', speed: 0 } as const
const ROCK_CARRY_OFFSET = Vector3.create(0.56, 1.03, 0.29)

type Phase = 'menu' | 'leaderboard' | 'playing' | 'paused' | 'victory' | 'lost' | 'won'
type Behavior = 'flee' | 'approach' | 'grabbing' | 'windup' | 'lunge' | 'recover'
type Signal = Behavior | 'throw' | 'hit' | 'outside' | 'jump' | 'hanging' | 'dodge'

export interface ChaseHud {
  phase: Phase
  suspended: boolean
  health: number
  bossHealth: number
  healthTrail: number
  bossHealthTrail: number
  bossFury: number
  distance: number
  flash: number
  signal: Signal
  armed: boolean
  pickup: boolean
  bossHit: boolean
  cinemaFade: number
  cinemaWhite: number
  resultTime: number
  implosion?: number
  introRemaining: number
  farewell: boolean
  chargeReady: boolean
  chargeProgress: number
  result?: RunResult
}

interface Attack {
  stone: QuarryStone
  arm: number
  from: Contact
  aim: Vector3
  lifted: boolean
}

interface Lunge {
  arm: number
  from: Contact
  heading: number
  hit: boolean
}

interface Projectile {
  owner: 'player' | 'boss'
  stone: QuarryStone
  position: Vector3
  launchPoint: Vector3
  velocity: ReturnType<typeof Vector3.create>
  age: number
  dropping: boolean
  charged: boolean
}

const direction = (from: Vector3, to: Vector3) => Math.atan2(to.x - from.x, to.z - from.z)
const atHeight = (position: Vector3, height: number) => Vector3.create(position.x, height, position.z)

export function startChase(arena: Arena) {
  const audio = createAudio()
  let stepSoundDelay = 0
  let portalSoundDelay = 0
  const boss = creature(arena, point => {
    if (stepSoundDelay <= 0) {
      audio.play('boss-step', point, 0.12)
      stepSoundDelay = 0.13
    }
  })
  const effects = createEffects()
  const portalField = createPortals(arena, {
    travel: (from, to) => {
      audio.play('portal-travel')
      effects.portalCollapse(from, .52)
      effects.arrival(to)
    },
    open: point => audio.play('portal-open', hud.phase === 'victory' ? undefined : point),
    dim: (point, exit) => {
      effects.portalCollapse(point)
      if (hud.phase !== 'victory') {
        audio.play('portal-close', point, .16)
      } else if (exit || portalSoundDelay <= 0) {
        audio.play(exit ? 'portal-shutdown' : 'portal-close', undefined, .16)
        portalSoundDelay = .18
      }
    }
  })
  const vault = crystalVault(arena, boss)
  const finale = victoryCamera(arena)
  const ending = victoryFinale(arena, effects, portalField)
  const charge = crystalCharge(arena, effects, audio.play)
  const leaderboard = createLeaderboard()
  const hud: ChaseHud = {
    phase: 'menu', suspended: false, health: PLAYER_HP, bossHealth: BOSS_HP, distance: 0,
    healthTrail: PLAYER_HP, bossHealthTrail: BOSS_HP, bossFury: 0,
    flash: 0, signal: 'flee', armed: false, pickup: false, bossHit: false, cinemaFade: 0,
    cinemaWhite: 0, resultTime: 0, introRemaining: 0, farewell: false, chargeReady: false, chargeProgress: 0
  }
  const projectiles: Projectile[] = []
  const playerVelocity = Vector3.Zero()
  let held: QuarryStone | undefined
  let attack: Attack | undefined
  let lunge: Lunge | undefined
  let behavior: Behavior = 'flee'
  let stateTime = 0
  let cycle = 0
  let invulnerability = 0
  let impact = 0
  let bossStun = 0
  let shotNotice = 0
  let pickupDelay = 0
  let pickupNotice = 0
  let vaultDelay = 3.6
  let endTime = 0
  let victoryAvatarAt: number | undefined
  let victoryRecoveryDelay = 0
  let roundTime = 0
  let shots = 0
  let hits = 0
  let chargedHits = 0
  let collapseTime = 0
  let inAir = false
  let lastPlayer: Vector3 | undefined
  let buffer = 0
  let dodge: { heading: number; left: number } | undefined
  let dodgeCooldown = 0
  let previousInput: ReturnType<typeof InputModifier.getOrNull> = null

  PointerLock.createOrReplace(engine.CameraEntity, { isPointerLocked: false })

  function restore(stone: QuarryStone) {
    stone.state = 'available'
    stone.cooldown = 0
    const transform = Transform.getMutable(stone.entity)
    transform.parent = engine.RootEntity
    transform.position = Vector3.clone(stone.home)
    transform.rotation = { ...stone.rotation }
  }

  function resetRocks() {
    held = undefined
    attack = undefined
    lunge = undefined
    projectiles.length = 0
    charge.reset()
    for (const stone of arena.stones) restore(stone)
  }

  function begin() {
    if (hud.phase !== 'menu' && hud.phase !== 'lost') return
    if (hud.suspended) {
      resume()
      return
    }
    const player = Transform.getOrNull(engine.PlayerEntity)?.position
    const respawn = hud.phase !== 'menu' || (player !== undefined && (player.y < -0.5 || flatDistance(player, SPAWN) > 5))
    Object.assign(hud, { phase: 'playing', health: PLAYER_HP, bossHealth: BOSS_HP, flash: 0, signal: 'flee',
      healthTrail: PLAYER_HP, bossHealthTrail: BOSS_HP, bossFury: 0,
      armed: false, pickup: false, bossHit: false, cinemaFade: 0, cinemaWhite: 0, introRemaining: INTRO_SECONDS, farewell: false,
      chargeReady: false, chargeProgress: 0, result: undefined })
    resetRocks()
    portalField.reset()
    effects.reset()
    vault.reset()
    audio.setMusic('combat')
    audio.play('menu-confirm')
    PointerLock.createOrReplace(engine.CameraEntity, { isPointerLocked: !isMobile() })
    invulnerability = impact = bossStun = shotNotice = cycle = 0
    pickupDelay = pickupNotice = endTime = roundTime = shots = hits = chargedHits = collapseTime = stepSoundDelay = 0
    inAir = false
    vaultDelay = 3.6
    lastPlayer = undefined
    playerVelocity.x = playerVelocity.z = 0
    dodge = undefined
    dodgeCooldown = 1.10
    boss.reset()
    change('flee')
    if (respawn) void movePlayerTo({ newRelativePosition: SPAWN, cameraTarget: NEST })
      .catch(error => console.error('[Chiri] Could not return to entrance', error))
  }

  function pause() {
    if (hud.phase !== 'playing' || hud.health <= 0 || hud.bossHealth <= 0) return
    hud.phase = 'paused'
    hud.suspended = true
    previousInput = InputModifier.getOrNull(engine.PlayerEntity)
    InputModifier.createOrReplace(engine.PlayerEntity, { mode: InputModifier.Mode.Standard({ disableAll: true }) })
    PointerLock.createOrReplace(engine.CameraEntity, { isPointerLocked: false })
    audio.setMusic('quiet')
    audio.play('menu-confirm')
  }

  function resume() {
    if (!hud.suspended || (hud.phase !== 'paused' && hud.phase !== 'menu')) return
    hud.phase = 'playing'
    hud.suspended = false
    if (previousInput) InputModifier.createOrReplace(engine.PlayerEntity, previousInput)
    else InputModifier.deleteFrom(engine.PlayerEntity)
    previousInput = null
    lastPlayer = undefined
    playerVelocity.x = playerVelocity.z = 0
    buffer = 0
    PointerLock.createOrReplace(engine.CameraEntity, { isPointerLocked: !isMobile() })
    audio.setMusic('combat')
    audio.play('menu-confirm')
  }

  function backToMenu() {
    if (hud.phase === 'leaderboard') {
      hud.phase = 'menu'
      audio.play('menu-confirm')
      return
    }
    if (hud.phase !== 'paused' && hud.phase !== 'won' && hud.phase !== 'lost') return
    if (hud.phase === 'won') {
      finale.release()
    }
    if (!hud.suspended) {
      resetRocks()
      portalField.reset()
      vault.reset()
      effects.reset()
      boss.reset()
    }
    audio.setMusic('menu')
    audio.play('menu-confirm')
    hud.phase = 'menu'
  }

  function startVictory(player: Vector3) {
    hud.phase = 'victory'
    victoryAvatarAt = undefined
    victoryRecoveryDelay = 0
    hud.armed = false
    if (held) {
      restore(held)
      held = undefined
    }
    hud.cinemaFade = 1
    const profile = getPlayer()
    const durationMs = Math.max(1, Math.round(roundTime * 1000))
    const result: RunResult = {
      player: profile?.name || 'Explorer', durationMs, shots, hits, chargedHits, health: hud.health,
      score: hits * 150 + hud.health * 8 + Math.max(0, 1200 - Math.floor((durationMs * 3 + 50) / 100)),
      save: profile?.isGuest ? 'guest' : 'saving'
    }
    hud.result = result
    leaderboard.save(result)
    audio.setMusic('quiet')
    portalField.prepareShutdown()
    charge.reset()
    ending.start(player)
    finale.start(player, boss.position)
  }

  function openLeaderboard() {
    if (hud.phase !== 'menu') return
    hud.phase = 'leaderboard'
    leaderboard.refresh()
    audio.play('menu-confirm')
  }

  function finishVictory(skipped = false) {
    if (hud.phase !== 'victory') return
    hud.cinemaFade = 0
    hud.implosion = undefined
    hud.farewell = false
    hud.cinemaWhite = skipped ? 0 : 1
    hud.resultTime = 0
    hud.phase = 'won'
    if (skipped) {
      if (collapseTime < 1.72) boss.collapse(FIXED_STEP, 1)
      audio.stop('finale-pull')
      audio.play('victory', undefined, 0)
    }
    ending.finish()
    portalField.hideAll()
    effects.reset()
  }

  function change(next: Behavior) {
    behavior = next
    stateTime = 0
  }

  function nearestStone(origin: Vector3, max: number, reachFrom = origin) {
    let nearest: QuarryStone | undefined
    let best = max
    for (const stone of arena.stones) {
      if (stone.state !== 'available') continue
      const range = Vector3.distance(stone.home, origin)
      if (range >= best || !arena.clearPath(reachFrom, stone.home, 0.08)) continue
      nearest = stone
      best = range
    }
    return nearest
  }

  function pickup(player: Vector3) {
    if (held || pickupDelay > 0) return
    const chest = Vector3.add(player, Vector3.create(0, 0.85, 0))
    held = nearestStone(chest, PICKUP_RADIUS)
    if (!held) return
    held.state = 'reserved'
    const rock = Transform.getMutable(held.entity)
    rock.parent = engine.PlayerEntity
    rock.position = Vector3.clone(ROCK_CARRY_OFFSET)
    rock.rotation = Quaternion.fromEulerDegrees(10, 15, 13)
    audio.play('pickup')
    effects.burst('launch', held.home, 0.95)
    hud.armed = true
    hud.pickup = true
    pickupNotice = 1.35
  }

  function aimDirection() {
    const camera = Transform.getOrNull(engine.CameraEntity)
    return camera ? Vector3.rotate(Vector3.Forward(), camera.rotation) : Vector3.Forward()
  }

  function throwHeld(player: Vector3) {
    if (hud.phase !== 'playing' || hud.health <= 0 || hud.bossHealth <= 0 || !held || !inQuarry(player)) return
    const forward = aimDirection()
    const chest = Vector3.add(player, Vector3.create(0, 1.10, 0))
    const rotation = Transform.getOrNull(engine.PlayerEntity)?.rotation ?? Quaternion.Identity()
    const carry = Vector3.add(player, Vector3.rotate(ROCK_CARRY_OFFSET, rotation))
    const hand = arena.obstruction(carry, held.size * 0.38) ? chest : carry
    const camera = Transform.getOrNull(engine.CameraEntity)?.position ?? chest
    const target = Vector3.clone(boss.position)
    const cameraToBoss = Vector3.subtract(target, camera)
    const range = Vector3.length(cameraToBoss)
    const tracked = range < 34 && Vector3.dot(Vector3.normalize(cameraToBoss), forward) > 0.94 &&
      arena.clearPath(hand, target, 0.25)
    const speed = 31
    const time = clamp(flatDistance(hand, target) / speed, 0.16, 1.05)
    const focus = tracked
      ? Vector3.add(target, Vector3.scale(boss.velocity, time * 0.78))
      : Vector3.add(camera, Vector3.scale(forward, 26))
    const velocity = tracked
      ? Vector3.scale(Vector3.subtract(focus, hand), 1 / time)
      : Vector3.scale(Vector3.normalize(Vector3.subtract(focus, hand)), speed)
    velocity.y += GRAVITY * (tracked ? time : 0.5) * 0.5
    const powered = charge.consume()
    hud.chargeReady = false
    launch('player', held, hand, velocity, powered)
    shots++
    audio.play(powered ? 'charge-throw' : 'player-throw')
    const flare = Vector3.add(hand, Vector3.scale(forward, 0.5))
    if (powered) effects.chargedStrike(flare, false)
    else effects.burst('launch', flare, 1.75)
    held = undefined
    pickupDelay = 0.35
    hud.armed = false
  }

  function launch(owner: Projectile['owner'], stone: QuarryStone, hand: Vector3, velocity: Projectile['velocity'], charged = false) {
    stone.state = 'flying'
    const transform = Transform.getMutable(stone.entity)
    transform.parent = engine.RootEntity
    transform.position = hand
    const rock = { owner, stone, position: hand, launchPoint: hand, velocity, age: 0, dropping: false, charged }
    projectiles.push(rock)
    if (charged) effects.comet(rock, hand, velocity)
  }

  function hitPlayer(kind: 'avatar-hit' | 'tentacle-hit') {
    if (invulnerability > 0) return
    hud.health = Math.max(0, hud.health - BOSS_HIT_DAMAGE)
    impact = 0.4
    invulnerability = 0.95
    audio.play(kind, undefined, 0.075)
  }

  function hitBoss(player: Vector3, charged: boolean) {
    const before = hud.bossHealth
    hud.bossHealth = Math.max(0, hud.bossHealth - (charged ? CHARGED_DAMAGE : ROCK_DAMAGE))
    if (before > 100 && hud.bossHealth <= 100 && hud.bossHealth > 0) {
      hud.bossFury = 7
      vaultDelay = .18
      audio.play('warning', boss.position)
      effects.burst('warn', atHeight(boss.position, boss.position.y + 1), 4.8)
    }
    hits++
    if (charged) chargedHits++
    audio.play(charged ? 'charge-hit' : 'boss-hit')
    bossStun = 0.7
    dodge = undefined
    vault.interrupt(player)
    if (attack) {
      restore(attack.stone)
      boss.releaseArm(attack.arm, attack.from)
      attack = undefined
    }
    if (lunge) {
      boss.releaseArm(lunge.arm, boss.armContact(lunge.arm))
      lunge = undefined
    }
    change('recover')
  }

  function land(projectile: Projectile, at: Vector3) {
    const { stone, owner } = projectile
    const height = arena.walkHeight(at.x, at.z, 0)
    const transform = Transform.getMutable(stone.entity)
    transform.position = atHeight(at, height + stone.size * 0.45)
    transform.rotation = Quaternion.fromEulerDegrees(18, 22, 30)
    stone.state = 'reset'
    stone.cooldown = 2.6
    audio.play('stone-impact', owner === 'player' ? undefined : transform.position, 0.14)
    if (projectile.charged) {
      effects.endComet(projectile)
      if (!projectile.dropping) effects.chargedStrike(transform.position, true)
    } else effects.burst('impact', transform.position, projectile.dropping ? 1.18 : 1.85)
    effects.ripple(atHeight(at, height + 0.10), owner, false)
  }

  function bounce(projectile: Projectile, where: Vector3, againstWall: boolean) {
    if (projectile.charged) effects.endComet(projectile)
    projectile.dropping = true
    projectile.position = where
    const v = projectile.velocity
    const damp = againstWall ? -0.17 : 0.22
    v.x *= damp
    v.z *= damp
    v.y = clamp(Math.abs(v.y) * 0.2 + 1.05, 1.05, 2.15)
    Transform.getMutable(projectile.stone.entity).position = where
  }

  function fall(projectile: Projectile, to: Vector3): boolean {
    const before = projectile.position
    const radius = projectile.stone.size * 0.45
    const surface = arena.walkHeight(to.x, to.z, 0)
    if (!inQuarry(to) || (to.y - radius < surface && surface > arena.walkHeight(before.x, before.z, 0) + 0.18
      && before.y - radius < surface)) {
      to = atHeight(before, to.y)
      projectile.velocity.x = projectile.velocity.z = 0
    }
    if (to.y <= arena.walkHeight(to.x, to.z, 0) + radius) {
      land(projectile, to)
      return true
    }
    projectile.position = to
    const tr = Transform.getMutable(projectile.stone.entity)
    tr.position = to
    tr.rotation = Quaternion.fromEulerDegrees(285 * projectile.age, 150 * projectile.age, 74 * projectile.age)
    return false
  }

  function fly(dt: number, player: Vector3, inside: boolean) {
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const projectile = projectiles[i]
      const from = projectile.position
      const v = projectile.velocity
      const to = Vector3.add(from, Vector3.scale(v, dt))
      to.y -= GRAVITY * dt * dt * 0.5
      v.y -= GRAVITY * dt
      projectile.age += dt

      if (projectile.dropping) {
        if (fall(projectile, to)) projectiles.splice(i, 1)
        continue
      }

      const radius = projectile.stone.size * 0.4
      const samples = Math.max(1, Math.ceil(Vector3.distance(from, to) / 0.21))
      let finished = false
      for (let s = 1; s <= samples; s++) {
        const sample = Vector3.lerp(from, to, s / samples)
        const blocked = arena.obstruction(sample, radius) || projectile.age > 3
        const center = projectile.owner === 'player' ? boss.position
          : atHeight(player, clamp(sample.y, player.y + 0.34, player.y + 1.43))
        const hit = !blocked && hud.health > 0 && hud.bossHealth > 0 && (projectile.owner === 'player'
          ? Vector3.distance(sample, center) < radius + 1.30
          : inside && Vector3.distance(sample, center) < radius + 0.4)
        if (!blocked && !hit) continue
        if (hit) {
          if (projectile.owner === 'player') hitBoss(player, projectile.charged)
          else hitPlayer('avatar-hit')
          if (projectile.charged) effects.chargedStrike(sample, true)
          else effects.burst('shock', sample, 2.6)
          bounce(projectile, sample, false)
        } else {
          const height = arena.walkHeight(sample.x, sample.z, radius * 0.8)
          if (inQuarry(sample) && v.y <= 0 && sample.y + radius + 0.26 >= height && sample.y <= height + radius + 0.15) {
            land(projectile, sample)
            projectiles.splice(i, 1)
          } else {
            audio.play('stone-impact', projectile.owner === 'player' ? undefined : sample, 0.12)
            if (projectile.charged) effects.chargedStrike(sample, true)
            else effects.burst('impact', sample, 1.55)
            bounce(projectile, Vector3.lerp(from, to, (s - 1) / samples), true)
          }
        }
        finished = true
        break
      }
      if (finished) continue
      projectile.position = to
      if (projectile.charged) {
        effects.comet(projectile, to, v)
        const tail = Vector3.lerp(from, to, .35)
        effects.cometTrail(tail, Vector3.distance(tail, projectile.launchPoint))
      } else if (Math.floor(projectile.age * 17) > Math.floor((projectile.age - dt) * 17)) effects.trail(from, projectile.owner)
      const transform = Transform.getMutable(projectile.stone.entity)
      transform.position = to
      transform.rotation = Quaternion.fromEulerDegrees(490 * projectile.age, 270 * projectile.age, 200 * projectile.age)
    }
  }

  function taunt() {
    audio.play('warning', boss.position)
    effects.burst('warn', Vector3.add(boss.position, Vector3.create(0, 2.1, 0)), 2.6, () => boss.position)
  }

  function startThrow(stone: QuarryStone, player: Vector3) {
    const arm = boss.chooseArm(stone.home)
    stone.state = 'reserved'
    attack = { stone, arm, from: boss.armContact(arm), aim: Vector3.clone(player), lifted: false }
    change('grabbing')
    taunt()
  }

  function grip(current: Attack, player: Vector3): Contact {
    const { stone, from, aim, arm } = current
    if (stateTime < 0.32) {
      const t = stateTime / 0.32
      return { point: Vector3.lerp(from.point, stone.home, t * t * (3 - 2 * t)), normal: UP }
    }
    if (!current.lifted) {
      audio.play('pickup', stone.home, 0.16)
      current.lifted = true
    }
    const dir = Vector3.normalize(Vector3.create(aim.x - boss.position.x, 0, aim.z - boss.position.z))
    const rear = Vector3.add(boss.position, Vector3.scale(dir, -1.8))
    rear.y += 1.08
    const release = Vector3.add(boss.position, Vector3.scale(dir, 1.9))
    release.y += 0.65
    const t = clamp((stateTime - 0.68) / (THROW_WINDUP - 0.68), 0, 1)
    const hand = stateTime < 0.68
      ? Vector3.lerp(stone.home, rear, Math.sin((stateTime - 0.32) / 0.36 * Math.PI / 2))
      : Vector3.lerp(rear, release, t * t)
    hand.y += Math.sin(Math.PI * t) * 0.5
    Transform.getMutable(stone.entity).position = hand
    Transform.getMutable(stone.entity).rotation = Quaternion.fromEulerDegrees(stateTime * 220, stateTime * 130, stateTime * 70)
    if (stateTime >= THROW_WINDUP) {
      const target = Vector3.add(player, Vector3.scale(playerVelocity, 0.22))
      target.y = player.y + 0.96
      const flight = clamp(flatDistance(hand, target) / 16, 0.35, 1.32)
      const velocity = Vector3.scale(Vector3.subtract(target, hand), 1 / flight)
      velocity.y += GRAVITY * flight * 0.5
      launch('boss', stone, hand, velocity)
      audio.play('boss-throw')
      effects.burst('warn', hand, 1.6)
      boss.releaseArm(arm, { point: hand, normal: UP })
      attack = undefined
      shotNotice = 0.7
      change('recover')
    }
    return { point: hand, normal: UP }
  }

  function startLunge(player: Vector3) {
    const arm = boss.chooseArm(player)
    lunge = { arm, from: boss.armContact(arm), heading: direction(boss.position, player), hit: false }
    change('windup')
    taunt()
  }

  function updateDodge(dt: number, player: Vector3, chest: Vector3) {
    dodgeCooldown -= dt
    if (!dodge && dodgeCooldown <= 0 && (behavior === 'flee' || behavior === 'approach')) {
      const heading = dodgeHeading(arena, boss.position, boss.velocity, chest, projectiles)
      if (heading !== undefined) {
        dodge = { heading, left: 0.36 }
        dodgeCooldown = 2.55
        audio.play('tentacle-swing', boss.position, 0.08)
        effects.burst('launch', boss.position, 1.74)
      }
    }
    if (!dodge) return false
    boss.move(dt, player, { mode: 'dash', speed: 11.55, heading: dodge.heading })
    boss.walk(dt)
    boss.render()
    hud.signal = 'dodge'
    dodge.left -= dt
    if (dodge.left <= 0) dodge = undefined
    return true
  }

  function lungeClaw(dash: Lunge) {
    const extending = behavior === 'lunge'
    const reach = extending ? 2 + Math.sin(Math.PI * clamp(stateTime / 0.47, 0, 1)) * 1.45 : 1.42
    const point = Vector3.add(boss.position, Vector3.create(Math.sin(dash.heading) * reach,
      extending ? -0.65 : 1.1, Math.cos(dash.heading) * reach))
    return { point: extending ? point : Vector3.lerp(dash.from.point, point, clamp(stateTime / 0.35, 0, 1)), normal: UP }
  }

  function updateBoss(dt: number, player: Vector3, inside: boolean) {
    stateTime += dt
    const furious = hud.bossFury > 0
    const range = flatDistance(boss.position, player)
    const chest = Vector3.add(player, Vector3.create(0, 0.95, 0))
    hud.distance = range

    if (vault.active()) {
      advanceVault(dt * (furious ? 1.6 : 1), player)
      if (!inside) hud.signal = 'outside'
      return
    }

    if (!inside) {
      boss.move(dt, player, STILL)
      boss.walk(dt)
      boss.render()
      hud.signal = 'outside'
      return
    }

    if (!furious && updateDodge(dt, player, chest)) return

    vaultDelay -= dt
    if (vaultDelay <= 0 && (furious ? !attack && !lunge : behavior === 'flee' && stateTime >= .33 && range < 35)) {
      if (vault.start(player, furious || range < 9)) {
        vaultDelay = furious ? .55 : 8.2
        effects.burst('launch', atHeight(boss.position, boss.position.y - 1.0), 2.2)
        advanceVault(dt, player)
        return
      }
      vaultDelay = 0.45
    }

    const retreatLength = cycle === 0 ? 1.57 : range > 19 ? 1.04 : 1.90
    if (behavior === 'flee' && stateTime >= retreatLength) {
      cycle++
      change('approach')
    }
    let ammoTarget: Vector3 | undefined
    if (behavior === 'approach') {
      const visible = range < 15 && arena.clearPath(boss.position, chest, 0.26)
      const canLunge = visible && range < 6.7 && Math.abs(chest.y - boss.position.y) < 1.65
      const preferThrow = range > 8.1 || (range > 5.5 && cycle % 3 === 1)
      if (visible && preferThrow && stateTime < 3.65) {
        const ammo = nearestStone(boss.position, 10)
        if (ammo && Vector3.distance(ammo.home, boss.position) < BOSS_REACH) startThrow(ammo, player)
        else if (ammo && flatDistance(ammo.home, player) <= range + 1.0) ammoTarget = ammo.home
      }
      if (behavior === 'approach' && canLunge) startLunge(player)
      else if (behavior === 'approach' && stateTime > 9.5) change('flee')
    }
    if (behavior === 'windup' && stateTime < 0.27 && lunge && arena.clearPath(boss.position, chest, 0.21)) {
      const angle = direction(boss.position, Vector3.add(player, Vector3.scale(playerVelocity, 0.15))) - lunge.heading
      lunge.heading += Math.atan2(Math.sin(angle), Math.cos(angle)) * 0.22
    }
    if (behavior === 'windup' && stateTime >= 0.55 && lunge) {
      change('lunge')
      audio.play('tentacle-swing', boss.position)
      effects.burst('warn', boss.position, 2.3)
    }
    if (behavior === 'recover' && bossStun <= 0 && stateTime > 0.8) change('flee')

    switch (behavior) {
      case 'flee':
        boss.move(dt, player, { mode: 'flee', speed: fleeSpeed(range), coverFrom: held && range < 22 ? chest : undefined })
        break
      case 'approach': {
        const predicted = Vector3.add(player, Vector3.scale(playerVelocity, 0.26))
        const target = ammoTarget ?? (inQuarry(predicted, 2) ? predicted : player)
        boss.move(dt, player, { mode: 'approach', speed: clamp(range * 1.34, 3.35, 9.4), target })
        break
      }
      case 'lunge':
        boss.move(dt, player, { mode: 'dash', speed: 15.1, heading: lunge?.heading })
        break
      default:
        boss.move(dt, player, STILL)
    }

    let arm = -1
    let contact: Contact | undefined
    if (attack) {
      arm = attack.arm
      contact = grip(attack, player)
      if (!attack) arm = -1
    }
    if (lunge) {
      arm = lunge.arm
      contact = lungeClaw(lunge)
      if (behavior === 'lunge' && !lunge.hit && (Vector3.distance(contact.point, chest) < 1.2 ||
        Vector3.distance(boss.position, chest) < 1.58) && arena.clearPath(boss.position, chest, 0.18)) {
        lunge.hit = true
        hitPlayer('tentacle-hit')
        effects.burst('shock', chest, 2)
        effects.ripple(atHeight(player, arena.walkHeight(player.x, player.z, 0) + 0.10), 'boss', true)
      }
      if (behavior === 'lunge' && stateTime >= 0.47) {
        boss.releaseArm(arm, contact)
        lunge = undefined
        arm = -1
        change('recover')
      }
    }
    boss.walk(dt, arm)
    boss.render(arm, contact, arm >= 0 ? clamp(stateTime * 1.25 + 0.28, 0, 1) : 0, bossStun / 0.7)
    hud.signal = bossStun > 0 ? 'hit' : shotNotice > 0 && behavior === 'recover' ? 'throw' : behavior
  }

  function advanceVault(dt: number, player: Vector3) {
    const phase = vault.step(dt, player, bossStun / 0.7)
    if (phase === 'jump' && !inAir && hud.bossHealth > 0) audio.play('boss-jump')
    inAir = phase === 'jump'
    if (phase === 'caught') {
      audio.play('crystal-catch', atHeight(boss.position, boss.position.y + 2.15))
      effects.burst('launch', atHeight(boss.position, boss.position.y + 2.15), 2.3)
    }
    if (phase === 'landed') {
      audio.play('boss-land', boss.position)
      const floor = arena.walkHeight(boss.position.x, boss.position.z, 0)
      effects.ripple(atHeight(boss.position, floor + 0.10), 'boss', false)
      cycle++
      change(bossStun > 0 ? 'recover' : 'approach')
    }
    hud.signal = bossStun > 0 ? 'hit' : phase === 'hanging' || phase === 'caught' ? 'hanging' : phase === 'landed' ? behavior : 'jump'
  }

  function updateVictory(dt: number, player: Vector3) {
    const previousTime = endTime
    endTime += dt
    const crossed = (time: number) => previousTime < time && endTime >= time
    hud.cinemaFade = victoryFade(endTime)
    portalSoundDelay -= dt
    if (crossed(PORTAL_SHUTDOWN_AT)) {
      portalField.shutdown()
      audio.play('portal-shutdown', undefined, 0)
    }
    portalField.update(dt, player, false)
    if (victoryAvatarAt === undefined && portalField.shutdownComplete()) victoryAvatarAt = endTime + 2
    const avatarTime = endTime - (victoryAvatarAt ?? Infinity)
    const previousAvatarTime = previousTime - (victoryAvatarAt ?? Infinity)
    const crossedAvatar = (time: number) => previousAvatarTime < time && avatarTime >= time
    if (avatarTime >= VICTORY_LENGTH) {
      finishVictory()
      return
    }
    if (crossedAvatar(SHOW_EXIT_AT)) ending.stage(player)
    if (avatarTime < ABSORB_AT) fly(dt, player, inQuarry(player))
    if (vault.active()) advanceVault(dt, player)
    else if (collapseTime < 1.72) {
      if (collapseTime === 0) {
        audio.play('boss-death', undefined, 0)
      }
      const previousCollapse = collapseTime
      collapseTime += dt
      boss.collapse(dt, collapseTime / 1.72)
      if (previousCollapse < 1.02 && collapseTime >= 1.02) effects.defeat(() => boss.position)
    }
    if (crossedAvatar(CELEBRATE_AT)) {
      ending.celebrate()
      audio.play('victory', undefined, 0)
      audio.play('farewell', undefined, 0)
    }
    hud.farewell = avatarTime >= CELEBRATE_AT && avatarTime < WALK_AT
    if (crossedAvatar(WALK_AT)) ending.walk()
    if (avatarTime >= WALK_AT && previousAvatarTime < ENTER_EXIT_AT) {
      const step = .43
      if (Math.floor((avatarTime - WALK_AT + .25) / step) > Math.floor((previousAvatarTime - WALK_AT + .25) / step)) {
        audio.play('avatar-step')
      }
    }
    if (crossedAvatar(ENTER_EXIT_AT)) {
      ending.enter()
      audio.play('portal-travel')
    }
    if (crossedAvatar(WIDE_AT)) ending.prepareAbsorb()
    if (crossedAvatar(ABSORB_AT)) audio.play('finale-pull', undefined, 0)
    if (avatarTime >= ABSORB_AT && hud.implosion !== 1) {
      hud.implosion = clamp((avatarTime - ABSORB_AT) / (WHITE_AT - ABSORB_AT), 0, 1)
      ending.absorb(hud.implosion)
      if (crossedAvatar(WHITE_AT - .32)) {
        effects.whiteBurst(ending.center)
        audio.play('finale-flash', undefined, 0)
      }
    }
    finale.update(endTime, avatarTime, ending.frame(player), boss.position)
  }

  function update(dt: number, player: Vector3) {
    if (hud.phase === 'victory' || hud.phase === 'won') {
      victoryRecoveryDelay -= dt
      if (victoryRecoveryDelay <= 0 && (player.y < -.3 || !inQuarry(player, .08))) {
        victoryRecoveryDelay = 1.2
        void movePlayerTo({ newRelativePosition: SPAWN })
          .catch(error => console.error('[Chiri] Could not return to the platform', error))
      }
    }
    if (hud.phase === 'won') {
      hud.cinemaWhite = Math.max(0, hud.cinemaWhite - dt * 2.4)
      hud.resultTime += dt
      return
    }
    audio.update(dt)
    if (hud.suspended) return
    effects.update(dt)
    hud.healthTrail = Math.max(hud.health, hud.healthTrail - PLAYER_HP * dt * 1.25)
    hud.bossHealthTrail = Math.max(hud.bossHealth, hud.bossHealthTrail - BOSS_HP * dt * 1.25)
    stepSoundDelay -= dt
    if (hud.phase === 'victory') {
      updateVictory(dt, player)
      return
    }
    if (hud.phase !== 'playing') {
      if (vault.active()) {
        advanceVault(dt, player)
        return
      }
      boss.move(dt, player, STILL)
      boss.walk(dt)
      boss.render()
      return
    }
    hud.introRemaining = Math.max(0, hud.introRemaining - dt)
    const inside = inQuarry(player) && player.y >= -1
    for (const stone of arena.stones) {
      if (stone.state !== 'reset') continue
      stone.cooldown -= dt
      if (stone.cooldown <= 0) restore(stone)
    }
    invulnerability -= dt
    impact = Math.max(0, impact - dt)
    bossStun = Math.max(0, bossStun - dt)
    shotNotice -= dt
    pickupDelay -= dt
    pickupNotice -= dt
    hud.pickup = pickupNotice > 0 && hud.armed
    hud.flash = impact / 0.4
    hud.bossHit = bossStun > 0
    if (hud.health > 0 && hud.bossHealth > 0) roundTime += dt
    fly(dt, player, inside)
    if (hud.bossHealth === 0) {
      startVictory(player)
      return
    }
    if (hud.health === 0) {
      if (hud.chargeReady || hud.chargeProgress > 0) {
        charge.reset()
        hud.chargeReady = false
        hud.chargeProgress = 0
      }
      if (vault.active()) advanceVault(dt, player)
      endTime += dt
      if (endTime >= (projectiles.some(projectile => projectile.dropping) ? 2.6 : 0.66)) {
        hud.phase = 'lost'
        PointerLock.createOrReplace(engine.CameraEntity, { isPointerLocked: false })
        audio.setMusic('menu')
        audio.play('defeat', undefined, 0)
      }
      return
    }
    portalField.update(dt, player, true)
    const power = charge.update(dt, player, inside)
    hud.chargeReady = power.ready
    hud.chargeProgress = power.progress
    if (inside) pickup(player)
    updateBoss(dt, player, inside)
    if (hud.bossFury > 0) {
      hud.bossFury = Math.max(0, hud.bossFury - dt)
      if (hud.bossFury === 0) vaultDelay = Math.max(vaultDelay, 3)
    }
  }

  engine.addSystem((delta) => {
    const player = Transform.getOrNull(engine.PlayerEntity)?.position ??
      (hud.phase === 'victory' || hud.phase === 'won' ? lastPlayer ?? SPAWN : undefined)
    if (!player) return
    const pressed = (action: InputAction) => inputSystem.isTriggered(action, PointerEventType.PET_DOWN)
    if (hud.phase === 'playing') {
      if (pressed(InputAction.IA_SECONDARY)) pause()
      else if (pressed(InputAction.IA_PRIMARY)) throwHeld(player)
      if (pressed(InputAction.IA_JUMP) && inQuarry(player) &&
        Math.abs(player.y - arena.walkHeight(player.x, player.z)) < .44) audio.play('avatar-jump')
    } else if ((hud.phase === 'menu' || hud.phase === 'lost') && !isMobile() && pressed(InputAction.IA_PRIMARY)) {
      begin()
    }
    const dt = clamp(delta, 0.001, 0.12)
    if (lastPlayer) {
      const estimate = Vector3.scale(Vector3.subtract(player, lastPlayer), 1 / dt)
      estimate.y = 0
      if (Vector3.length(estimate) > 18) playerVelocity.x = playerVelocity.z = 0
      else Object.assign(playerVelocity, Vector3.lerp(playerVelocity, estimate, 1 - Math.exp(-9 * dt)))
    }
    lastPlayer = Vector3.clone(player)
    buffer += dt
    while (buffer >= FIXED_STEP) {
      update(FIXED_STEP, player)
      buffer -= FIXED_STEP
    }
  })

  function usePlayer(action: (player: Vector3) => void) {
    const player = Transform.getOrNull(engine.PlayerEntity)?.position
    if (player) action(player)
  }
  return { hud, begin, pause, resume, backToMenu, leaderboard, openLeaderboard, menuSound: () => audio.play('menu-confirm'),
    skipVictory: () => finishVictory(true), throwRock: () => usePlayer(throwHeld) }
}

export type Chase = ReturnType<typeof startChase>

