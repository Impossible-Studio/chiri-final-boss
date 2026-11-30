import { Vector3 } from '@dcl/sdk/math'
import { flatDistance, inQuarry, type Arena } from './arena'

interface Shot {
  owner: 'player' | 'boss'
  position: Vector3
  velocity: Vector3
  age: number
  dropping: boolean
}

export function dodgeHeading(arena: Arena, origin: Vector3, velocity: Vector3, player: Vector3, shots: readonly Shot[]) {
  let crossing: { shot: Shot; point: Vector3; time: number } | undefined
  // Let close-range throws and shots during committed attacks stay reliable.
  for (const shot of shots) {
    if (shot.owner !== 'player' || shot.dropping || shot.age < 0.10 || flatDistance(origin, shot.position) > 15) continue
    for (const time of [0.18, 0.24, 0.30, 0.37, 0.45]) {
      const flight = Vector3.add(shot.position, Vector3.scale(shot.velocity, time))
      flight.y -= 7 * time * time
      const intercept = Vector3.add(origin, Vector3.scale(velocity, time * 0.68))
      if (Vector3.distance(flight, intercept) > 1.55 || !arena.clearPath(shot.position, flight, 0.24)) continue
      if (!crossing || time < crossing.time) crossing = { shot, point: flight, time }
      break
    }
  }
  if (!crossing) return undefined

  const incoming = crossing.shot.velocity
  const horizontal = Math.atan2(incoming.x, incoming.z)
  const ground = arena.walkHeight(origin.x, origin.z)
  let safest: number | undefined
  let best = 0
  for (const angle of [horizontal + 1.57, horizontal - 1.57, horizontal + 1.15, horizontal - 1.15]) {
    const dx = Math.sin(angle)
    const dz = Math.cos(angle)
    let room = 0
    let surface = ground
    for (const distance of [0.56, 1.12, 1.70, 2.28, 3.0]) {
      const advance = Vector3.create(origin.x + dx * distance, origin.y, origin.z + dz * distance)
      if (!inQuarry(advance, 3.75)) break
      const top = arena.walkHeight(advance.x, advance.z)
      if (top - surface > 0.64 || surface - top > 1.05) break
      surface = top
      room = distance
    }
    if (room < 2.28) continue
    const reachable = Math.min(room, 11.55 * crossing.time)
    const dodge = Vector3.create(origin.x + dx * reachable, origin.y, origin.z + dz * reachable)
    const clearance = Vector3.distance(dodge, crossing.point)
    const cover = arena.clearPath(player, dodge, 0.24) ? 0 : 1.20
    const score = clearance + cover + room * 0.26 + flatDistance(player, dodge) * 0.075
    if (clearance > 1.78 && score > best) {
      safest = angle
      best = score
    }
  }
  return safest
}

