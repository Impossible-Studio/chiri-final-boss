import { engine, GltfContainer, LightSource, Transform, VisibilityComponent, type Entity } from '@dcl/sdk/ecs'
import { Color3, Quaternion, Vector3 } from '@dcl/sdk/math'
import { movePlayerTo } from '~system/RestrictedActions'
import { clamp, flatDistance, inQuarry, type Arena } from './arena'
import { keepOnQuarry, quarryX } from './quarry-outline'

const assetFolder = 'assets/models/portals/'
export const EXIT_CLOSE_SECONDS = .30
const palettes = {
  iris: Color3.create(0.79, 0.09, 1),
  aurora: Color3.create(0.03, 1, 0.55),
  ember: Color3.create(1, 0.28, 0.11)
}
type Palette = keyof typeof palettes

const placements: Array<[x: number, z: number, clearance: number, turn: number, scale: number, palette: Palette]> = [
  [24.0, 11.0, 0.19, 9, 0.98, 'iris'],
  [13.0, 14.0, 0.31, 46, 1.13, 'aurora'],
  [42.6, 22.0, 0.62, -62, 1.12, 'ember'],
  [9.1, 30.5, 0.23, 28, 1.07, 'aurora'],
  [38.6, 38.3, 0.32, -24, 1.08, 'iris'],
  [22.8, 47.7, 0.51, 12, 1.22, 'ember'],
  [35.5, 54.6, 0.42, -53, 1.12, 'aurora'],
  [25.0, 67.4, 0.47, 24, 1.21, 'iris'],
  [7.2, 83.2, 0.19, 48, 1.06, 'ember'],
  [37.2, 89.6, 0.32, -31, 1.15, 'aurora']
]

const landings: Array<[x: number, z: number]> = [
  [19, 7.0], [35, 8.5], [6.2, 15.7], [30, 20], [18.0, 26.6], [28.9, 33.4],
  [41, 35.9], [11.6, 41.5], [28.0, 43.2], [10.4, 54.2], [25.5, 58.6],
  [36.7, 50.9], [7.9, 65.7], [16.7, 73.0], [32.3, 72.9], [42.4, 76.9],
  [24, 79.7], [17.5, 87.4], [33.1, 93.1],
  [40.1, 39.57], [26.77, 68.68], [39.3, 91.1]
]
const degrees = Math.PI / 180
const ease = (t: number) => {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}

interface Portal {
  root: Entity
  motes: Entity
  core: Entity
  stardust: Entity
  center: ReturnType<typeof Vector3.create>
  home: Vector3
  rotation: number
  scale: number
  color: Color3
  seed: number
  clock: number
  period: number
  open: number
  visible: boolean
  occupied: boolean
  dimDelay: number
  dimSpan: number
}

interface PortalEvents {
  travel: (source: Vector3, destination: Vector3) => void
  open: (position: Vector3) => void
  dim: (position: Vector3, exit: boolean) => void
}

export function createPortals(arena: Arena, events: PortalEvents) {
  let age = 0
  let mode: 'drift' | 'ready' | 'dim' = 'drift'
  let dimTime = 0
  let prepareTime = 0
  let transitVersion = 0
  let pending = false
  let cooldown = 0.42
  let lastDestination: Vector3 | undefined

  function model(src: string, parent: Entity) {
    const entity = engine.addEntity()
    Transform.create(entity, { parent })
    GltfContainer.create(entity, { src: assetFolder + src + '.glb', visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
    return entity
  }

  const portals: Portal[] = placements.map(([originalX, originalZ, clearance, rotation, scale, palette], index) => {
    const { x, z } = keepOnQuarry(quarryX(originalX, originalZ), originalZ, 2.25)
    const home = Vector3.create(x, arena.walkHeight(x, z, 0) + 1.73 * scale + clearance, z)
    const root = engine.addEntity()
    Transform.create(root, { position: home })
    model('portal-' + palette, root)
    const core = model('portal-void', root)
    const stardust = model('core-stardust', root)
    const motes = model('motes-' + palette, root)
    // Visibility on the ancestor toggles the complete layered portal.
    VisibilityComponent.create(root, { visible: false, propagateToChildren: true })
    return {
      root, motes, core, stardust, home, center: Vector3.clone(home), rotation, scale, color: palettes[palette],
      seed: index * 1.963, clock: index === 0 ? 4.3 : (index * 3.17 + 1.2) % 16,
      period: 16 + index % 4 * 1.9, open: 0, visible: false, occupied: false, dimDelay: 0, dimSpan: 0
    }
  })
  const destinations = landings.flatMap(([originalX, z]) => {
    const x = quarryX(originalX, z)
    const y = arena.walkHeight(x, z, 0)
    const ground = Vector3.create(x, y + 0.25, z)
    const chest = Vector3.create(x, y + 1.0, z)
    if (!inQuarry(ground, 2) || arena.obstruction(chest, 0.41) ||
      portals.some(portal => flatDistance(ground, portal.home) < 1.65)) return []
    return [ground]
  })

  const light = engine.addEntity()
  Transform.create(light)
  LightSource.create(light, { color: palettes.iris, active: false, intensity: 0, range: 9.6, shadow: false,
    type: { $case: 'point', point: {} } })

  const exit = engine.addEntity()
  Transform.create(exit)
  VisibilityComponent.create(exit, { visible: false, propagateToChildren: true })
  model('portal-aurora', exit)
  const exitCore = model('portal-void', exit)
  const exitDust = model('core-stardust', exit)
  model('motes-aurora', exit)
  let exitPosition: Vector3 | undefined
  let exitHeading = 0
  let exitTime = 0
  let exitClosing = false

  function showExit(position: Vector3, heading: number) {
    exitPosition = Vector3.clone(position)
    exitHeading = heading
    exitTime = 0
    exitClosing = false
    const tr = Transform.getMutable(exit)
    tr.position = exitPosition
    tr.rotation = Quaternion.fromEulerDegrees(0, heading, 0)
    tr.scale = Vector3.Zero()
    VisibilityComponent.getMutable(exit).visible = true
    events.open(exitPosition)
  }

  function hideExit() {
    exitPosition = undefined
    VisibilityComponent.getMutable(exit).visible = false
  }

  function closeExit() {
    if (!exitPosition || exitClosing) return
    exitClosing = true
    exitTime = 0
    events.dim(exitPosition, true)
  }

  function reset() {
    hideExit()
    mode = 'drift'
    dimTime = prepareTime = age = 0
    cooldown = 0.42
    pending = false
    transitVersion++
    lastDestination = undefined
    for (const [i, portal] of portals.entries()) {
      portal.clock = i === 0 ? 4.3 : (i * 3.17 + 1.2) % 16
      portal.occupied = false
      portal.open = 0
      portal.visible = false
      VisibilityComponent.getMutable(portal.root).visible = false
    }
    LightSource.getMutable(light).active = false
  }

  function prepareShutdown() {
    mode = 'ready'
    prepareTime = 0
    transitVersion++
    pending = false
    for (const portal of portals) portal.occupied = false
  }

  function shutdown() {
    if (mode === 'dim') return
    mode = 'dim'
    dimTime = 0
    const first = Math.floor(Math.random() * portals.length)
    for (const [i, portal] of portals.entries()) {
      portal.dimDelay = i === first ? 0 : Math.random() * .50
      portal.dimSpan = .44 + Math.random() * .30
    }
  }

  function hideAll() {
    hideExit()
    for (const portal of portals) {
      portal.open = 0
      portal.visible = false
      VisibilityComponent.getMutable(portal.root).visible = false
    }
    LightSource.getMutable(light).active = false
  }

  function touch(portal: Portal, player: Vector3) {
    if (portal.open < 0.72) return false
    const turn = (portal.rotation + Math.sin(age * 0.43 + portal.seed) * 12) * degrees
    const x = player.x - portal.center.x
    const z = player.z - portal.center.z
    const width = (x * Math.cos(turn) - z * Math.sin(turn)) / portal.scale
    const depth = (x * Math.sin(turn) + z * Math.cos(turn)) / portal.scale
    const bodyY = clamp(portal.center.y, player.y + 0.56, player.y + 1.62)
    const height = (bodyY - portal.center.y) / portal.scale
    return width ** 2 / 0.96 ** 2 + depth ** 2 / 0.88 ** 2 + height ** 2 / 1.22 ** 2 < 1
  }

  function travel(portal: Portal) {
    const options = destinations.filter(target => flatDistance(portal.center, target) > 7 && target !== lastDestination)
    if (!options.length) return
    const destination = options[Math.floor(Math.random() * options.length)]
    const source = Vector3.clone(portal.center)
    lastDestination = destination
    cooldown = 1.55
    pending = true
    const request = ++transitVersion
    void movePlayerTo({ newRelativePosition: destination })
      .then(() => {
        if (request === transitVersion) events.travel(source, destination)
      })
      .catch(error => {
        if (request === transitVersion) console.error('[Chiri] Portal travel failed', error)
      })
      .finally(() => {
        if (request === transitVersion) pending = false
      })
  }

  function update(dt: number, player: Vector3, canTravel: boolean) {
    age += dt
    if (exitPosition) {
      exitTime += dt
      const openness = exitClosing ? 1 - ease(exitTime / EXIT_CLOSE_SECONDS) : ease(exitTime / .74)
      if (exitClosing && openness <= 0) hideExit()
      else {
        const tr = Transform.getMutable(exit)
        tr.scale = Vector3.scale(Vector3.One(), openness * (1.18 + .04 * Math.sin(age * 3)))
        tr.rotation = Quaternion.fromEulerDegrees(0, exitHeading + Math.sin(age * 1.6) * 3, 0)
        Transform.getMutable(exitCore).rotation = Quaternion.fromEulerDegrees(4, age * 28, 0)
        Transform.getMutable(exitDust).rotation = Quaternion.fromEulerDegrees(0, -age * 26, 8)
      }
    }
    cooldown -= dt
    if (mode === 'ready') prepareTime += dt
    if (mode === 'dim') dimTime += dt
    const checkTravel = canTravel && mode === 'drift' && inQuarry(player) && !pending && cooldown <= 0
    let nearest: Portal | undefined
    let nearestDistance = 18
    for (const portal of portals) {
      const previous = portal.open
      if (mode === 'drift') {
        portal.clock += dt
        if (portal.clock >= portal.period) {
          portal.clock -= portal.period
          portal.period = 16.4 + Math.random() * 6.6
        }
        const opening = ease(portal.clock / 1.45)
        const closing = 1 - ease((portal.clock - portal.period + 4.9) / 1.6)
        portal.open = opening * closing
        if (canTravel && flatDistance(portal.center, player) < 15) {
          if (previous < .32 && portal.open >= .32) events.open(portal.center)
          if (previous > .65 && portal.open <= .65) events.dim(portal.center, false)
        }
      } else if (mode === 'ready') {
        portal.open += (1 - portal.open) * Math.min(1, dt * (1.65 + prepareTime * 0.24))
      } else {
        const progress = (dimTime - portal.dimDelay) / portal.dimSpan
        portal.open = 1 - ease(progress)
        if (previous > 0.65 && portal.open <= 0.65) events.dim(portal.center, false)
      }

      const visible = portal.open > 0.014
      if (visible !== portal.visible) {
        VisibilityComponent.getMutable(portal.root).visible = visible
        portal.visible = visible
      }
      if (!visible) {
        portal.occupied = false
        continue
      }
      const phase = age + portal.seed
      portal.center.y = portal.home.y + 0.20 * Math.sin(phase * 0.85)
      const ripple = 1 + 0.038 * Math.sin(phase * 2.5)
      const s = portal.scale * portal.open * ripple
      const tr = Transform.getMutable(portal.root)
      tr.position = Vector3.clone(portal.center)
      tr.rotation = Quaternion.fromEulerDegrees(Math.sin(phase * 0.69) * 12,
        portal.rotation + Math.sin(age * 0.43 + portal.seed) * 12, Math.sin(phase * 1.02) * 7)
      tr.scale = Vector3.create(s * (0.6 + portal.open * 0.4), s, s)
      Transform.getMutable(portal.motes).rotation = Quaternion.fromEulerDegrees(phase * 17, phase * 36, phase * 27)
      const breath = 1 + Math.sin(phase * 2.1) * 0.025
      const vortex = Transform.getMutable(portal.core)
      vortex.scale = Vector3.create(breath, 1 - (breath - 1) * 0.6, breath)
      vortex.rotation = Quaternion.fromEulerDegrees(Math.sin(phase * 0.86) * 8, phase * 24, Math.sin(phase) * 6)
      const dust = Transform.getMutable(portal.stardust)
      dust.rotation = Quaternion.fromEulerDegrees(Math.sin(phase * 0.62) * 4, -phase * 18, Math.sin(phase * 0.8) * 3)
      const drift = 1 + Math.sin(phase * 1.35) * 0.035
      dust.scale = Vector3.create(drift, 1, drift)

      const overlap = canTravel && touch(portal, player)
      if (checkTravel && !pending && overlap && !portal.occupied) travel(portal)
      portal.occupied = overlap
      const distance = Vector3.distance(portal.center, player)
      if (distance < nearestDistance) {
        nearestDistance = distance
        nearest = portal
      }
    }
    const settings = LightSource.getMutable(light)
    if (!nearest || !canTravel || mode !== 'drift') {
      settings.active = false
    } else {
      settings.active = true
      settings.color = nearest.color
      settings.intensity = nearest.open * 365 * (1 - nearestDistance / 18)
      Transform.getMutable(light).position = Vector3.clone(nearest.center)
    }
  }

  return { reset, prepareShutdown, shutdown, hideAll, showExit, closeExit, update,
    shutdownComplete: () => mode === 'dim' && portals.every(portal => !portal.visible) }
}

