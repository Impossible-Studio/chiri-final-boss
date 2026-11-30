import { engine, GltfContainer, InputModifier, MainCamera, PointerLock, Transform, VirtualCamera, type Entity } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { clamp, DEPTH, flatDistance, FLOOR, inQuarry, WIDTH, type Arena } from './arena'
import { ABSORB_AT, CELEBRATE_AT, ENTER_EXIT_AT, FINALE_CENTER, implosionTransform, WALK_AT, WHITE_AT, WIDE_AT } from './victory-finale'
import { quarrySections } from './quarry-outline'

const PORTALS_START = 4.30
export const PORTAL_SHUTDOWN_AT = PORTALS_START + 1
const FADE_LENGTH = 0.34
const CLOSE_SHOT_FOV = 58
const PORTAL_SHOT_POSITION = Vector3.create(78, 16.5, 51)
const PORTAL_SHOT_FOCUS = Vector3.create(24, 3, 48)
const WIDE_OFFSET = Vector3.create(46, 60, -38)
const WIDE_POSITION = Vector3.add(FINALE_CENTER, Vector3.scale(WIDE_OFFSET, 1.02))
const PLATFORM_CENTER = Vector3.create(WIDTH / 2, FLOOR, DEPTH / 2)
const outline = quarrySections.flatMap(([z, west, east]) => [Vector3.create(west, FLOOR, z), Vector3.create(east, FLOOR, z)])

function platformFocus(position: Vector3, progress: number) {
  const shrink = implosionTransform(progress)
  const corners = outline.map(shrink.point)
  let focus = shrink.point(PLATFORM_CENTER)
  for (let i = 0; i < 6; i++) {
    const forward = Vector3.normalize(Vector3.subtract(focus, position))
    const right = Vector3.normalize(Vector3.cross(Vector3.Up(), forward))
    const up = Vector3.cross(forward, right)
    const project = (point: Vector3, axis: Vector3) => {
      const ray = Vector3.subtract(point, position)
      return Vector3.dot(ray, axis) / Vector3.dot(ray, forward)
    }
    const x = corners.map(point => project(point, right))
    const y = corners.map(point => project(point, up))
    const depth = Vector3.distance(focus, position)
    const shiftX = (Math.min(...x) + Math.max(...x)) * .5 * depth
    const shiftY = (Math.min(...y) + Math.max(...y)) * .5 * depth
    focus = Vector3.add(focus, Vector3.add(Vector3.scale(right, shiftX), Vector3.scale(up, shiftY)))
  }
  return focus
}
const WIDE_FOCUS = platformFocus(WIDE_POSITION, 0)

const smooth = (value: number) => {
  const t = clamp(value, 0, 1)
  return t * t * (3 - 2 * t)
}
const above = (p: Vector3, height: number) => Vector3.create(p.x, p.y + height, p.z)
const bearing = (from: Vector3, to: Vector3) => Math.atan2(to.x - from.x, to.z - from.z)
const shotAngles = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6]
const bossOffsets = [[6.8, 2.6], [5.8, 3.9], [6.4, 1.15], [4.9, 5.5], [4, 7], [6.8, -.85], [2.8, 8]] as const
type BossFrame = { angle: number; radius: number; height: number }

export function victoryFade(time: number) {
  return Math.max(
    1 - smooth(time / 0.48),
    1 - smooth(Math.abs(time - PORTALS_START) / FADE_LENGTH)
  )
}

export function victoryCamera(arena: Arena) {
  const camera = engine.addEntity()
  Transform.create(camera)
  VirtualCamera.create(camera, { fov: CLOSE_SHOT_FOV,
    defaultTransition: { transitionMode: VirtualCamera.Transition.Time(0) } })
  const floatingScenery = [...engine.getEntitiesWith(GltfContainer, Transform)]
    .filter(([, model]) => /\/rift-(island|chime)\.glb$/.test(model.src))
    .map(([entity, model]) => ({ entity, island: model.src.endsWith('rift-island.glb') }))
  let previousCamera: ReturnType<typeof MainCamera.getOrNull> = null
  let previousInput: ReturnType<typeof InputModifier.getOrNull> = null
  let active = false
  let showingPortals = false
  let bossFrame: BossFrame | undefined
  let bossAngle = 0
  let avatarShot: { position: Vector3; pulledBack: Vector3; focus: Vector3 } | undefined

  function relativeShot(target: Vector3, angle: number, radius: number, height: number) {
    return Vector3.create(target.x + Math.sin(angle) * radius, target.y + height, target.z + Math.cos(angle) * radius)
  }

  function aim(position: Vector3, focus: Vector3, fov: number) {
    const rotation = Quaternion.lookRotation(Vector3.normalize(Vector3.subtract(focus, position)))
    Transform.createOrReplace(camera, { position, rotation })
    if (VirtualCamera.get(camera).fov !== fov) VirtualCamera.getMutable(camera).fov = fov
  }

  function clear(position: Vector3, target: Vector3) {
    return inQuarry(position, 1.1) && !arena.obstruction(position, 0.55) &&
      arena.clearPath(position, target, 0.32)
  }

  function groundUnder(point: Vector3) {
    return arena.walkHeight(point.x, point.z, 0.18)
  }

  function seeBoss(position: Vector3, focus: Vector3) {
    if (position.y < arena.walkHeight(position.x, position.z, .45) + .55) return false
    const count = Math.ceil(Vector3.distance(position, focus) / .46)
    for (let i = 0; i < count; i++) {
      const point = Vector3.lerp(position, focus, i / count)
      if (point.y < arena.walkHeight(point.x, point.z, .22) + .22) return false
      // The boss can hang under scenery that is above the arena height map.
      for (const prop of floatingScenery) {
        const { position: center, scale } = Transform.get(prop.entity)
        if (Math.abs(point.x - center.x) > scale.x || Math.abs(point.z - center.z) > scale.z) continue
        const x = (point.x - center.x) / (scale.x * (prop.island ? .96 : .78))
        const z = (point.z - center.z) / (scale.z * (prop.island ? .96 : .78))
        const y = (point.y - center.y) / scale.y
        if (y > -1.17 && y < (prop.island ? .43 : 1.48) && x * x + z * z < 1) return false
      }
    }
    return true
  }

  function positionBossShot(boss: Vector3) {
    const focus = above(boss, .16)
    const framePosition = (target: Vector3, frame: BossFrame) => relativeShot(target, frame.angle, frame.radius, frame.height)
    let position = bossFrame && framePosition(focus, bossFrame)
    if (!position || !seeBoss(position, focus)) {
      const floor = Vector3.create(focus.x, Math.min(focus.y, groundUnder(focus) + .90), focus.z)
      const preferredAngle = bossFrame?.angle ?? bossAngle
      let fallback: BossFrame | undefined
      let selected: BossFrame | undefined
      for (const [radius, height] of bossOffsets) {
        for (const step of shotAngles) {
          const frame = { angle: preferredAngle + step * Math.PI / 6, radius, height }
          if (!seeBoss(framePosition(focus, frame), focus)) continue
          fallback ??= frame
          if (focus.y - floor.y > .5 && !seeBoss(framePosition(floor, frame), floor)) continue
          selected = frame
          break
        }
        if (selected) break
      }
      bossFrame = selected ?? fallback ?? { angle: preferredAngle, radius: 4.5, height: 3.8 }
      position = framePosition(focus, bossFrame)
    }
    aim(position, focus, CLOSE_SHOT_FOV)
  }

  function avatarFrame(player: Vector3, portal: Vector3) {
    const rotation = Transform.getOrNull(engine.PlayerEntity)?.rotation ?? Quaternion.Identity()
    const face = Vector3.rotate(Vector3.Forward(), rotation)
    const angle = flatDistance(player, portal) > 1 ? bearing(player, portal) : Math.atan2(face.x, face.z)
    const target = above(player, 1.06)
    const head = above(player, 1.68)
    for (const offset of [1.35, -1.35, 1.8, -1.8, 0.93, -0.93, 2.15, -2.15, Math.PI]) {
      for (const [radius, height] of [[5.35, 0.86], [4.6, 1.35], [3.8, 1.85]]) {
        const position = relativeShot(target, angle + offset, radius, height)
        if (clear(position, target) && clear(position, head) && clear(position, portal)) return { position, focus: target }
      }
    }
    const inward = bearing(player, Vector3.create(WIDTH / 2, 0, DEPTH / 2))
    const position = relativeShot(target, inward, 2.4, 5.0)
    position.y = Math.max(position.y, groundUnder(position) + 2.6)
    return { position, focus: target }
  }

  function followFrame(stage: { from: Vector3; portal: Vector3 }) {
    const { position, focus } = avatarFrame(stage.from, stage.portal)
    const center = Vector3.lerp(focus, stage.portal, .36)
    const back = Vector3.normalize(Vector3.subtract(position, center))
    for (const distance of [1.25, .85, .45]) {
      const candidate = Vector3.add(position, Vector3.scale(back, distance))
      if (clear(candidate, focus) && clear(candidate, stage.portal) && arena.clearPath(position, candidate, .4)) {
        return { position, pulledBack: candidate, focus: center }
      }
    }
    return { position, pulledBack: position, focus: center }
  }

  function freeze(allowCelebration: boolean) {
    InputModifier.createOrReplace(engine.PlayerEntity, {
      mode: InputModifier.Mode.Standard({
        disableWalk: true, disableJog: true, disableRun: true, disableJump: true,
        disableDoubleJump: true, disableGliding: true, disableEmote: !allowCelebration
      })
    })
  }

  function start(player: Vector3, boss: Vector3) {
    if (active) return
    bossFrame = undefined
    bossAngle = bearing(boss, Transform.getOrNull(engine.CameraEntity)?.position ?? player)
    positionBossShot(boss)
    avatarShot = undefined
    showingPortals = false
    previousCamera = MainCamera.getOrNull(engine.CameraEntity)
    previousInput = InputModifier.getOrNull(engine.PlayerEntity)
    freeze(true)
    PointerLock.createOrReplace(engine.CameraEntity, { isPointerLocked: false })
    MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: camera })
    active = true
  }

  function update(time: number, avatarTime: number, stage: { from: Vector3; to: Vector3; portal: Vector3 }, boss: Vector3) {
    if (!active) return
    if (time < PORTALS_START) {
      positionBossShot(boss)
      return
    }
    if (avatarTime < 0) {
      if (!showingPortals) aim(PORTAL_SHOT_POSITION, PORTAL_SHOT_FOCUS, 64)
      showingPortals = true
      return
    }
    if (avatarTime >= WIDE_AT) {
      const progress = clamp((avatarTime - ABSORB_AT) / (WHITE_AT - ABSORB_AT), 0, 1)
      const push = smooth(progress / .78)
      const position = progress === 0 ? WIDE_POSITION : Vector3.add(FINALE_CENTER, Vector3.scale(WIDE_OFFSET, 1.02 - push * .20))
      const focus = progress === 0 ? WIDE_FOCUS : platformFocus(position, progress)
      aim(position, focus, 66 - 7 * push)
      return
    }
    avatarShot ??= followFrame(stage)
    const pull = smooth((avatarTime - CELEBRATE_AT) / (WIDE_AT - CELEBRATE_AT))
    const walk = smooth((avatarTime - WALK_AT) / (ENTER_EXIT_AT - WALK_AT))
    const position = Vector3.lerp(avatarShot.position, avatarShot.pulledBack, pull)
    const focus = Vector3.lerp(avatarShot.focus, above(stage.to, 1.28), walk * .42)
    aim(position, focus, avatarShot.pulledBack === avatarShot.position ? 65 + 7 * pull : 65)
  }

  function release() {
    if (!active) return
    active = false
    const current = MainCamera.getMutableOrNull(engine.CameraEntity)
    const previous = previousCamera?.virtualCameraEntity as Entity | undefined
    if (current && current.virtualCameraEntity === camera) {
      current.virtualCameraEntity = previous && VirtualCamera.has(previous) ? previous : undefined
    }
    if (previousInput) InputModifier.createOrReplace(engine.PlayerEntity, previousInput)
    else InputModifier.deleteFrom(engine.PlayerEntity)
    previousCamera = previousInput = null
  }
  return { start, update, release }
}
