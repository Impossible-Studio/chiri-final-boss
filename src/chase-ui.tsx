/** @jsx ReactEcs.createElement */
import { engine, RealmInfo, UiCanvasInformation } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import { isMobile } from '@dcl/sdk/platform'
import ReactEcs, { Label, ReactEcsRenderer, UiEntity } from '@dcl/sdk/react-ecs'
import { BOSS_HP, type Chase } from './chase'
import { PLAYER_HP } from './combat-rules'
import { languageNames, LOCALES, translate, type Copy, type Locale } from './chase-locale'

const cream = Color4.fromHexString('#FAE6FFFF')
const pale = Color4.fromHexString('#D7C0ECFF')
const magenta = Color4.fromHexString('#F882E8FF')
const cyan = Color4.fromHexString('#6DF4E6FF')
const ink = Color4.fromHexString('#241639FF')
const orange = Color4.fromHexString('#FFD08CFF')
const panel = Color4.create(0.09, 0.055, 0.16, 0.94)
const veil = Color4.create(0.09, 0.055, 0.16, 0.77)
const keyline = Color4.create(0.64, 0.48, 0.78, 0.4)
const leftAligned = 'middle-left' as const

const artRoot = 'assets/images/chiri-final-boss-'
const image = (name: string) => ({
  texture: { src: artRoot + name, wrapMode: 'clamp' as const, filterMode: 'bi-linear' as const },
  textureMode: 'stretch' as const
})
const uiArt = (name: string) => image('ui/' + name + '.png')

export function setupChaseUi(chase: Chase) {
  let locale: Locale = 'en'
  let showLanguages = false
  let confirmReturn = false
  const t: Copy = key => translate(locale, key)
  const toggleLanguage = () => { chase.menuSound(); showLanguages = !showLanguages }
  const selectLanguage = (next: Locale) => {
    chase.menuSound()
    locale = next
    showLanguages = false
  }
  ReactEcsRenderer.setUiRenderer(() => {
    const canvas = UiCanvasInformation.getOrNull(engine.RootEntity)
    const mobile = isMobile()
    const designWidth = mobile ? 1600 : 1920
    const designHeight = mobile ? 720 : 1080
    const canvasWidth = canvas?.width || designWidth
    const canvasHeight = canvas?.height || designHeight
    // React ECS applies its virtual-canvas scale to numeric JSX dimensions.
    const scale = Math.min(canvasWidth / designWidth, canvasHeight / designHeight)
    const width = canvasWidth / scale
    const height = canvasHeight / scale
    const touchScale = mobile ? Math.min(3.3, Math.max(1, 1 / scale)) : 1
    const narrow = width < height * 1.18
    const short = height < 790
    const safeLeft = Math.max(0, canvas?.screenInsetArea?.left ?? 0) / scale
    const safeRight = Math.max(0, canvas?.screenInsetArea?.right ?? 0) / scale
    const safeTop = Math.max(0, canvas?.screenInsetArea?.top ?? 0) / scale
    const safeBottom = Math.max(0, canvas?.screenInsetArea?.bottom ?? 0) / scale
    const localTools = !narrow && RealmInfo.getOrNull(engine.RootEntity)?.isPreview ? 134 : 0
    const { phase, suspended } = chase.hud
    if (phase !== 'menu' && phase !== 'paused') showLanguages = false
    if (phase !== 'paused') confirmReturn = false
    const languageProps = { t, locale, expanded: showLanguages, onToggle: toggleLanguage, onSelect: selectLanguage, touchScale }

    switch (phase) {
      case 'playing': return <Hud chase={chase} t={t} width={width} height={height}
        safeTop={safeTop} safeBottom={safeBottom} safeRight={safeRight} safeLeft={safeLeft}
        pauseRight={safeRight + localTools} mobile={mobile} mobileScale={touchScale} />
      case 'paused': return <PauseMenu chase={chase} t={t} confirming={confirmReturn}
        languagePicker={<LanguagePicker {...languageProps} width={256 * touchScale} />}
        choosingLanguage={mobile && showLanguages} touchScale={touchScale}
        onAsk={() => { chase.menuSound(); showLanguages = false; confirmReturn = true }}
        onCancel={() => { chase.menuSound(); confirmReturn = false }} />
      case 'victory': return <Letterbox chase={chase} t={t} safeBottom={safeBottom} width={width} height={height} />
      case 'won': return (
        <UiEntity uiTransform={{ width: '100%', height: '100%' }}>
          <Results chase={chase} t={t} short={short} narrow={narrow} />
          {chase.hud.cinemaWhite > 0 && <Tint color={Color4.create(1, 1, 1, chase.hud.cinemaWhite)} />}
        </UiEntity>
      )
      case 'lost': return <Defeat chase={chase} t={t} narrow={narrow} />
      case 'leaderboard':
      case 'menu': return (
        <UiEntity uiTransform={{ width: '100%', height: '100%' }} uiBackground={{ color: ink }}>
          <Backdrop asset="thumbnail.jpg" />
          <UiEntity uiTransform={{ positionType: 'absolute', position: { top: mobile ? '45%' : '59%', left: 0 },
            width: '100%', flexDirection: 'column', alignItems: 'center' }}>
            <PlayButton label={t(suspended ? 'resume' : 'play')} onClick={chase.begin} narrow={narrow} touchScale={touchScale} />
            <UiEntity uiTransform={{ margin: { top: 9 } }}>
              <Action label={t('leaderboard')} onClick={chase.openLeaderboard} width={(narrow ? 210 : 264) * touchScale}
                height={(narrow && !mobile ? 46 : 53) * touchScale} art="board-button" fontSize={(narrow ? 17 : 20) * touchScale} />
            </UiEntity>
          </UiEntity>
          <UiEntity uiTransform={{ positionType: 'absolute', position: { top: safeTop + 20, right: safeRight + 24 + localTools },
            flexDirection: 'column', alignItems: 'flex-end' }}>
            <LanguagePicker {...languageProps} width={160 * touchScale} />
          </UiEntity>
          {phase === 'leaderboard' && <Leaderboard chase={chase} t={t} width={width} height={height} />}
        </UiEntity>
      )
    }
  }, { screenInset: 'none' })
}

function LanguagePicker({ t, locale, expanded, onToggle, onSelect, width, touchScale }: {
  t: Copy; locale: Locale; expanded: boolean; onToggle: () => void; onSelect: (locale: Locale) => void; width: number;
  touchScale: number
}) {
  return (
    <UiEntity uiTransform={{ flexDirection: 'column', width }}>
      <Action label={t('language') + ' · ' + locale.toUpperCase()} onClick={onToggle} width={width}
        height={40 * touchScale} fontSize={17 * touchScale} />
      {expanded && <UiEntity uiTransform={{ flexDirection: 'column', width, margin: { top: 6 },
        borderWidth: 1, borderColor: keyline, borderRadius: 12, padding: { top: 5, bottom: 5 }, pointerFilter: 'block' }}
        uiBackground={{ color: panel }}>
        {LOCALES.map(language => (
          <UiEntity key={language} onMouseDown={() => onSelect(language)}
            uiTransform={{ width: '100%', height: 31 * touchScale, alignItems: 'center', justifyContent: 'center', pointerFilter: 'block' }}
            uiBackground={{ color: language === locale ? Color4.create(0.36, 0.17, 0.43, 0.78) : panel }}>
            <Label value={languageNames[language]} fontSize={17 * touchScale} color={locale === language ? cyan : cream} />
          </UiEntity>
        ))}
      </UiEntity>}
    </UiEntity>
  )
}

function PauseMenu({ chase, t, confirming, languagePicker, choosingLanguage, touchScale, onAsk, onCancel }: {
  chase: Chase; t: Copy; confirming: boolean; languagePicker: ReactEcs.JSX.Element;
  choosingLanguage: boolean; touchScale: number; onAsk: () => void; onCancel: () => void
}) {
  return (
    <UiEntity uiTransform={{ width: '100%', height: '100%', justifyContent: 'center', alignItems: 'center',
      pointerFilter: 'block' }} uiBackground={{ color: Color4.create(0, 0, 0, 0.54) }}>
      <UiEntity uiTransform={{ width: '90%', maxWidth: 430 * touchScale, flexDirection: 'column', alignItems: 'center',
        padding: { top: 24, bottom: 26, left: 25, right: 25 } }} uiBackground={uiArt('board-frame')}>
        {choosingLanguage ? languagePicker : confirming
          ? <UiEntity uiTransform={{ width: '100%', flexDirection: 'column', alignItems: 'center' }}>
              <Label value={t('confirmMenu')} fontSize={24 * touchScale} color={cream}
                uiTransform={{ width: '100%', height: 63 * touchScale }} />
              <UiEntity uiTransform={{ flexDirection: 'row', justifyContent: 'center', width: '100%',
                margin: { top: 8 } }}>
                <Action label={t('no')} onClick={onCancel} width={121 * touchScale} height={44 * touchScale}
                  art="board-button" fontSize={17 * touchScale} />
                <UiEntity uiTransform={{ margin: { left: 12 } }}>
                  <Action label={t('yes')} onClick={chase.backToMenu} width={121 * touchScale} height={44 * touchScale}
                    fontSize={17 * touchScale} />
                </UiEntity>
              </UiEntity>
            </UiEntity>
          : <UiEntity uiTransform={{ width: '100%', flexDirection: 'column', alignItems: 'center' }}>
              <Label value={t('paused')} fontSize={34 * touchScale} color={magenta}
                uiTransform={{ width: '100%', height: 58 * touchScale }} />
              <Action label={t('resume')} onClick={chase.resume} width={256 * touchScale} height={54 * touchScale}
                art="board-button" fontSize={22 * touchScale} />
              <UiEntity uiTransform={{ margin: { top: 12, bottom: 9 } }}>{languagePicker}</UiEntity>
              <Action label={t('menu')} onClick={onAsk} width={256 * touchScale} height={42 * touchScale} fontSize={17 * touchScale} />
            </UiEntity>}
      </UiEntity>
    </UiEntity>
  )
}

function Dialogue({ text, width, fontSize }: { text: string; width: number; fontSize: number }) {
  const size = Math.min(fontSize, width / 27)
  return (
    <UiEntity uiTransform={{ width, alignItems: 'center', flexDirection: 'column', flexShrink: 0,
      borderRadius: 18, borderWidth: 1, borderColor: keyline, padding: 9 }}
      uiBackground={{ color: Color4.create(0.05, 0.025, 0.11, .91) }}>
      <Label value="Chiri" color={magenta} fontSize={size * .8} uiTransform={{ width: '100%', height: size * 1.16 }} />
      {text.split('\n').map(line => (
        <Label key={line} value={line} color={cream} fontSize={size} textWrap="nowrap"
          uiTransform={{ width: '100%', height: size * 1.35 }} />
      ))}
    </UiEntity>
  )
}

function Backdrop({ asset }: { asset: string }) {
  return <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }}
    uiBackground={image(asset)} />
}

function Tint({ color }: { color: Color4 }) {
  return <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }}
    uiBackground={{ color }} />
}

function PlayButton({ label, onClick, narrow, touchScale = 1 }: {
  label: string; onClick: () => void; narrow: boolean; touchScale?: number
}) {
  return (
    <UiEntity onMouseDown={onClick} uiTransform={{ width: (narrow ? 236 : 330) * touchScale,
      height: (touchScale > 1 ? 60 : narrow ? 58 : 81) * touchScale,
      justifyContent: 'center', alignItems: 'center', pointerFilter: 'block' }} uiBackground={image('button.png')}>
      <Label value={label} fontSize={(narrow || touchScale > 1 ? 24 : 31) * touchScale} color={cream} textWrap="nowrap"
        uiTransform={{ width: '91%', height: '100%' }} />
    </UiEntity>
  )
}

function Letterbox({ chase, t, safeBottom, width, height }: {
  chase: Chase; t: Copy; safeBottom: number; width: number; height: number
}) {
  const pull = chase.hud.implosion
  return (
    <UiEntity uiTransform={{ width: '100%', height: '100%', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center' }}>
      {chase.hud.cinemaFade > 0 && <Tint color={Color4.create(0.04, 0.025, 0.085, chase.hud.cinemaFade)} />}
      {pull === undefined && <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '5.5%' }}
        uiBackground={{ color: Color4.Black() }} />}
      {pull === undefined && <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: 0, left: 0 }, width: '100%', height: '5.5%' }}
        uiBackground={{ color: Color4.Black() }} />}
      {chase.hud.farewell && (
        <UiEntity uiTransform={{ margin: { bottom: 16 } }}>
          <Dialogue text={t('homeDialogue')} width={Math.min(580, width * .83)} fontSize={25} />
        </UiEntity>
      )}
      <UiEntity uiTransform={{ margin: { bottom: safeBottom + 18 } }}>
        <Action label={t('skip')} width={123} height={35} onClick={chase.skipVictory} />
      </UiEntity>
      {pull !== undefined && pull > .76 && <WhiteIris progress={(pull - .76) / .24} width={width} height={height} />}
    </UiEntity>
  )
}

function WhiteIris({ progress, width, height }: { progress: number; width: number; height: number }) {
  const close = Math.min(1, progress)
  const radius = Math.hypot(width, height) * .515 * (1 - close * close * (3 - 2 * close))
  const white = Color4.White()
  if (radius < 1) return <Tint color={white} />

  const midX = width / 2
  const midY = height / 2
  const start = Math.max(0, midY - radius)
  const end = Math.min(height, midY + radius)
  const count = Math.min(88, Math.max(20, Math.ceil((end - start) / 2)))
  const step = (end - start) / count
  const strips = Array.from({ length: count }, (_, i) => {
    const top = start + i * step
    const dy = top + step / 2 - midY
    const inset = midX - Math.sqrt(Math.max(0, radius * radius - dy * dy))
    if (inset <= 0) return null
    const h = step + Math.min(.28, step * .08)
    return (
      <UiEntity key={i} uiTransform={{ positionType: 'absolute', position: { top, left: 0 }, width: '100%', height: h }}>
        <UiEntity uiTransform={{ positionType: 'absolute', position: { left: 0, top: 0 }, width: inset, height: h }}
          uiBackground={{ color: white }} />
        <UiEntity uiTransform={{ positionType: 'absolute', position: { right: 0, top: 0 }, width: inset, height: h }}
          uiBackground={{ color: white }} />
      </UiEntity>
    )
  })
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%',
      overflow: 'hidden' }}>
      {start > 0 && <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 },
        width: '100%', height: start + .3 }} uiBackground={{ color: white }} />}
      {end < height && <UiEntity uiTransform={{ positionType: 'absolute', position: { top: end - .3, left: 0 },
        width: '100%', height: height - end + .3 }} uiBackground={{ color: white }} />}
      {strips}
    </UiEntity>
  )
}

function Screen({ asset, narrow, children, decoration }: {
  asset: string; narrow: boolean; children?: ReactEcs.JSX.Element | ReactEcs.JSX.Element[]; decoration?: ReactEcs.JSX.Element
}) {
  return (
    <UiEntity uiTransform={{ width: '100%', height: '100%', flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }} uiBackground={{ color: ink }}>
      <Backdrop asset={asset} />
      <UiEntity uiTransform={{ width: narrow ? '88%' : '43%', maxWidth: 610, minWidth: narrow ? 0 : 458, flexDirection: 'column',
        alignItems: 'stretch', flexShrink: 0, padding: { left: narrow ? 13 : 25, right: narrow ? 13 : 25, top: 14, bottom: 14 },
        borderWidth: 1, borderColor: keyline, borderRadius: 18 }} uiBackground={{ color: panel }}>
        {children}
        {decoration}
      </UiEntity>
    </UiEntity>
  )
}

function ScoreElectricity({ time }: { time: number }) {
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }}>
      {Array.from({ length: 12 }, (_, i) => {
        const edge = i % 4
        const vertical = edge >= 2
        const wave = (time * (1.55 + i * .057) + i * .38) % 1
        const track = 6 + 75 * (.5 + .5 * Math.sin(i * 3.87 + Math.floor(time * .9 + i) * 2.4))
        const along = `${track}%` as const
        const position = edge === 0 ? { top: -16, left: along } : edge === 1 ? { bottom: -16, left: along }
          : edge === 2 ? { left: -16, top: along } : { right: -16, top: along }
        const size = i < 8 ? 62 : 36
        return <UiEntity key={i} uiTransform={{ positionType: 'absolute', position, width: vertical ? 30 : size,
          height: vertical ? size : 30, opacity: .92 * Math.sin(Math.PI * wave) ** 4 }}
          uiBackground={uiArt(vertical ? 'score-electric-vertical' : 'score-electric')} />
      })}
    </UiEntity>
  )
}

function timeText(ms: number) {
  const total = Math.floor(ms / 1000)
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0') +
    '.' + Math.floor(ms / 100) % 10
}

function Results({ chase, t, short, narrow }: { chase: Chase; t: Copy; short: boolean; narrow: boolean }) {
  const stats = chase.hud.result
  if (!stats) return null
  const statusColor = stats.save === 'saved' ? cyan : stats.save === 'saveFailed' ? orange : pale
  return (
    <Screen asset="victory.png" narrow={narrow} decoration={<ScoreElectricity time={chase.hud.resultTime} />}>
      <Label value={t('victory')} fontSize={short ? 36 : 48} color={magenta}
        uiTransform={{ width: '100%', height: short ? 53 : 67 }} />
      <Label value={stats.player} fontSize={21} color={cream} uiTransform={{ width: '100%', height: 32 }} />
      <ResultRow label={t('score')} value={String(stats.score)} prominent narrow={narrow} />
      <ResultRow label={t('time')} value={timeText(stats.durationMs)} narrow={narrow} />
      <ResultRow label={t('hits')} value={stats.hits + ' / ' + stats.shots} narrow={narrow} />
      <ResultRow label={t('health')} value={stats.health + ' / ' + PLAYER_HP} narrow={narrow} />
      <Label value={t(stats.save)} fontSize={16} color={statusColor} uiTransform={{ width: '100%', height: 36 }} />
      <UiEntity uiTransform={{ width: '100%', alignItems: 'center', justifyContent: 'center', margin: { top: 4 } }}>
        <Action label={t('menu')} color={cyan} onClick={chase.backToMenu} width={224} height={46} />
      </UiEntity>
    </Screen>
  )
}

function Defeat({ chase, t, narrow }: { chase: Chase; t: Copy; narrow: boolean }) {
  return (
    <Screen asset="defeat.png" narrow={narrow}>
      <Label value={t('defeat')} fontSize={narrow ? 29 : 42} color={magenta} uiTransform={{ width: '100%', height: 63 }} />
      <Label value={t('tryAgain')} fontSize={20} color={cream} uiTransform={{ width: '100%', height: 62 }} />
      <UiEntity uiTransform={{ width: '100%', flexDirection: 'column', alignItems: 'center', margin: { top: 12 } }}>
        <PlayButton label={t('retry')} narrow={narrow} onClick={chase.begin} />
        <UiEntity uiTransform={{ margin: { top: 8 } }}>
          <Action label={t('menu')} width={218} height={41} onClick={chase.backToMenu} />
        </UiEntity>
      </UiEntity>
    </Screen>
  )
}

function ResultRow({ label, value, prominent = false, narrow }: { label: string; value: string; prominent?: boolean; narrow: boolean }) {
  return (
    <UiEntity uiTransform={{ width: '100%', height: prominent ? 50 : 36, flexDirection: 'row',
      alignItems: 'center', justifyContent: 'space-between', borderWidth: { bottom: 1 }, borderColor: keyline }}>
      <Label value={label} fontSize={narrow ? 15 : 19} color={pale} />
      <Label value={value} fontSize={prominent ? 34 : 19} color={prominent ? cyan : cream} font="monospace" />
    </UiEntity>
  )
}

function Leaderboard({ chase, t, width, height }: { chase: Chase; t: Copy; width: number; height: number }) {
  const { status, scores } = chase.leaderboard.board
  const compact = height < 790
  const boardWidth = Math.min(600, Math.round(width * 0.92))
  const boardHeight = Math.min(514, Math.round(height * 0.88))
  const rowHeight = Math.min(30, Math.floor((boardHeight - (compact ? 104 : 144)) / 11))
  const buttonWidth = Math.min(156, Math.floor(boardWidth * 0.37))
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%',
      justifyContent: 'center', alignItems: 'center', zIndex: 10 }}>
      <UiEntity onMouseDown={chase.backToMenu} uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 },
        width: '100%', height: '100%', pointerFilter: 'block' }}
        uiBackground={{ color: Color4.create(0.065, 0.035, 0.15, 0.42) }} />
      <UiEntity uiTransform={{ width: boardWidth, height: boardHeight, flexDirection: 'column', alignItems: 'stretch',
        padding: { left: boardWidth < 400 ? 20 : 38, right: boardWidth < 400 ? 20 : 38, top: compact ? 12 : 22,
          bottom: compact ? 14 : 24 }, pointerFilter: 'block' }} uiBackground={uiArt('board-frame')}>
        <Label value={t('leaderboard')} fontSize={boardWidth < 400 || compact ? 28 : 39} color={magenta}
          textWrap="nowrap" uiTransform={{ width: '100%', height: compact ? 41 : 55, flexShrink: 0 }} />
        <UiEntity uiTransform={{ flexDirection: 'column', justifyContent: 'center', width: '100%', flexGrow: 1 }}>
          {status === 'ready' && scores.length > 0
            ? <UiEntity uiTransform={{ flexDirection: 'column', width: '100%' }}>
                <BoardRow name={t('player')} score={t('score')} time={t('time')} place="#" height={rowHeight} heading />
                {scores.map((entry, index) =>
                  <UiEntity key={String(index)} uiTransform={{ width: '100%' }}>
                    <BoardRow name={entry.display_name} score={String(entry.score)} time={timeText(entry.duration_ms)}
                      place={String(index + 1)} height={rowHeight} />
                  </UiEntity>)}
              </UiEntity>
            : <Label value={t(status === 'unavailable' ? 'unavailable' : status === 'ready' ? 'empty' : 'loading')}
                fontSize={boardWidth < 400 ? 17 : 20} color={pale} uiTransform={{ width: '100%', height: 64 }} />}
        </UiEntity>
        <UiEntity uiTransform={{ width: '100%', flexDirection: 'row', justifyContent: 'center', alignItems: 'center',
          flexShrink: 0, margin: { top: compact ? 5 : 8 } }}>
          <Action label={t('close')} onClick={chase.backToMenu} width={buttonWidth} height={compact ? 34 : 42} />
          <UiEntity uiTransform={{ margin: { left: 9 } }}>
            <Action label={t('refresh')} onClick={() => { chase.menuSound(); chase.leaderboard.refresh() }}
              width={buttonWidth} height={compact ? 34 : 42}
              art="board-button" fontSize={buttonWidth < 135 ? 14 : 17} />
          </UiEntity>
        </UiEntity>
      </UiEntity>
    </UiEntity>
  )
}

function BoardRow({ name, score, time, place, height, heading = false }: {
  name: string; score: string; time: string; place: string; height: number; heading?: boolean
}) {
  const size = height <= 23 ? 13 : 16
  return (
    <UiEntity uiTransform={{ flexDirection: 'row', alignItems: 'center', width: '100%', height,
      borderWidth: { bottom: 1 }, borderColor: keyline, overflow: 'hidden' }}>
      <Label value={place} fontSize={size} color={pale} uiTransform={{ width: '9%', height }} />
      <Label value={name} fontSize={size} color={cream} textAlign={leftAligned} textWrap="nowrap" uiTransform={{ width: '48%', height, overflow: 'hidden' }} />
      <Label value={score} fontSize={size} color={heading ? pale : cyan} uiTransform={{ width: '22%', height }} />
      <Label value={time} fontSize={size} color={pale} uiTransform={{ width: '21%', height }} />
    </UiEntity>
  )
}

const notices: Record<Chase['hud']['signal'] | 'pickup', { art: string; color: Color4 }> = {
  flee: { art: 'notice-motion', color: cream },
  jump: { art: 'notice-motion', color: cream },
  dodge: { art: 'notice-motion', color: cream },
  approach: { art: 'notice-warning', color: orange },
  grabbing: { art: 'notice-warning', color: orange },
  windup: { art: 'notice-danger', color: cream },
  lunge: { art: 'notice-danger', color: cream },
  throw: { art: 'notice-danger', color: cream },
  hanging: { art: 'notice-crystal', color: cyan },
  recover: { art: 'notice-opening', color: cyan },
  hit: { art: 'notice-hit', color: cream },
  outside: { art: 'notice-guide', color: cream },
  pickup: { art: 'notice-pickup', color: cream }
}
const urgentSignals: ReadonlySet<Chase['hud']['signal']> = new Set(['outside', 'throw', 'lunge', 'windup'])

function Hud({ chase, t, width, height, safeTop, safeBottom, safeLeft, safeRight, pauseRight, mobile, mobileScale }: {
  chase: Chase; t: Copy; width: number; height: number;
  safeTop: number; safeBottom: number; safeLeft: number; safeRight: number; pauseRight: number;
  mobile: boolean; mobileScale: number
}) {
  const state = chase.hud
  const compact = width < height * 1.18 || height < 790
  const usableWidth = width - safeLeft - safeRight
  const side = compact ? 10 : 30
  const top = safeTop + (compact ? 10 : 30)
  const bottom = safeBottom + Math.round(height * (mobile ? 0.26 : compact ? 0.07 : 0.105))
  const playerWidth = mobile ? Math.min(usableWidth * .27, 172 * mobileScale)
    : compact ? Math.min(231, Math.round(usableWidth * 0.34)) : 256
  const bossWidth = mobile ? usableWidth * .49 : compact ? Math.min(535, usableWidth - playerWidth - side * 3)
    : Math.min(700, Math.round(width * 0.38))
  const bossLeft = Math.max(safeLeft + playerWidth + side * 2, Math.round((width - bossWidth) / 2))
  const noticeWidth = mobile ? usableWidth * .62 : Math.min(682, Math.round(usableWidth * (compact ? 0.92 : 0.5)))
  const noticeHeight = mobile ? 42 * mobileScale : compact ? 48 : 57
  const throwWidth = mobile ? Math.min(usableWidth * .49, 213 * mobileScale) : compact ? 208 : 262
  const signal = state.pickup && !urgentSignals.has(state.signal) ? 'pickup' : state.signal
  const notice = notices[signal]
  const showDistance = signal !== 'outside' && signal !== 'pickup'
  const showingIntro = state.introRemaining > 0
  const introWidth = Math.min(mobile ? usableWidth * .68 : usableWidth * .9, 660 * mobileScale)
  const introFontSize = Math.min((compact ? 23 : 28) * mobileScale, introWidth / 27)
  const introBottom = safeBottom + Math.round(height * (mobile ? .08 : .065))
  const noticeBottom = showingIntro ? Math.max(bottom, introBottom + Math.ceil(introFontSize * 3.86) + 26) : bottom
  return (
    <UiEntity uiTransform={{ width: '100%', height: '100%', justifyContent: 'flex-start', alignItems: 'center' }}>
      {state.flash > 0 && <Tint color={Color4.create(0.92, 0.14, 0.36, state.flash * 0.22)} />}
      <HealthCard art="health-player" top={top} left={safeLeft + side} width={playerWidth} compact={compact} uiScale={mobileScale}
        title={t('yourHealth')} value={String(state.health)} fraction={state.health / PLAYER_HP}
        trail={state.healthTrail / PLAYER_HP}
        color={state.health <= PLAYER_HP / 4 ? orange : cyan} />
      <HealthCard art="health-boss" top={top} left={bossLeft}
        width={bossWidth} compact={compact} uiScale={mobileScale}
        title={t('boss')} value={String(state.bossHealth) + ' / ' + BOSS_HP}
        fraction={state.bossHealth / BOSS_HP} trail={state.bossHealthTrail / BOSS_HP}
        color={state.bossFury > 0 ? Color4.fromHexString('#FF546DFF') : state.bossHit ? orange : magenta} />
      <UiEntity uiTransform={{ positionType: 'absolute', position: { top, right: pauseRight + side } }}>
        <Action label={(mobile ? '' : 'F · ') + t('pauseMenu')} onClick={chase.pause}
          width={mobile ? Math.min(usableWidth * .17, 98 * mobileScale) : compact ? 120 : 152}
          height={mobile ? 43 * mobileScale : compact ? 40 : 48} art="board-button"
          fontSize={mobile ? 15 * mobileScale : undefined} />
      </UiEntity>
      {!mobile && state.armed && <Reticle />}
      {showingIntro && (
        <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: introBottom, left: (width - introWidth) / 2 } }}>
          <Dialogue text={t('intro')} width={introWidth} fontSize={introFontSize} />
        </UiEntity>
      )}
      {(!showingIntro || urgentSignals.has(state.signal)) && (
        <UiEntity uiTransform={{
          positionType: 'absolute', position: { bottom: noticeBottom, left: safeLeft + Math.round((usableWidth - noticeWidth) / 2) },
          width: noticeWidth, height: noticeHeight, alignItems: 'center', justifyContent: 'center'
        }} uiBackground={uiArt(notice.art)}>
          <Label value={t(signal) + (showDistance ? '   ·   ' + Math.round(state.distance) + ' m' : '')}
            fontSize={mobile ? 15 * mobileScale : compact ? 16 : 21} color={notice.color}
            uiTransform={{ width: '86%', height: '100%' }} />
        </UiEntity>
      )}
      <UiEntity uiTransform={{ positionType: 'absolute', position: {
        bottom: (mobile ? noticeBottom : bottom) + (mobile || compact ? noticeHeight + 7 : 25),
        right: mobile ? (width - throwWidth) / 2 : safeRight + side
      }, width: throwWidth, flexDirection: 'column', alignItems: 'flex-end' }}>
        {(state.chargeProgress > 0 || state.chargeReady) && <UiEntity uiTransform={{ width: '100%',
          flexDirection: 'column', alignItems: 'center', padding: { left: 12, right: 12, bottom: 7 }, margin: { bottom: 6 },
          borderRadius: 12 }} uiBackground={{ color: panel }}>
          <Label value={t(state.chargeReady ? 'energyReady' : 'crystalCharging')} color={cyan}
            fontSize={mobile ? 14 * mobileScale : compact ? 14 : 17}
            uiTransform={{ width: '100%', height: 28 * mobileScale }} />
          <Meter fraction={state.chargeReady ? 1 : state.chargeProgress} color={cyan} />
        </UiEntity>}
        {state.armed && !mobile
          ? <Action label={'E · ' + t(state.chargeReady ? 'throwCharged' : 'throwRock')}
              onClick={chase.throwRock} width={throwWidth}
              height={compact ? 42 : 55} art="throw" fontSize={compact ? 16 : 21} />
          : <UiEntity uiTransform={{ width: '100%', height: mobile ? 38 * mobileScale : compact ? 40 : 46,
              justifyContent: 'center', alignItems: 'center' }}
              uiBackground={uiArt('rock-hint')}>
              <Label value={state.armed ? 'E · ' + t(state.chargeReady ? 'throwCharged' : 'throwRock') : t('rock')}
                color={state.armed ? cyan : pale} fontSize={mobile ? 14 * mobileScale : compact ? 13 : 16}
                uiTransform={{ width: '84%', height: '100%' }} />
            </UiEntity>}
      </UiEntity>
    </UiEntity>
  )
}

function HealthCard({ art, top, left, width, compact, uiScale, title, value, fraction, trail, color }: {
  art: string; top: number; left: number; width: number; compact: boolean; title: string; value: string;
  fraction: number; trail: number; color: Color4; uiScale: number
}) {
  const padding = compact ? 12 : 24
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top, left }, width, height: (compact ? 63 : 84) * uiScale,
      flexDirection: 'column', justifyContent: 'center', padding: { left: padding, right: padding } }} uiBackground={uiArt(art)}>
      <UiEntity uiTransform={{ width: '100%', height: (compact ? 29 : 34) * uiScale, flexDirection: 'row',
        alignItems: 'center', justifyContent: 'space-between' }}>
        <Label value={title} fontSize={(compact ? 13 : 17) * uiScale} color={cream} textAlign={leftAligned}
          uiTransform={{ flexGrow: 1, flexShrink: 1, height: '100%' }} />
        <Label value={value} fontSize={(compact ? 13 : 17) * uiScale} color={cream} font="monospace"
          uiTransform={{ flexShrink: 0, margin: { left: 4 } }} />
      </UiEntity>
      <Meter fraction={fraction} trail={trail} height={17 * uiScale} color={color} />
    </UiEntity>
  )
}

function Reticle() {
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: '50%', left: '50%' }, width: 0, height: 0 }}>
      <UiEntity uiTransform={{ positionType: 'absolute', position: { top: -1, left: -8 }, width: 16, height: 2 }}
        uiBackground={{ color: cyan }} />
      <UiEntity uiTransform={{ positionType: 'absolute', position: { top: -8, left: -1 }, width: 2, height: 16 }}
        uiBackground={{ color: cyan }} />
    </UiEntity>
  )
}

function Action({ label, width, height, color, onClick, art, fontSize }: {
  label: string; width: number; height: number; color?: Color4; onClick: () => void; art?: string; fontSize?: number
}) {
  return (
    <UiEntity onMouseDown={onClick} uiTransform={{
      width, height, justifyContent: 'center', alignItems: 'center', pointerFilter: 'block',
      borderRadius: art ? 0 : 9, borderWidth: art ? 0 : 1, borderColor: color ?? keyline
    }} uiBackground={art ? uiArt(art) : { color: color ?? veil }}>
      <Label value={label} fontSize={fontSize ?? (width < 130 ? 14 : 17)} color={color ? ink : cream}
        textWrap="nowrap" uiTransform={{ width: '90%', height: '100%' }} />
    </UiEntity>
  )
}

function Meter({ fraction, color, height = 9, trail = fraction }: {
  fraction: number; color: Color4; height?: number; trail?: number
}) {
  const percent = (value: number) => `${Math.round(value * 1000) / 10}%` as `${number}%`
  return (
    <UiEntity uiTransform={{ width: '100%', height, borderRadius: height / 2 }} uiBackground={{ color: ink }}>
      {trail > fraction && <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 },
        width: percent(trail), height: '100%', borderRadius: height / 2 }} uiBackground={{ color: orange }} />}
      <UiEntity uiTransform={{ width: percent(fraction), height: '100%', borderRadius: height / 2 }}
        uiBackground={{ color }} />
    </UiEntity>
  )
}
