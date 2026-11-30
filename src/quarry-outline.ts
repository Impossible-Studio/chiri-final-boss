// The outer floor silhouette, from the entrance to the north end of the quarry.
// Each row is [distance north, west edge, east edge], in scene metres.
export const quarrySections = [
  [0.55, 15.3, 33.0],
  [6.8, 10.7, 36.4],
  [20.5, 6.0, 40.8],
  [33.0, 2.4, 44.8],
  [47.0, 0.65, 47.45],
  [58.8, 2.5, 45.5],
  [70.2, 5.9, 42.3],
  [84.0, 10.2, 36.9],
  [95.45, 17.1, 31.6]
] as const

export const QUARRY_RIM_WIDTH = 0.83
export const QUARRY_RIM_HEIGHT = 0.78
const centerX = 24
const centerZ = 48

export function quarryX(x: number, z: number) {
  const last = quarrySections.length - 1
  const next = quarrySections.findIndex(section => z <= section[0])
  const index = next < 0 ? last : Math.max(1, next)
  const [south, southwest, southeast] = quarrySections[index - 1]
  const [north, northwest, northeast] = quarrySections[index]
  const blend = Math.max(0, Math.min(1, (z - south) / (north - south)))
  // Keep the original centerline so the entrance and spawn point stay in place.
  const west = southwest + (northwest - southwest) * blend + QUARRY_RIM_WIDTH
  const east = southeast + (northeast - southeast) * blend - QUARRY_RIM_WIDTH
  return centerX + (x - centerX) * (x < centerX ? centerX - west : east - centerX) / centerX
}

const outline = [
  ...quarrySections.map(([z, west]) => [west, z]),
  ...[...quarrySections].reverse().map(([z, , east]) => [east, z])
]
const edges = outline.map(([x, z], index) => {
  const [nextX, nextZ] = outline[(index + 1) % outline.length]
  const length = Math.hypot(nextX - x, nextZ - z)
  const normalX = (nextZ - z) / length
  const normalZ = (x - nextX) / length
  const offset = x * normalX + z * normalZ
  return { normalX, normalZ, offset, centerClearance: centerX * normalX + centerZ * normalZ - offset }
})

export function quarryClearance(x: number, z: number) {
  let distance = Infinity
  for (const side of edges) {
    distance = Math.min(distance, x * side.normalX + z * side.normalZ - side.offset)
  }
  return distance
}

export function keepOnQuarry(x: number, z: number, margin: number) {
  let limit = 1
  for (const side of edges) {
    const clearance = x * side.normalX + z * side.normalZ - side.offset
    if (clearance < margin) {
      limit = Math.min(limit, (side.centerClearance - margin) / (side.centerClearance - clearance))
    }
  }
  return limit === 1 ? { x, z } : { x: centerX + (x - centerX) * limit, z: centerZ + (z - centerZ) * limit }
}
