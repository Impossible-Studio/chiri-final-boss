import { executeTask, timers } from '@dcl/sdk/ecs'
import { signedFetch } from '~system/SignedFetch'

const endpoint = 'https://qbghtsbriqhkiwmmjzan.supabase.co/functions/v1/chiri-final-boss'

export type SaveState = 'saving' | 'saved' | 'saveFailed' | 'guest' | 'testRun'
export type Score = { display_name: string; score: number; duration_ms: number }
export interface RunResult {
  player: string
  durationMs: number
  score: number
  shots: number
  hits: number
  chargedHits: number
  health: number
  save: SaveState
}

type Board = { status: 'idle' | 'loading' | 'ready' | 'unavailable'; scores: Score[] }

function isScore(value: unknown): value is Score {
  if (!value || typeof value !== 'object') return false
  const row = value as Score
  return typeof row.display_name === 'string' && Number.isSafeInteger(row.score) &&
    Number.isSafeInteger(row.duration_ms) && row.duration_ms > 0
}

export function createLeaderboard() {
  const board: Board = { status: 'idle', scores: [] }
  let readId = 0

  function refresh() {
    if (board.status === 'loading') return
    const id = ++readId
    board.status = 'loading'
    const timeout = timers.setTimeout(() => {
      if (readId !== id || board.status !== 'loading') return
      ++readId
      board.status = 'unavailable'
    }, 8000)
    executeTask(async () => {
      try {
        const response = await fetch(endpoint)
        if (!response.ok) throw new Error('Leaderboard: ' + response.status)
        const data = await response.json()
        if (!Array.isArray(data.scores) || !data.scores.every(isScore)) throw new Error('Invalid leaderboard')
        if (readId !== id) return
        board.scores = data.scores.slice(0, 10)
        board.status = 'ready'
      } catch {
        if (readId === id) board.status = 'unavailable'
      } finally {
        timers.clearTimeout(timeout)
      }
    })
  }

  function save(result: RunResult, attempt = 0) {
    if (result.save === 'guest' || result.save === 'saved') return
    executeTask(async () => {
      try {
        const response = await signedFetch({
          url: endpoint,
          init: {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: result.player, durationMs: result.durationMs, hits: result.hits,
              chargedHits: result.chargedHits, shots: result.shots, health: result.health
            })
          }
        })
        if (response.ok && JSON.parse(response.body).saved === true) {
          result.save = 'saved'
          return
        }
        if (response.status > 0 && response.status < 500 && response.status !== 429) {
          result.save = 'saveFailed'
          return
        }
      } catch {
        // Retry transient errors. The server keeps a single best score per account.
      }
      if (attempt < 2) timers.setTimeout(() => save(result, attempt + 1), 1000 * 2 ** attempt)
      else result.save = 'saveFailed'
    })
  }

  return { board, refresh, save }
}
