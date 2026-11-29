import { computed, getCurrentInstance, onBeforeUnmount, ref } from 'vue'
import { getFightResult } from '@/data'
import type { FightResult } from '@/types'

/** How often to ask again while the video waits for the CV worker or is being processed */
export const RESULT_POLL_MS = 15_000
/** How often to ask again while the fight has no video: one can still be sent after the close */
export const NO_VIDEO_POLL_MS = 60_000
/** When to ask for a fresh heatmap link: a minute before it stops working */
export const HEATMAP_REFRESH_MS = 14 * 60_000
/** How long a heatmap link works (apps/api `READ_URL_TTL_SECONDS`), counted from its arrival */
export const HEATMAP_TTL_MS = 15 * 60_000

/** When to read again after this answer, or undefined when the result can no longer change */
function nextReadIn(result: FightResult): number | undefined {
  const { status, heatmapUrl } = result.analysis
  if (status === 'pending' || status === 'running') return RESULT_POLL_MS
  if (status === null) return NO_VIDEO_POLL_MS
  if (heatmapUrl) return HEATMAP_REFRESH_MS
  return undefined
}

/**
 * A confirmed fight's public result (#53), kept current while its video is processed and its
 * heatmap link renewed before it expires. Timing is counted from each answer's arrival, never
 * from the server's `expiresAt`, so a wrong device clock can't hide a valid map or keep a dead one.
 *
 * A failed re-read keeps the last result shown and retries every RESULT_POLL_MS, except that the
 * heatmap link is dropped once its HEATMAP_TTL_MS have passed (`heatmapExpired`).
 */
export function useFightResult(matchId: () => string) {
  const result = ref<FightResult | null>(null)
  /** loading -> first answer pending; not-found -> unknown or unconfirmed fight; error -> first read failed */
  const loadState = ref<'loading' | 'ready' | 'error' | 'not-found'>('loading')
  const heatmapExpired = ref(false)

  const heatmapUrl = computed(() =>
    heatmapExpired.value ? null : (result.value?.analysis.heatmapUrl ?? null),
  )

  let readTimer: ReturnType<typeof setTimeout> | undefined
  let expiryTimer: ReturnType<typeof setTimeout> | undefined
  // Each read gets a number: an answer that arrives after a newer read started is dropped
  let latest = 0
  let stopped = false
  // The fight `result` belongs to, so a new id never shows the previous fight's result
  let shownId: string | undefined

  function schedule(delay: number | undefined) {
    clearTimeout(readTimer)
    if (delay !== undefined && !stopped) readTimer = setTimeout(refresh, delay)
  }

  function accept(answer: FightResult) {
    result.value = answer
    loadState.value = 'ready'
    clearTimeout(expiryTimer)
    heatmapExpired.value = false
    if (answer.analysis.heatmapUrl) {
      expiryTimer = setTimeout(() => (heatmapExpired.value = true), HEATMAP_TTL_MS)
    }
  }

  async function refresh() {
    if (stopped) return
    clearTimeout(readTimer)
    const id = matchId()
    if (id !== shownId) {
      shownId = id
      result.value = null
      loadState.value = 'loading'
      clearTimeout(expiryTimer)
      heatmapExpired.value = false
    }
    const read = ++latest
    let answer: FightResult | null
    try {
      answer = await getFightResult(id)
    } catch {
      if (read !== latest) return
      if (!result.value) {
        loadState.value = 'error'
        return
      }
      // A network blip or an API restart: keep showing what we have and try again soon
      schedule(nextReadIn(result.value) === undefined ? undefined : RESULT_POLL_MS)
      return
    }
    if (read !== latest) return
    if (!answer) {
      result.value = null
      loadState.value = 'not-found'
      clearTimeout(expiryTimer)
      return
    }
    accept(answer)
    schedule(nextReadIn(answer))
  }

  /**
   * The browser could not load the heatmap (storage refused or unreachable): hide it like an
   * expired link and ask for a fresh one after RESULT_POLL_MS, never in a tight loop.
   */
  function heatmapFailed() {
    if (stopped) return
    heatmapExpired.value = true
    clearTimeout(expiryTimer)
    clearTimeout(readTimer)
    schedule(RESULT_POLL_MS)
  }

  function stop() {
    stopped = true
    latest++
    clearTimeout(readTimer)
    clearTimeout(expiryTimer)
  }

  if (getCurrentInstance()) onBeforeUnmount(stop)

  return { result, loadState, heatmapUrl, heatmapExpired, heatmapFailed, refresh, stop }
}
