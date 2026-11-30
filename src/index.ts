import { engine, EnvironmentFog, Skybox, Sun } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { readArena } from './arena'
import { startChase } from './chase'
import { setupChaseUi } from './chase-ui'
import { setupChaseMobile } from './chase-mobile'

const constantColor = (r: number, g: number, b: number) => ({
  keys: [{ time: 0, color: Color4.create(r, g, b, 1) }]
})

export function main() {
  const arena = readArena()
  if (!arena.stones.length) {
    console.error('[Chiri] Arena entities were missing from the scene snapshot')
    return
  }
  // The Creator Hub inspector cannot deserialize these components in the composite.
  Skybox.createOrReplace(engine.RootEntity, {
    skyboxTexture: 'assets/images/chiri-rift-sky.jpg',
    skyColors: {
      zenith: constantColor(.27, .34, .53),
      horizon: constantColor(.37, .34, .54),
      nadir: constantColor(.20, .18, .37)
    }
  })
  Sun.createOrReplace(engine.RootEntity, {
    visible: false, intensity: .83, color: constantColor(.74, .76, 1),
    direction: Vector3.create(-.35, -.85, -.42)
  })
  EnvironmentFog.createOrReplace(engine.RootEntity, { color: constantColor(.15, .125, .28), density: .0033 })
  const chase = startChase(arena)
  setupChaseUi(chase)
  setupChaseMobile(chase.hud)
}

