import { engine, GltfContainer, Transform, type Entity } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { clamp, edgeDistance, flatDistance, inQuarry, MODELS, NEST, type Arena, type Contact } from './arena'
import { keepOnQuarry } from './quarry-outline'

const UP = Vector3.Up()
const TENTACLES = 6
const JOINTS = 4
const REACH = 2.36
const DEG = 180 / Math.PI
const headings = [0, 0.46, -0.46, 0.85, -0.85, 1.25, -1.25, 1.68, -1.68, 2.3, -2.3, Math.PI]
const point = (angle: number, distance = 1) => Vector3.create(Math.sin(angle) * distance, 0, Math.cos(angle) * distance)
const direction = (origin: Vector3, target: Vector3) => Math.atan2(target.x - origin.x, target.z - origin.z)
const angleDelta = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from))
const smooth = (t: number) => t * t * (3 - 2 * t)

export const fleeSpeed = (range: number) => 3.28 * clamp(3.9 + (11 - range) * 0.105, 3.15, 4.65)

interface Motion {
  mode: 'still' | 'flee' | 'approach' | 'dash'
  speed: number
  target?: Vector3
  heading?: number
  coverFrom?: Vector3
}

export interface AirPose {
  tuck: number
  landing?: boolean
  grips?: Array<{ arm: number; contact: Contact; weight: number }>
}

interface Step {
  from: Contact
  to: Contact
  time: number
  duration: number
}

interface Tentacle {
  angle: number
  links: Entity[]
  claw: Entity
  contact: Contact
  step?: Step
}

export function creature(arena: Arena, onFootfall?: (point: Vector3) => void) {
  const origin = Vector3.clone(NEST)
  const core = model('core')
  const velocity = Vector3.Zero()
  let runHeading = 0
  let plannedHeading = 0
  let lookHeading = Math.PI
  let poseTime = 0
  let turnTimer = 0
  let stepTimer = 0
  let lastFoot = -1
  let lastMotion: Motion['mode'] = 'still'
  let ground = arena.walkHeight(origin.x, origin.z)

  const feet: Tentacle[] = Array.from({ length: TENTACLES }, (_, index) => ({
    angle: index * Math.PI * 2 / TENTACLES + Math.PI / 6,
    links: Array.from({ length: JOINTS }, () => model('limb')),
    claw: model('claw'),
    contact: rest(index * Math.PI * 2 / TENTACLES + Math.PI / 6)
  }))

  function model(name: string) {
    const entity = engine.addEntity()
    Transform.create(entity)
    GltfContainer.create(entity, { src: MODELS + name + '.glb', visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
    return entity
  }

  function rest(angle: number, lead = 0): Contact {
    const offset = point(angle, REACH)
    return arena.foothold(origin.x + offset.x + velocity.x * lead, origin.z + offset.z + velocity.z * lead, origin)
  }

  function reset() {
    Object.assign(origin, NEST)
    Object.assign(velocity, Vector3.Zero())
    ground = arena.walkHeight(origin.x, origin.z)
    runHeading = plannedHeading = poseTime = turnTimer = stepTimer = 0
    lookHeading = Math.PI
    lastFoot = -1
    lastMotion = 'still'
    plantFeet()
    render()
  }

  function plan(target: Vector3, desired: number, fleeing: boolean, speed: number, coverFrom?: Vector3) {
    let best = -Infinity
    let result = desired
    const targetRange = flatDistance(origin, target)
    const lookAhead = clamp(speed * 0.52 + 1.7, 3.6, 8.6)
    for (const shift of headings) {
      const angle = desired + shift
      const dir = point(angle)
      let penalty = Math.abs(shift) * 0.77 + Math.abs(angleDelta(runHeading, angle)) * 0.40
      let distance = 0
      let height = ground
      for (let metres = 0.65; metres <= lookAhead; metres += 0.65) {
        const test = Vector3.add(origin, Vector3.scale(dir, metres))
        if (!inQuarry(test, 3.65)) break
        const y = arena.walkHeight(test.x, test.z)
        if (y - height > 0.74) break
        if (y > height + 0.14) penalty += 0.14
        height = y
        distance = metres
      }
      const future = Vector3.add(origin, Vector3.scale(dir, distance))
      const nearTarget = Vector3.add(origin, Vector3.scale(dir, Math.min(distance, Math.max(2.0, targetRange))))
      const progress = fleeing ? flatDistance(future, target) - targetRange : targetRange - flatDistance(nearTarget, target)
      future.y = height + 1.88
      const cover = coverFrom && distance > 2.4 && !arena.clearPath(coverFrom, future, 0.25) ? 1.42 : 0
      const score = distance * (fleeing ? 0.82 : 0.56) + progress * (fleeing ? 0.39 : 0.97) + cover - penalty - Math.max(0, 6.5 - edgeDistance(future)) * 0.24
      if (score > best) {
        best = score
        result = angle
      }
    }
    return result
  }

  function chooseArm(target: Vector3, exclude = -1) {
    const bearing = direction(origin, target)
    let choice = 0
    let closest = Infinity
    for (const [i, foot] of feet.entries()) {
      if (i === exclude) continue
      const score = Math.abs(angleDelta(foot.angle, bearing)) + (foot.step ? 0.28 : 0)
      if (score < closest) {
        closest = score
        choice = i
      }
    }
    return choice
  }

  function move(dt: number, player: Vector3, motion: Motion) {
    poseTime += dt
    const { mode, speed } = motion
    const target = motion.target ?? player
    if (lastMotion !== mode) turnTimer = 0
    lastMotion = mode
    turnTimer -= dt
    if (mode === 'dash') {
      runHeading = plannedHeading = motion.heading ?? direction(origin, target)
    } else if (turnTimer <= 0 && speed > 0) {
      const fleeing = mode === 'flee'
      const desired = fleeing ? direction(target, origin) + Math.sin(poseTime * 1.12) * 0.31 : direction(origin, target)
        plannedHeading = plan(target, desired, fleeing, speed, motion.coverFrom)
        turnTimer = 0.085
    }
    runHeading += angleDelta(runHeading, plannedHeading) * (1 - Math.exp(-11 * dt))
    lookHeading += angleDelta(lookHeading, direction(origin, player)) * (1 - Math.exp(-6.5 * dt))

    const advance = point(runHeading, speed)
    let { x: nextX, z: nextZ } = keepOnQuarry(origin.x + advance.x * dt, origin.z + advance.z * dt, 3.65)
    let nextHeight = arena.walkHeight(nextX, nextZ)
    if (nextHeight - ground > 0.77) {
      // Let the body slide along a wall while the gait looks for a new bearing.
      if (arena.walkHeight(nextX, origin.z) - ground <= 0.77) nextZ = origin.z
      else if (arena.walkHeight(origin.x, nextZ) - ground <= 0.77) nextX = origin.x
      else {
        nextX = origin.x
        nextZ = origin.z
      }
      if (!inQuarry(Vector3.create(nextX, 0, nextZ), 3.65)) {
        nextX = origin.x
        nextZ = origin.z
      }
      nextHeight = arena.walkHeight(nextX, nextZ)
      turnTimer = 0
    }
    velocity.x = (nextX - origin.x) / dt
    velocity.y = 0
    velocity.z = (nextZ - origin.z) / dt
    origin.x = nextX
    origin.z = nextZ
    ground = nextHeight
    const posture = ground + (mode === 'dash' ? 1.57 : 1.88) + Math.sin(poseTime * (2.3 + speed * 0.78)) * 0.105
    origin.y += (posture - origin.y) * (1 - Math.exp(-9 * dt))
  }

  function moveAir(dt: number, player: Vector3, position: Vector3) {
    poseTime += dt
    lookHeading += angleDelta(lookHeading, direction(origin, player)) * (1 - Math.exp(-5.5 * dt))
    Object.assign(velocity, Vector3.scale(Vector3.subtract(position, origin), 1 / dt))
    Object.assign(origin, position)
  }

  function plantFeet() {
    ground = arena.walkHeight(origin.x, origin.z)
    stepTimer = 0
    for (const foot of feet) {
      foot.step = undefined
      foot.contact = rest(foot.angle)
    }
  }

  function walk(dt: number, occupied = -1) {
    stepTimer -= dt
    let moving = 0
    let next = -1
    const pace = clamp(Math.hypot(velocity.x, velocity.z) / 13, 0, 1)
    let threshold = 0.47 + pace * 0.56
    let destination: Contact | undefined
    let footfall: Vector3 | undefined
    for (const [i, foot] of feet.entries()) {
      if (i === occupied) continue
      if (foot.step) {
        foot.step.time += dt
        if (foot.step.time >= foot.step.duration) {
          foot.contact = foot.step.to
          foot.step = undefined
          footfall = foot.contact.point
        } else {
          moving++
          continue
        }
      }

      const target = rest(foot.angle, 0.19 - pace * 0.06)
      const demand = Vector3.distance(target.point, foot.contact.point) - (lastFoot === i ? 0.21 : 0)
      if (demand > threshold) {
        threshold = demand
        next = i
        destination = target
      }
    }
    if (footfall && pace > 0.12) onFootfall?.(footfall)
    if (next >= 0 && destination && stepTimer <= 0 && moving < (occupied < 0 ? 3 : 2)) {
      const foot = feet[next]
      foot.step = { from: foot.contact, to: destination, time: 0, duration: clamp(0.34 - threshold * 0.04 - pace * 0.17, 0.11, 0.31) }
      stepTimer = 0.073 - pace * 0.043
      lastFoot = next
    }
  }

  function releaseArm(index: number, contact: Contact) {
    const foot = feet[index]
    foot.contact = contact
    foot.step = { from: contact, to: rest(foot.angle), time: 0, duration: 0.29 }
  }

  function swing(foot: Tentacle) {
    if (!foot.step) return foot.contact
    const t = clamp(foot.step.time / foot.step.duration, 0, 1)
    const eased = smooth(t)
    const p = Vector3.lerp(foot.step.from.point, foot.step.to.point, eased)
    p.y += Math.sin(Math.PI * t) * (0.43 + Math.min(0.42, Math.abs(foot.step.from.point.y - foot.step.to.point.y)))
    return { point: p, normal: Vector3.normalize(Vector3.lerp(foot.step.from.normal, foot.step.to.normal, eased)) }
  }

  function render(occupied = -1, reaching?: Contact, charge = 0, hit = 0, air?: AirPose, defeated = 0) {
    const body = Transform.getMutable(core)
    body.position = Vector3.clone(origin)
    const bob = Math.sin(poseTime * 3) * 2.5 * (1 - defeated)
    const lift = air ? clamp(velocity.y * -0.55, -15, 15) : 0
    body.rotation = Quaternion.fromEulerDegrees(2 + bob - charge * 10 + lift + defeated * 20, lookHeading * DEG,
      clamp(-velocity.x * 1.2, -18, 18) + hit * 9 + defeated * 65)
    const swell = 1 + charge * 0.1 + hit * 0.13 + Math.sin(poseTime * 3) * 0.019 * (1 - defeated)
    body.scale = Vector3.create(swell + defeated * 0.15, (2 - swell) * (1 - defeated * 0.49), swell + defeated * 0.07)

    for (const [i, foot] of feet.entries()) {
      const normal = point(foot.angle)
      const hip = Vector3.add(origin, Vector3.scale(normal, 1.05))
      hip.y -= 0.43
      let contact = i === occupied && reaching ? reaching : swing(foot)
      if (defeated > 0) {
        const resting = Vector3.add(origin, Vector3.scale(normal, REACH + 0.48))
        const onFloor = arena.foothold(resting.x, resting.z, origin)
        contact = { point: Vector3.lerp(contact.point, onFloor.point, defeated), normal: onFloor.normal }
      }
      const grip = air?.grips?.find(item => item.arm === i)
      if (air) {
        const tucked = Vector3.add(origin, Vector3.scale(normal, 1.92 + Math.sin(poseTime * 4 + i) * 0.22))
        tucked.y -= 1 + Math.cos(poseTime * 3.8 + i) * 0.6
        const support = air.landing ? rest(foot.angle) : contact
        contact = { point: Vector3.lerp(support.point, tucked, air.tuck), normal: UP }
        if (grip) contact = {
          point: Vector3.lerp(contact.point, grip.contact.point, grip.weight),
          normal: grip.weight > 0.5 ? grip.contact.normal : contact.normal
        }
      }
      const hand = Vector3.add(contact.point, Vector3.scale(contact.normal, 0.30))
      const horizontalReach = flatDistance(hip, hand)
      const bend = Vector3.add(hip, Vector3.scale(normal, 0.53 + Math.min(0.62, horizontalReach * 0.36)))
      bend.y += (0.59 + Math.sin(poseTime * 3.2 + i) * 0.12) * (1 - defeated)
      const wrist = Vector3.add(hand, Vector3.scale(contact.normal, 0.61))
      let a = hip
      for (const [j, link] of foot.links.entries()) {
        const t = (j + 1) / JOINTS
        const inverse = 1 - t
        const b = Vector3.add(
          Vector3.add(Vector3.scale(hip, inverse ** 3), Vector3.scale(bend, 3 * inverse ** 2 * t)),
          Vector3.add(Vector3.scale(wrist, 3 * inverse * t ** 2), Vector3.scale(hand, t ** 3))
        )
        const delta = Vector3.subtract(b, a)
        const length = Vector3.length(delta)
        const tr = Transform.getMutable(link)
        const thickness = 1.05 - j * 0.132
        tr.position = Vector3.lerp(a, b, 0.5)
        tr.rotation = length > 0.01 ? Quaternion.fromToRotation(UP, Vector3.scale(delta, 1 / length)) : Quaternion.Identity()
        tr.scale = Vector3.create(thickness, length + 0.23 - j * 0.022, thickness)
        a = b
      }
      const claw = Transform.getMutable(foot.claw)
      claw.position = hand
      claw.rotation = Quaternion.multiply(Quaternion.fromToRotation(UP, contact.normal), Quaternion.fromEulerDegrees(0, foot.angle * DEG, 0))
      const clawSize = (i === occupied || grip ? 1.13 : 1) * (1 - defeated * 0.4)
      claw.scale = Vector3.create(clawSize, clawSize, clawSize)
    }
  }

  function collapse(dt: number, progress: number) {
    poseTime += dt
    Object.assign(velocity, Vector3.Zero())
    const roll = smooth(clamp(progress, 0, 1))
    const down = arena.walkHeight(origin.x, origin.z) + 0.72
    origin.y += (down - origin.y) * (1 - Math.exp(-6.7 * dt * roll))
    render(-1, undefined, 0, 0, undefined, roll)
  }

  reset()
  return { position: origin, velocity, chooseArm, armContact: (index: number) => swing(feet[index]),
    reset, move, moveAir, walk, render, releaseArm, plantFeet, collapse }
}

