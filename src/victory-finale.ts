import { AvatarModifierArea, AvatarModifierType, AvatarShape, engine, GltfContainer, MeshCollider, Skybox, Transform, Tween,
  VisibilityComponent, type Entity } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'
import { clamp, DEPTH, FLOOR, inQuarry, MODELS, SPAWN, WIDTH, type Arena } from './arena'
import type { createEffects } from './effects'
import { EXIT_CLOSE_SECONDS, type createPortals } from './portals'

// These timestamps are relative to the cut from the portals to the avatar.
export const SHOW_EXIT_AT = -.90
export const CELEBRATE_AT = .54
export const WALK_AT = CELEBRATE_AT + 4.7
const WALK_SECONDS = 2.2
export const ENTER_EXIT_AT = WALK_AT + WALK_SECONDS
export const WIDE_AT = ENTER_EXIT_AT + EXIT_CLOSE_SECONDS + 2
export const ABSORB_AT = WIDE_AT + 1
export const WHITE_AT = ABSORB_AT + 4.4
export const VICTORY_LENGTH = WHITE_AT + .65

const degrees = 180 / Math.PI
export const FINALE_CENTER = Vector3.create(WIDTH / 2, 7.5, DEPTH / 2)
const center = FINALE_CENTER
const proxyId = 'chiri-victory-double'
const above = (p: Vector3, y: number) => Vector3.create(p.x, p.y + y, p.z)
const uniform = (size: number) => Vector3.scale(Vector3.One(), size)

export function implosionTransform(progress: number) {
  const t = clamp(progress, 0, 1)
  const pull = t * t * (3 - 2 * t)
  const factor = Math.max(.001, 1 - pull)
  const c = Math.cos(pull * .76), s = Math.sin(pull * .76)
  return {
    factor,
    point: (position: Vector3) => {
      const x = (position.x - center.x) * factor
      const z = (position.z - center.z) * factor
      return Vector3.create(center.x + x * c - z * s, center.y + (position.y - center.y) * factor,
        center.z + x * s + z * c)
    }
  }
}

export function victoryFinale(arena: Arena, effects: ReturnType<typeof createEffects>,
  portals: ReturnType<typeof createPortals>) {
  const double = engine.addEntity()
  const hide = engine.addEntity()
  const sky = engine.addEntity()
  Transform.create(double, { scale: uniform(.001) })
  Transform.create(hide)
  Transform.create(sky, { position: center, scale: uniform(155) })
  GltfContainer.create(sky, { src: 'assets/models/vfx/finale-sky.glb',
    visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
  VisibilityComponent.create(sky, { visible: false })
  let originalSky: Parameters<typeof Skybox.createOrReplace>[1] | null = null
  let skyCollapsing = false
  let route: { from: Vector3; to: Vector3; portal: Vector3; heading: number } | undefined
  const sceneryCopies = new Map<Entity, Entity>()
  for (const [entity, model, tr] of engine.getEntitiesWith(GltfContainer, Transform)) {
    if (!model.src.startsWith(MODELS)) continue
    if (!model.visibleMeshesCollisionMask && !model.invisibleMeshesCollisionMask && !MeshCollider.has(entity)) continue
    const copy = engine.addEntity()
    Transform.create(copy, tr)
    GltfContainer.create(copy, { src: model.src, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
    VisibilityComponent.create(copy, { visible: false })
    sceneryCopies.set(entity, copy)
  }
  const visualCopies = new Set(sceneryCopies.values())
  let body: Array<{ entity: Entity; original?: Entity; visibility?: boolean; position: Vector3; scale: Vector3 }> = []
  let actorsReady = false

  function findRoute(player: Vector3) {
    const rotation = Transform.getOrNull(engine.PlayerEntity)?.rotation ?? Quaternion.Identity()
    const forward = Vector3.rotate(Vector3.Forward(), rotation)
    const heading = Math.atan2(forward.x, forward.z)
    const ground = arena.walkHeight(player.x, player.z, 0)
    const start = Vector3.create(player.x, ground, player.z)
    for (const distance of [3.5, 2.65]) {
      for (const angle of [1.05, -1.05, 1.55, -1.55, .35, -.35, 2.2, -2.2, Math.PI]) {
        const turn = heading + angle
        const end = Vector3.add(start, Vector3.create(Math.sin(turn) * distance, 0, Math.cos(turn) * distance))
        if (!inQuarry(end, 2.05)) continue
        end.y = arena.walkHeight(end.x, end.z, 0)
        if (Math.abs(end.y - start.y) > .28) continue
        if (!arena.clearPath(above(start, .54), above(end, .54), .26)) continue
        return { from: start, to: end, portal: above(end, 1.72), heading: turn * degrees }
      }
    }
  }

  function start(player: Vector3) {
    const look = getPlayer()
    const tr = Transform.getMutable(double)
    tr.position = Vector3.clone(player)
    tr.rotation = Transform.getOrNull(engine.PlayerEntity)?.rotation ?? Quaternion.Identity()
    tr.scale = uniform(.001)
    AvatarShape.createOrReplace(double, {
      id: proxyId, name: '', bodyShape: look?.avatar?.bodyShapeUrn, skinColor: look?.avatar?.skinColor,
      eyeColor: look?.avatar?.eyesColor, hairColor: look?.avatar?.hairColor,
      wearables: look?.wearables ?? [], emotes: look?.emotes ?? []
    })
    actorsReady = true
  }

  function stage(player: Vector3) {
    if (!actorsReady) start(player)
    route = findRoute(player) ?? findRoute(SPAWN) ?? {
      from: Vector3.create(24, FLOOR, 5.5), to: Vector3.create(27.1, FLOOR, 7),
      portal: Vector3.create(27.1, FLOOR + 1.72, 7), heading: 64
    }
    portals.showExit(route.portal, route.heading)
    const tr = Transform.getMutable(double)
    tr.position = route.from
    tr.scale = Vector3.One()
    Transform.getMutable(hide).position = above(player, 1.1)
    const excludeIds = [...engine.getEntitiesWith(AvatarShape)].map(([, avatar]) => avatar.id)
    AvatarModifierArea.createOrReplace(hide, {
      area: Vector3.create(1.6, 3.4, 1.6), excludeIds,
      modifiers: [AvatarModifierType.AMT_HIDE_AVATARS, AvatarModifierType.AMT_HIDE_NAMETAGS]
    })
  }

  function walk() {
    if (!route) return
    Transform.getMutable(double).rotation = Quaternion.fromEulerDegrees(0, route.heading, 0)
    Tween.setMove(double, route.from, route.to, WALK_SECONDS * 1000)
  }

  function celebrate() {
    const avatar = AvatarShape.getMutable(double)
    avatar.expressionTriggerId = 'Victory'
    avatar.expressionTriggerTimestamp = Date.now()
  }

  function enter() {
    if (!route) return
    Tween.deleteFrom(double)
    effects.arrival(route.to)
    const tr = Transform.getMutable(double)
    tr.position = route.to
    tr.scale = uniform(.001)
    portals.closeExit()
  }

  function prepareAbsorb() {
    const current = Skybox.getOrNull(engine.RootEntity)
    originalSky = current ? JSON.parse(JSON.stringify(current)) : null
    const dark = { keys: [{ time: 0, color: Color4.create(.07, .035, .15, 1) }] }
    Skybox.createOrReplace(engine.RootEntity, {
      skyColors: { zenith: dark, horizon: dark, nadir: dark, rim: dark },
      clouds: { opacity: 0 }, stars: { brightness: 0 }
    })
    const shell = Transform.getMutable(sky)
    shell.scale = uniform(155)
    shell.rotation = Quaternion.Identity()
    skyCollapsing = true
    VisibilityComponent.getMutable(sky).visible = true
  }

  function absorb(progress: number) {
    if (body.length === 0) {
      body = [...engine.getEntitiesWith(GltfContainer, Transform)]
        .filter(([entity, model]) => model.src.startsWith(MODELS) && !visualCopies.has(entity))
        .map(([entity, , tr]) => {
          const copy = sceneryCopies.get(entity)
          const position = Vector3.clone(tr.position), scale = Vector3.clone(tr.scale)
          if (copy === undefined) return { entity, position, scale }
          const visibility = VisibilityComponent.getOrNull(entity)?.visible
          Transform.createOrReplace(copy, tr)
          VisibilityComponent.getMutable(copy).visible = visibility !== false
          VisibilityComponent.createOrReplace(entity, { visible: false })
          return { entity: copy, original: entity, visibility, position, scale }
        })
    }
    const t = clamp(progress, 0, 1)
    const shell = Transform.getMutable(sky)
    // Keep the camera inside the opaque sky dome so its surface stays behind the effect.
    shell.scale = uniform(155 - 13 * t)
    shell.rotation = Quaternion.fromEulerDegrees(t * 10, t * 76, t * -14)
    const shrink = implosionTransform(t)
    for (const part of body) {
      const tr = Transform.getMutable(part.entity)
      tr.position = shrink.point(part.position)
      tr.scale = Vector3.scale(part.scale, shrink.factor)
    }
    effects.swirl(center, t)
  }

  function finish() {
    Tween.deleteFrom(double)
    AvatarModifierArea.deleteFrom(hide)
    AvatarShape.deleteFrom(double)
    if (skyCollapsing) {
      VisibilityComponent.getMutable(sky).visible = false
      if (originalSky) Skybox.createOrReplace(engine.RootEntity, originalSky)
      else Skybox.deleteFrom(engine.RootEntity)
      originalSky = null
      skyCollapsing = false
    }
    for (const part of body) {
      if (part.original !== undefined) {
        VisibilityComponent.getMutable(part.entity).visible = false
        if (part.visibility === undefined) VisibilityComponent.deleteFrom(part.original)
        else VisibilityComponent.getMutable(part.original).visible = part.visibility
      }
      const tr = Transform.getMutable(part.entity)
      tr.position = part.position
      tr.scale = part.scale
    }
    body = []
    route = undefined
    actorsReady = false
  }

  return { start, stage, celebrate, walk, enter, prepareAbsorb, absorb, finish, center,
    frame: (player: Vector3) => route ?? { from: player, to: player, portal: player } }
}
