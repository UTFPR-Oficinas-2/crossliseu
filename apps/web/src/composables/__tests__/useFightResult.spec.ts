import { flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getFightResult } from '@/data'
import type { AnalysisState, FightResult } from '@/types'
import {
  HEATMAP_REFRESH_MS,
  HEATMAP_TTL_MS,
  NO_VIDEO_POLL_MS,
  RESULT_POLL_MS,
  useFightResult,
} from '../useFightResult'

vi.mock('@/data', () => ({ getFightResult: vi.fn<typeof getFightResult>() }))

function fight(status: AnalysisState | null, heatmapUrl: string | null = null): FightResult {
  return {
    matchId: 'm1',
    championshipId: 'c1',
    weightClass: 'beetleweight',
    closedAt: '2026-12-09T18:15:00.000Z',
    robots: { A: { id: 'r1', name: 'Aço' }, B: { id: 'r2', name: 'Faísca' } },
    winnerSide: 'A',
    draw: false,
    endReason: 'time_out',
    surrenderedSide: null,
    startedAt: '2026-12-09T18:12:00.000Z',
    durationMs: 180_000,
    score: { A: 11, B: 5 },
    analysis: { status, heatmapUrl, expiresAt: null, totalFrames: null },
  }
}

describe('useFightResult', () => {
  const get = vi.mocked(getFightResult)

  beforeEach(() => {
    vi.useFakeTimers()
    get.mockReset()
  })
  afterEach(() => vi.useRealTimers())

  async function start(...answers: (FightResult | null | Error)[]) {
    for (const answer of answers) {
      if (answer instanceof Error) get.mockRejectedValueOnce(answer)
      else get.mockResolvedValueOnce(answer)
    }
    const state = useFightResult(() => 'm1')
    await state.refresh()
    return state
  }

  async function advance(ms: number) {
    await vi.advanceTimersByTimeAsync(ms)
    await flushPromises()
  }

  it('reads every 15 s while running and stops once done', async () => {
    const { result, loadState } = await start(fight('running'), fight('running'), fight('done'))
    expect(loadState.value).toBe('ready')
    expect(get).toHaveBeenCalledTimes(1)

    await advance(RESULT_POLL_MS)
    expect(get).toHaveBeenCalledTimes(2)
    await advance(RESULT_POLL_MS)
    expect(get).toHaveBeenCalledTimes(3)
    expect(result.value?.analysis.status).toBe('done')

    await advance(HEATMAP_TTL_MS)
    expect(get).toHaveBeenCalledTimes(3)
  })

  it('reads every 60 s while the fight has no video', async () => {
    await start(fight(null), fight('pending'))

    await advance(RESULT_POLL_MS)
    expect(get).toHaveBeenCalledTimes(1)
    await advance(NO_VIDEO_POLL_MS - RESULT_POLL_MS)
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('re-reads 14 min after a heatmap arrives and swaps the URL', async () => {
    const { heatmapUrl } = await start(fight('done', 'https://r2/1'), fight('done', 'https://r2/2'))
    expect(heatmapUrl.value).toBe('https://r2/1')

    await advance(HEATMAP_REFRESH_MS - 1)
    expect(get).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(get).toHaveBeenCalledTimes(2)
    expect(heatmapUrl.value).toBe('https://r2/2')

    // The fresh URL gets its own 15 min: nothing is cleared at the first one's deadline
    await advance(HEATMAP_TTL_MS - HEATMAP_REFRESH_MS)
    expect(heatmapUrl.value).toBe('https://r2/2')
  })

  it('clears an expired heatmap when the re-read fails and retries every 15 s', async () => {
    const { heatmapUrl, heatmapExpired, loadState } = await start(
      fight('done', 'https://r2/1'),
      // 14:00, 14:15, 14:30, 14:45 and 15:00 fail
      ...Array.from({ length: 5 }, () => new Error('offline')),
      fight('done', 'https://r2/2'),
    )

    await advance(HEATMAP_REFRESH_MS)
    expect(get).toHaveBeenCalledTimes(2)
    expect(heatmapUrl.value).toBe('https://r2/1')
    expect(loadState.value).toBe('ready')

    await advance(HEATMAP_TTL_MS - HEATMAP_REFRESH_MS)
    expect(heatmapUrl.value).toBeNull()
    expect(heatmapExpired.value).toBe(true)

    await advance(RESULT_POLL_MS)
    expect(heatmapUrl.value).toBe('https://r2/2')
    expect(heatmapExpired.value).toBe(false)
  })

  it('drops a heatmap the browser could not load and reads a fresh one 15 s later', async () => {
    const { heatmapUrl, heatmapExpired, heatmapFailed } = await start(
      fight('done', 'https://r2/1'),
      fight('done', 'https://r2/2'),
    )

    heatmapFailed()
    expect(heatmapUrl.value).toBeNull()
    expect(heatmapExpired.value).toBe(true)

    await advance(RESULT_POLL_MS)
    expect(get).toHaveBeenCalledTimes(2)
    expect(heatmapUrl.value).toBe('https://r2/2')
  })

  it('reports not-found and stops', async () => {
    const { result, loadState } = await start(null)

    expect(loadState.value).toBe('not-found')
    expect(result.value).toBeNull()
    await advance(NO_VIDEO_POLL_MS * 2)
    expect(get).toHaveBeenCalledTimes(1)
  })

  it('reports an error when the first read fails, and refresh() tries again', async () => {
    const { loadState, refresh } = await start(new Error('offline'), fight('done'))
    expect(loadState.value).toBe('error')

    await advance(NO_VIDEO_POLL_MS * 2)
    expect(get).toHaveBeenCalledTimes(1)

    await refresh()
    expect(loadState.value).toBe('ready')
  })

  it('keeps the last result when a re-read fails', async () => {
    const { result, loadState } = await start(fight('running'), new Error('offline'))

    await advance(RESULT_POLL_MS)
    expect(loadState.value).toBe('ready')
    expect(result.value?.analysis.status).toBe('running')
  })

  it('drops an answer that arrives after a newer read', async () => {
    let answerFirst!: (value: FightResult) => void
    get.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
    get.mockResolvedValueOnce(fight('done', 'https://r2/new'))
    const { result, refresh } = useFightResult(() => 'm1')

    const first = refresh()
    await refresh()
    answerFirst(fight('running'))
    await first

    expect(result.value?.analysis.heatmapUrl).toBe('https://r2/new')
  })

  it('stop() cancels pending reads', async () => {
    const { stop } = await start(fight('running'))

    stop()
    await advance(NO_VIDEO_POLL_MS)
    expect(get).toHaveBeenCalledTimes(1)
  })

  it('stop() also cancels a retry set by heatmapFailed() during a read', async () => {
    const { heatmapFailed, refresh, stop } = await start(fight('done', 'https://r2/1'))
    let answer!: (value: FightResult) => void
    get.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))

    const inFlight = refresh()
    heatmapFailed()
    answer(fight('done', 'https://r2/2'))
    await inFlight
    stop()

    await advance(HEATMAP_TTL_MS)
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('drops the previous fight when the id changes and the first read fails', async () => {
    const id = ref('m1')
    get.mockResolvedValueOnce(fight('failed'))
    get.mockRejectedValueOnce(new Error('offline'))
    const { result, loadState, refresh } = useFightResult(() => id.value)
    await refresh()
    expect(loadState.value).toBe('ready')

    id.value = 'm2'
    const read = refresh()
    expect(result.value).toBeNull()
    expect(loadState.value).toBe('loading')
    await read

    expect(result.value).toBeNull()
    expect(loadState.value).toBe('error')
  })
})
