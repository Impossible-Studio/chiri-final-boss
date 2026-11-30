import { Billboard, BillboardMode, engine, GltfContainer, LightSource, Material, MaterialTransparencyMode,
  MeshRenderer, ParticleSystem,
  PBParticleSystem_BlendMode,
  TextureFilterMode, TextureWrapMode, Transform, VisibilityComponent, type Entity } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { clamp, flatDistance, MODELS } from './arena'
import { createImplosion } from './implosion-effects'

type Team = 'player' | 'boss'
type Sticker = 'warn' | 'launch' | 'impact' | 'shock'
type Visual = Sticker | Team | 'wisp' | 'finale-rays' | 'arrival' | 'victory' | 'charged-strike' | 'portal-collapse'
type BurstModel = 'arrival' | 'victory-crown' | 'portal-collapse'

interface Cue {
  entity: Entity
  origin: Vector3
  time: number
  duration: number
  size: number
  anchor?: () => Vector3
  offset?: Vector3
  tint?: Color3
  taper?: boolean
}

const folder = 'assets/images/combat/'
const textureFor = (name: string) => ({
  src: folder + (name === 'wisp' ? 'wisp-soft' : name === 'wisp-mask' ? 'wisp-soft-mask' : name) + '.png',
  wrapMode: TextureWrapMode.TWM_CLAMP, filterMode: TextureFilterMode.TFM_BILINEAR
})
const specs: Record<Visual, { count: number; duration: number; glow: number; scale?: number; floor?: boolean }> = {
  warn: { count: 4, duration: 0.88, glow: 3.2, scale: 1.20 },
  launch: { count: 4, duration: 0.32, glow: 2.85, scale: 1.17 },
  impact: { count: 4, duration: 0.50, glow: 3.15, scale: 1.18 },
  shock: { count: 4, duration: 0.54, glow: 3.25, scale: 1.15 },
  player: { count: 4, duration: 1.03, glow: 2.55, floor: true },
  boss: { count: 4, duration: 1.03, glow: 2.55, floor: true },
  wisp: { count: 12, duration: 0.30, glow: 2.7, scale: 1.12 },
  'finale-rays': { count: 1, duration: 1.18, glow: 3.65 },
  arrival: { count: 3, duration: 1.18, glow: 2.4 },
  victory: { count: 2, duration: 2.1, glow: 2.9 },
  'charged-strike': { count: 4, duration: 0.9, glow: 3.1 },
  'portal-collapse': { count: 10, duration: 1.3, glow: 2.65 }
}
const playerColor = Color3.create(0.08, 0.84, 1)
const bossColor = Color3.create(0.95, 0.21, 0.53)
const white = Color3.White()
export function createEffects() {
  function energyModel(name: string) {
    const entity = engine.addEntity()
    Transform.create(entity)
    GltfContainer.create(entity, { src: 'assets/models/vfx/' + name + '.glb',
      visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
    VisibilityComponent.create(entity, { visible: false })
    return entity
  }

  const modelPools = {
    arrival: Array.from({ length: 3 }, () => ({ entity: energyModel('arrival'), elapsed: 0, length: 0, size: 0 })),
    'victory-crown': Array.from({ length: 2 }, () => ({ entity: energyModel('victory-crown'), elapsed: 0, length: 0, size: 0 })),
    'portal-collapse': Array.from({ length: 10 }, () => ({ entity: energyModel('portal-collapse'), elapsed: 0, length: 0, size: 0 }))
  }
  const implosion = createImplosion(energyModel)
  const comets = Array.from({ length: 8 }, () => ({ entity: energyModel('comet'), key: undefined as object | undefined }))
  const spent = new Set<Entity>()
  const tintCyan = Color3.create(0.51, 0.93, 1)
  const aura = engine.addEntity()
  Transform.create(aura, { parent: engine.PlayerEntity })
  VisibilityComponent.create(aura, { visible: false, propagateToChildren: true })
  const auraTexture = Material.Texture.Common(textureFor('wisp'))
  const arcTexture = Material.Texture.Common(textureFor('portal-collapse'))
  const auraGlow = Material.Texture.Common(textureFor('wisp-mask'))
  const arcGlow = Material.Texture.Common(textureFor('portal-collapse-mask'))
  const auraSparks = Array.from({ length: 9 }, (_, i) => {
    const entity = engine.addEntity()
    const side = i % 2 === 0 ? 1 : -1
    const arc = i >= 5
    const texture = arc ? arcTexture : auraTexture
    Transform.create(entity, { parent: aura, scale: Vector3.scale(Vector3.One(), 0.2) })
    MeshRenderer.setPlane(entity)
    Billboard.create(entity, { billboardMode: BillboardMode.BM_ALL })
    Material.setPbrMaterial(entity, {
      texture, emissiveTexture: arc ? arcGlow : auraGlow, emissiveColor: tintCyan, emissiveIntensity: arc ? 4.0 : 3.2,
      albedoColor: Color4.create(0.08, 0.16, 0.16, 1), transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
      metallic: 0, roughness: 1, directIntensity: 0, specularIntensity: 0, castShadows: false
    })
    return { entity, arc, x: side * (.49 + i * .025), y: .35 + (i % 4) * .37, z: .045 * (i - 4), phase: i * 1.9 }
  })
  let auraPower = 0
  let auraReady = false
  // A fixed pool keeps entity and light counts stable through every rematch.
  const pools = {} as Record<Visual, Cue[]>
  for (const name of Object.keys(specs) as Visual[]) {
    const spec = specs[name]
    const texture = Material.Texture.Common(textureFor(name))
    const glow = Material.Texture.Common(textureFor(name + '-mask'))
    pools[name] = Array.from({ length: spec.count }, () => {
      const entity = engine.addEntity()
      Transform.create(entity, { rotation: spec.floor ? Quaternion.fromEulerDegrees(90, 0, 0) : Quaternion.Identity() })
      MeshRenderer.setPlane(entity)
      // The renderer samples emissive RGB independently of the sprite's alpha.
      Material.setPbrMaterial(entity, {
        texture, emissiveTexture: glow, emissiveColor: white, emissiveIntensity: spec.glow,
        albedoColor: Color4.create(0.16, 0.16, 0.16, 1), transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
        metallic: 0, roughness: 1, specularIntensity: 0, directIntensity: 0, castShadows: false
      })
      if (!spec.floor) Billboard.create(entity, { billboardMode: BillboardMode.BM_ALL })
      VisibilityComponent.create(entity, { visible: false })
      return { entity, origin: Vector3.Zero(), time: spec.duration, duration: spec.duration, size: 1 }
    })
  }
  const lights = Array.from({ length: 3 }, () => {
    const entity = engine.addEntity()
    Transform.create(entity)
    LightSource.create(entity, { type: { $case: 'point', point: {} }, active: false, color: playerColor, range: 5.7, shadow: false })
    return { entity, time: 1, power: 0 }
  })
  const defeatMotes = engine.addEntity()
  Transform.create(defeatMotes)
  const scenery = [...engine.getEntitiesWith(GltfContainer, Transform)]
    .filter(([, gltf]) => gltf.src.startsWith(MODELS) && /\/(crystals|rift-chime|rift-island)\.glb$/.test(gltf.src))
    .map(([entity, gltf, tr], index) => ({
      entity, home: Vector3.clone(tr.position), rotation: { ...tr.rotation }, scale: Vector3.clone(tr.scale),
      phase: index * 1.31, hanging: gltf.src.endsWith('rift-chime.glb'), island: gltf.src.endsWith('rift-island.glb'),
      reaction: 0, delay: 0, animated: false
    }))
  let clock = 0
  let propTick = 0

  function setGlow(cue: Cue, intensity: number, opacity: number) {
    const material = Material.getMutable(cue.entity).material
    if (material?.$case !== 'pbr') return
    material.pbr.albedoColor = Color4.create(0.16, 0.16, 0.16, opacity)
    material.pbr.emissiveColor = cue.tint ?? white
    material.pbr.emissiveIntensity = intensity * Math.sqrt(opacity)
  }

  function begin(kind: Visual, at: Vector3, size: number, anchor?: () => Vector3, tint?: Color3, taper = false) {
    const spec = specs[kind]
    const pool = pools[kind]
    const cue = pool.find(item => item.time >= item.duration) ?? pool.reduce((a, b) => a.time > b.time ? a : b)
    cue.time = 0
    cue.size = size * (spec.scale ?? 1)
    cue.origin = Vector3.clone(at)
    cue.anchor = anchor
    cue.offset = anchor ? Vector3.subtract(at, anchor()) : undefined
    cue.tint = tint
    cue.taper = taper
    const tr = Transform.getMutable(cue.entity)
    tr.position = cue.origin
    const initialScale = cue.size * (taper ? 1.03 : .55)
    tr.scale = Vector3.create(initialScale, initialScale, 1)
    setGlow(cue, spec.glow, 1)
    VisibilityComponent.getMutable(cue.entity).visible = true
  }

  function burst(kind: Sticker, at: Vector3, size: number, anchor?: () => Vector3) {
    begin(kind, at, size, anchor)
  }

  function flash(at: Vector3, color: Color3, power: number) {
    const light = lights.reduce((a, b) => a.time > b.time ? a : b)
    light.time = 0
    light.power = power
    Transform.getMutable(light.entity).position = Vector3.clone(at)
    const settings = LightSource.getMutable(light.entity)
    settings.active = true
    settings.color = color
    settings.intensity = power
  }

  function ripple(at: Vector3, owner: Team, heavy: boolean) {
    begin(owner, at, heavy ? 4.65 : 3.3)
    flash(Vector3.add(at, Vector3.create(0, 0.83, 0)), owner === 'player' ? playerColor : bossColor, heavy ? 470 : 290)
    for (const prop of scenery) {
      const distance = flatDistance(prop.home, at)
      if (distance >= (heavy ? 14 : 9)) continue
      prop.reaction = Math.max(prop.reaction, 1 - distance * 0.045)
      prop.delay = distance * 0.023
    }
  }

  function trail(at: Vector3, owner: Team) {
    const size = owner === 'player' ? 0.72 : 0.52
    begin('wisp', at, size, undefined, owner === 'player' ? playerColor : bossColor)
  }

  function modelBurst(name: BurstModel, at: Vector3, size: number, length: number) {
    const pool = modelPools[name]
    const cue = pool.find(item => item.elapsed >= item.length) ?? pool[0]
    Object.assign(cue, { elapsed: 0, length, size })
    const tr = Transform.getMutable(cue.entity)
    tr.position = Vector3.clone(at)
    tr.scale = Vector3.scale(Vector3.One(), size * 0.24)
    VisibilityComponent.getMutable(cue.entity).visible = true
  }

  function arrival(at: Vector3) {
    const center = Vector3.add(at, Vector3.create(0, 0.8, 0))
    begin('arrival', center, 3.7)
    modelBurst('arrival', center, 1.8, 1.16)
    flash(center, tintCyan, 590)
  }

  function portalCollapse(at: Vector3, size = 1) {
    begin('portal-collapse', at, 4.55 * size)
    modelBurst('portal-collapse', at, 2.3 * size, 1.3)
    flash(at, Color3.create(0.49, 0.42, 1), 510)
  }

  function chargeAura(progress: number, ready: boolean) {
    if (progress <= 0) {
      hideChargeAura()
      return
    }
    const starting = auraPower <= 0
    auraPower = progress
    auraReady = ready
    if (starting) {
      updateAura()
      VisibilityComponent.getMutable(aura).visible = true
    }
  }

  function crystalCharged(crystal: Vector3, player: Vector3) {
    const point = Vector3.add(crystal, Vector3.create(0, .48, 0))
    begin('arrival', point, 3.1)
    modelBurst('arrival', point, 1.9, 1.12)
    begin('charged-strike', Vector3.add(player, Vector3.create(0, 1.38, 0)), 1.65)
    ripple(crystal, 'player', true)
    flash(point, tintCyan, 790)
  }

  function updateAura() {
    for (const spark of auraSparks) {
      const phase = clock * (auraReady ? 2.45 : 3.7) + spark.phase
      const tr = Transform.getMutable(spark.entity)
      tr.position = Vector3.create(spark.x + Math.cos(phase) * .09, spark.y + Math.sin(phase) * .19, spark.z)
      const size = (.14 + auraPower * (spark.arc ? .44 : .26)) * (.74 + .26 * Math.sin(phase))
      tr.scale = Vector3.create(size, size * (spark.arc ? 1.22 : 1), 1)
    }
  }

  function hideChargeAura() {
    if (auraPower <= 0) return
    auraPower = 0
    auraReady = false
    VisibilityComponent.getMutable(aura).visible = false
  }

  function comet(key: object, at: Vector3, direction: Vector3) {
    const cue = comets.find(item => item.key === key) ?? comets.find(item => !item.key)
    if (!cue) return
    cue.key = key
    const tr = Transform.getMutable(cue.entity)
    tr.position = Vector3.clone(at)
    tr.rotation = Quaternion.lookRotation(Vector3.normalize(direction))
    tr.scale = Vector3.create(1.1, 1.1, 1.65)
    VisibilityComponent.getMutable(cue.entity).visible = true
  }

  function endComet(key: object) {
    const cue = comets.find(item => item.key === key)
    if (!cue) return
    cue.key = undefined
    VisibilityComponent.getMutable(cue.entity).visible = false
  }

  function chargedStrike(at: Vector3, impact: boolean) {
    begin('charged-strike', at, impact ? 4.2 : 2.4)
    if (impact) modelBurst('portal-collapse', at, 1.55, 0.72)
    flash(at, tintCyan, impact ? 720 : 440)
  }

  function whiteBurst(at: Vector3) {
    flash(at, white, 850)
  }

  function defeat(anchor: () => Vector3) {
    const at = Vector3.add(anchor(), Vector3.create(0, 0.68, 0))
    begin('finale-rays', at, 10, anchor)
    begin('victory', at, 8.5, anchor)
    modelBurst('victory-crown', at, 5.65, 2.3)
    flash(at, Color3.White(), 650)
    Transform.getMutable(defeatMotes).position = at
    ParticleSystem.createOrReplace(defeatMotes, {
      texture: textureFor('wisp'), blendMode: PBParticleSystem_BlendMode.PSB_ADD,
      shape: ParticleSystem.Shape.Sphere({ radius: 2.15 }),
      rate: 14, maxParticles: 52, lifetime: 2.65, gravity: -0.028, loop: true, billboard: true,
      initialVelocitySpeed: { start: 0.13, end: 0.52 },
      initialSize: { start: 0.24, end: 0.49 }, sizeOverTime: { start: 1, end: 0.42 },
      initialColor: { start: Color4.create(1, 1, 1, 0.85), end: Color4.White() },
      colorOverTime: { start: Color4.White(), end: Color4.create(1, 1, 1, 0) },
      bursts: { values: [{ time: 0.03, count: 20, cycles: 1, interval: 0.01, probability: 1 }] }
    })
  }

  function endDefeat() {
    ParticleSystem.deleteFrom(defeatMotes)
    const rays = pools['finale-rays'][0]
    rays.time = rays.duration
    rays.anchor = undefined
    VisibilityComponent.getMutable(rays.entity).visible = false
  }

  function update(dt: number) {
    clock += dt
    if (auraPower > 0) updateAura()
    for (const [name, pool] of Object.entries(modelPools)) for (const cue of pool) {
      if (cue.elapsed >= cue.length) continue
      cue.elapsed += dt
      const t = clamp(cue.elapsed / cue.length, 0, 1)
      if (t === 1) {
        VisibilityComponent.getMutable(cue.entity).visible = false
        continue
      }
      const tr = Transform.getMutable(cue.entity)
      const expansion = 0.24 + 0.94 * Math.sin(Math.PI * t ** .7)
      const size = cue.size * expansion
      tr.scale = Vector3.create(size, size * (name === 'arrival' ? 1.3 : 1), size)
      tr.rotation = Quaternion.fromEulerDegrees(name === 'portal-collapse' ? 24 : 0, clock * 68 + t * 65, t * 12)
    }
    for (const kind of Object.keys(pools) as Visual[]) {
      const spec = specs[kind]
      for (const cue of pools[kind]) {
        if (cue.time >= cue.duration) continue
        cue.time += dt
        const fraction = cue.time / cue.duration
        if (fraction >= 1) {
          VisibilityComponent.getMutable(cue.entity).visible = false
          cue.anchor = undefined
          continue
        }
        const tr = Transform.getMutable(cue.entity)
        const floor = !!spec.floor
        const start = cue.anchor && cue.offset ? Vector3.add(cue.anchor(), cue.offset) : cue.origin
        tr.position = floor ? start : Vector3.add(start, Vector3.create(0, fraction * (kind === 'wisp' ? 0.13 : 0.5), 0))
        const swell = cue.taper ? .20 + .83 * (1 - fraction) ** 1.2
          : floor ? .34 + .86 * fraction : .55 + Math.sin(Math.PI * Math.min(.52, fraction * 2.7)) * .48
        const size = cue.size * swell
        tr.scale = Vector3.create(size, size, 1)
        const opacity = kind === 'finale-rays' ? 1 - fraction : Math.min(1, (1 - fraction) * 3.2)
        setGlow(cue, spec.glow, opacity)
      }
    }
    for (const light of lights) {
      if (light.time >= 0.5) continue
      light.time += dt
      const settings = LightSource.getMutable(light.entity)
      settings.active = light.time < 0.5
      settings.intensity = light.power * Math.max(0, 1 - light.time * 2) ** 1.5
    }
    if (implosion.active()) return
    propTick += dt
    if (propTick < 0.075) return
    const elapsed = propTick
    propTick = 0
    const player = Transform.getOrNull(engine.PlayerEntity)?.position
    for (const prop of scenery) {
      prop.delay -= elapsed
      const reaction = prop.delay <= 0 ? prop.reaction : 0
      if (prop.delay <= 0) prop.reaction = Math.max(0, prop.reaction - elapsed * 0.84)
      const live = !!player && (flatDistance(player, prop.home) < 34 || reaction > 0)
      const discharged = spent.has(prop.entity)
      if (!live && !prop.animated && !discharged) continue
      prop.animated = live
      const tr = Transform.getMutable(prop.entity)
      const wobble = live ? Math.sin(clock * 1.8 + prop.phase) : 0
      const swing = live ? Math.sin(clock * 8 + prop.phase) * reaction : 0
      if (prop.island || prop.hanging) {
        tr.position = Vector3.add(prop.home, Vector3.create(0, 0.17 * wobble + 0.34 * reaction, 0))
        tr.rotation = Quaternion.multiply(prop.rotation, Quaternion.fromEulerDegrees(wobble * 4 + swing * 13, 0, swing * 12))
      } else {
        tr.scale = Vector3.scale(prop.scale, discharged ? 0.57 : 1 + wobble * 0.068 + reaction * 0.28)
      }
    }
  }

  function reset() {
    endDefeat()
    hideChargeAura()
    implosion.reset()
    for (const cue of comets) if (cue.key) endComet(cue.key)
    for (const pool of Object.values(modelPools)) for (const cue of pool) {
      cue.elapsed = cue.length
      VisibilityComponent.getMutable(cue.entity).visible = false
    }
    for (const pool of Object.values(pools)) for (const cue of pool) {
      cue.time = cue.duration
      cue.anchor = undefined
      VisibilityComponent.getMutable(cue.entity).visible = false
    }
    for (const light of lights) {
      light.time = 1
      LightSource.getMutable(light.entity).active = false
    }
    for (const prop of scenery) prop.reaction = prop.delay = 0
  }
  return { burst, ripple, trail, defeat, endDefeat, update, reset, arrival, portalCollapse, chargeAura, crystalCharged,
    hideChargeAura, comet, endComet, chargedStrike, swirl: implosion.update, whiteBurst,
    crystalRestored: (at: Vector3) => begin('arrival', Vector3.add(at, Vector3.create(0, 0.45, 0)), 1.85),
    setCrystalSpent: (entity: Entity, value: boolean) => {
      if (value) spent.add(entity)
      else {
        spent.delete(entity)
        const prop = scenery.find(item => item.entity === entity)
        if (prop) Transform.getMutable(entity).scale = Vector3.clone(prop.scale)
      }
    },
    cometTrail: (at: Vector3, distance: number) => {
      const growth = clamp(distance / 5.8, 0, 1)
      begin('wisp', at, 1.26 * (.24 + .76 * growth), undefined, tintCyan, true)
    }
  }
}

