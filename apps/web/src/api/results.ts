// `ResultsController` in apps/api (#22): the public history, confirmed fights only, no login.
// Shapes mirror `fight-result-view.ts` and `recordings/public-analysis.ts`; mapping to `@/types`
// happens in `@/data`.
import type { MatchEndReason, Side, WeightClass } from '@/types'
import { apiRequest } from './client'

/** `AnalysisStatus` of the match video; `null` in `ApiPublicAnalysis` when no video was sent */
export type ApiAnalysisStatus = 'pending' | 'running' | 'done' | 'failed'

/** One row of a championship's results */
export interface ApiResultSummary {
  matchId: string
  championshipId: string
  weightClass: WeightClass
  /** When the operator confirmed the result (ISO) */
  closedAt: string
  robots: Record<Side, { id: string; name: string }>
  winnerSide: Side | null
  draw: boolean
  endReason: MatchEndReason | null
  surrenderedSide: Side | null
}

/** The analysis as the public page sees it: one status, the combined heatmap only */
export interface ApiPublicAnalysis {
  status: ApiAnalysisStatus | null
  /** Set only once done and the combined map exists */
  heatmapUrl: string | null
  /** When `heatmapUrl` stops working (ISO, server clock) */
  expiresAt: string | null
  totalFrames: number | null
  detectedPositions: Record<Side, number | null>
}

/** A confirmed fight's result page */
export interface ApiFightResult extends ApiResultSummary {
  startedAt: string | null
  /** Time fought, pauses left out */
  durationMs: number
  /** Points per side summed over the three referees */
  score: Record<Side, number>
  analysis: ApiPublicAnalysis
}

/** GET /championships/:id/results (public). 404 `championship_not_found`, 400 for a non-uuid id. */
export function getChampionshipResults(championshipId: string): Promise<ApiResultSummary[]> {
  return apiRequest(`/championships/${encodeURIComponent(championshipId)}/results`)
}

/** GET /matches/:id/result (public). 404 `result_not_found` for an unknown or unconfirmed fight. */
export function getFightResult(matchId: string): Promise<ApiFightResult> {
  return apiRequest(`/matches/${encodeURIComponent(matchId)}/result`)
}
