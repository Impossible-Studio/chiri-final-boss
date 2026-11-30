import { engine, LightSource, Transform, VisibilityComponent, type Entity } from '@dcl/sdk/ecs'
import { Color3, Quaternion, Vector3 } from '@dcl/sdk/math'
import { clamp } from './arena'

const turn = Math.PI * 2
const goldenAngle = Math.PI * (3 - Math.sqrt(5))
const uniform = (size: number) => Vector3.create(size, size, size)

export function createImplosion(model: (name: string) => Entity) {
  const core = model('implosion-core')
  const ribbons = Array.from({ length: 4 }, () => model('implosion-orbit'))
  const bolts = Array.from({ length: 14 }, (_, index) => ({
    entity: model('implosion-bolt'),
    phase: index * goldenAngle,
    distance: 13 + (index * 13 % 8),
    altitude: 1 + (index * 11 % 12),
    central: index % 3 === 0
  }))
  const shards = Array.from({ length: 28 }, (_, index) => ({
    entity: model('implosion-shard'),
    phase: index * goldenAngle,
    distance: 7 + (index * 19 % 15),
    altitude: 1 + (index * 11 % 14),
    size: 1.25 + (index % 6) * .22
  }))
  const meshes = [core, ...ribbons, ...bolts.map(bolt => bolt.entity), ...shards.map(shard => shard.entity)]
  const light = engine.addEntity()
  Transform.create(light)
  LightSource.create(light, { type: { $case: 'point', point: {} }, active: false, shadow: false,
    range: 26, color: Color3.create(.38, .72, 1) })
  let running = false

  function update(center: Vector3, progress: number) {
    if (!running) {
      running = true
      for (const entity of meshes) VisibilityComponent.getMutable(entity).visible = true
      Transform.getMutable(light).position = center
    }

    const remaining = Math.max(0, 1 - progress)
    const gathering = remaining ** .83
    const forming = clamp(progress / .38, 0, 1)
    const compression = clamp((progress - .67) / .33, 0, 1)
    const coreSize = .001 + 6.4 * forming ** 1.1 * (1 - compression ** 2) ** 1.6
    const nucleus = Transform.getMutable(core)
    nucleus.position = center
    nucleus.rotation = Quaternion.fromEulerDegrees(22 + progress * 180, progress * 487, progress * -132)
    nucleus.scale = uniform(coreSize)

    for (const [i, entity] of ribbons.entries()) {
      const halo = Transform.getMutable(entity)
      const size = i < 2 ? (16.5 - 3.5 * i) * gathering : coreSize * (i === 2 ? 1.40 : 1.95)
      halo.position = center
      halo.scale = uniform(Math.max(.001, size))
      halo.rotation = Quaternion.fromEulerDegrees(15 + i * 44 + progress * (45 + i * 9),
        i * 67 + progress * (i % 2 ? -575 : 630), 20 * i + progress * 75)
    }

    for (const bolt of bolts) {
      const pulse = .58 + .42 * Math.sin(progress * 37 + bolt.phase) ** 2
      const angle = bolt.phase + progress * (5.1 + bolt.altitude * .028)
      const reach = bolt.distance * gathering
      const from = Vector3.add(center, Vector3.create(Math.cos(angle) * reach, bolt.altitude * gathering, Math.sin(angle) * reach))
      const inward = bolt.central ? coreSize * 1.22 : reach * .51
      const to = Vector3.add(center, Vector3.create(Math.cos(angle + .52) * inward,
        bolt.central ? coreSize * .24 : bolt.altitude * gathering * .49, Math.sin(angle + .52) * inward))
      const delta = Vector3.subtract(to, from)
      const length = Vector3.length(delta)
      const tr = Transform.getMutable(bolt.entity)
      tr.position = from
      if (length > .02) {
        const aim = Quaternion.lookRotation(Vector3.scale(delta, 1 / length))
        tr.rotation = Quaternion.multiply(aim, Quaternion.fromEulerDegrees(0, 0, angle * 70))
      }
      const thickness = Math.max(.001, Math.min(4.5, length * .40) * pulse)
      tr.scale = Vector3.create(thickness, thickness, Math.max(.001, length))
    }

    for (const shard of shards) {
      const angle = shard.phase + turn * progress * (.78 + shard.size * .32) + progress ** 3 * 4
      const radius = shard.distance * gathering
      const drift = Math.sin(angle * 2 + shard.phase) * remaining * 1.8
      const tr = Transform.getMutable(shard.entity)
      tr.position = Vector3.add(center, Vector3.create(Math.cos(angle) * radius,
        shard.altitude * remaining ** 1.18 + drift, Math.sin(angle) * radius))
      tr.rotation = Quaternion.fromEulerDegrees(angle * 116, angle * -63, angle * 80)
      tr.scale = uniform(Math.max(.001, shard.size * remaining ** .55 * (1.05 + .2 * Math.sin(angle * 4))))
    }

    const glow = LightSource.getMutable(light)
    glow.active = coreSize > .12
    glow.intensity = (220 + 1250 * forming) * (1 - compression)
  }

  function reset() {
    if (!running) return
    running = false
    for (const entity of meshes) VisibilityComponent.getMutable(entity).visible = false
    LightSource.getMutable(light).active = false
  }

  return { update, reset, active: () => running }
}
