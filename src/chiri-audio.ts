import { AudioSource, engine, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'

const root = 'assets/audio/chiri/'
const tracks = {
  menu: { file: 'quarry-menu', volume: 0.39 },
  combat: { file: 'quarry-combat', volume: 0.42 }
} as const
type Track = keyof typeof tracks
type Music = Track | 'quiet'
const cues = {
  'menu-confirm': 0.55,
  pickup: 0.61,
  'avatar-jump': .32,
  'avatar-step': .37,
  'player-throw': 0.68,
  'charge-start': .43,
  'charge-ready': .66,
  'charge-restored': .35,
  'charge-throw': .72,
  'charge-hit': .72,
  'boss-throw': 0.86,
  'stone-impact': 0.78,
  'avatar-hit': 0.86,
  'boss-hit': 0.81,
  'tentacle-hit': 0.91,
  'tentacle-swing': 0.85,
  warning: 0.60,
  'boss-jump': 0.34,
  'crystal-catch': 0.72,
  'boss-land': 0.40,
  'boss-step': 0.13,
  'boss-death': 0.90,
  'portal-travel': 0.69,
  'portal-open': .38,
  'portal-close': .43,
  'portal-shutdown': 0.68,
  farewell: .47,
  'finale-pull': .78,
  'finale-flash': .88,
  defeat: 0.78,
  victory: 0.78
} as const

export type Cue = keyof typeof cues
const clip = (name: string) => root + name + '.wav'

export function createAudio() {
  let music: Music = 'menu'
  const layers = (Object.keys(tracks) as Track[]).map(key => {
    const entity = engine.addEntity()
    Transform.create(entity)
    const active = key === 'menu'
    const volume = active ? tracks[key].volume : 0
    AudioSource.create(entity, { audioClipUrl: clip(tracks[key].file), loop: true, playing: active, global: true, volume })
    return { key, entity, active, volume }
  })
  const pool = Array.from({ length: 16 }, () => {
    const entity = engine.addEntity()
    Transform.create(entity)
    return entity
  })
  let head = 0

  function setMusic(next: Music) {
    if (next === music) return
    music = next
    const layer = layers.find(item => item.key === next)
    if (layer && !layer.active) {
      AudioSource.playSound(layer.entity, clip(tracks[layer.key].file))
      layer.active = true
    }
  }

  function update(dt: number) {
    for (const layer of layers) {
      if (!layer.active) continue
      const target = music === layer.key ? tracks[layer.key].volume : 0
      if (Math.abs(layer.volume - target) <= 0.004) {
        if (layer.volume !== target) {
          layer.volume = target
          AudioSource.getMutable(layer.entity).volume = target
        }
        if (target === 0) {
          AudioSource.stopSound(layer.entity)
          layer.active = false
        }
        continue
      }
      layer.volume += (target - layer.volume) * (1 - Math.exp(-4.8 * dt))
      AudioSource.getMutable(layer.entity).volume = layer.volume
    }
  }

  function play(name: Cue, position?: Vector3, variation = 0.06) {
    const entity = pool[head]
    head = (head + 1) % pool.length
    if (position) Transform.getMutable(entity).position = Vector3.clone(position)
    AudioSource.createOrReplace(entity, {
      audioClipUrl: clip(name), global: !position, volume: cues[name],
      pitch: 1 + variation * (Math.random() * 2 - 1), loop: false, playing: true, currentTime: 0
    })
  }
  function stop(name: Cue) {
    for (const entity of pool) {
      const source = AudioSource.getOrNull(entity)
      if (source?.playing && source.audioClipUrl === clip(name)) AudioSource.stopSound(entity)
    }
  }

  return { setMusic, update, play, stop }
}

