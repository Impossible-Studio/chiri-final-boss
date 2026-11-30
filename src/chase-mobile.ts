import { engine, InputAction, TouchScreenControls } from '@dcl/sdk/ecs'
import { isMobile } from '@dcl/sdk/platform'
import type { ChaseHud } from './chase'

const unused = [
  InputAction.IA_POINTER, InputAction.IA_SECONDARY,
  InputAction.IA_ACTION_3, InputAction.IA_ACTION_4, InputAction.IA_ACTION_5, InputAction.IA_ACTION_6
]

export function setupChaseMobile(hud: ChaseHud) {
  let wasPlaying: boolean | undefined
  engine.addSystem(() => {
    if (!isMobile()) return
    const playing = hud.phase === 'playing' && hud.health > 0 && hud.bossHealth > 0
    if (playing === wasPlaying) return
    wasPlaying = playing
    TouchScreenControls.createOrReplace(engine.RootEntity, {
      hideJoystick: !playing,
      hideCrosshair: !playing,
      mainAction: InputAction.IA_JUMP,
      touchInputs: [
        { inputAction: InputAction.IA_JUMP, hide: !playing },
        { inputAction: InputAction.IA_PRIMARY, hide: !playing },
        ...unused.map(inputAction => ({ inputAction, hide: true }))
      ]
    })
  })
}
