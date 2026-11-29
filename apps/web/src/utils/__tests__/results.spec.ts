import { describe, expect, it } from 'vitest'
import type { FightResultSummary } from '@/types'
import { analysisStatusPill, formatDuration, formatFightTime, resultPill } from '../results'

const summary: FightResultSummary = {
  matchId: 'm1',
  championshipId: 'c1',
  weightClass: 'beetleweight',
  closedAt: '2026-12-09T18:15:00.000Z',
  robots: { A: { id: 'r1', name: 'Aço' }, B: { id: 'r2', name: 'Faísca' } },
  winnerSide: 'A',
  draw: false,
  endReason: 'surrender',
  surrenderedSide: 'B',
}

describe('utils/results', () => {
  it('formats the fight time in Brasília time', () => {
    expect(formatFightTime('2026-12-09T18:12:00.000Z')).toBe('09 dez 2026, 15h12')
    // Past midnight UTC is still the previous day in Brasília
    expect(formatFightTime('2026-12-10T01:05:00.000Z')).toBe('09 dez 2026, 22h05')
  })

  it('formats a duration as MM:SS, dropping partial seconds', () => {
    expect(formatDuration(133_900)).toBe('02:13')
    expect(formatDuration(0)).toBe('00:00')
    expect(formatDuration(180_000)).toBe('03:00')
  })

  it('labels each analysis status', () => {
    expect(analysisStatusPill.pending).toEqual({ label: 'Aguardando', tone: 'warning' })
    expect(analysisStatusPill.running).toEqual({ label: 'Processando', tone: 'warning' })
    expect(analysisStatusPill.done).toEqual({ label: 'Concluído', tone: 'success' })
    expect(analysisStatusPill.failed).toEqual({ label: 'Falhou', tone: 'danger' })
    expect(analysisStatusPill.none).toEqual({ label: 'Sem gravação', tone: 'neutral' })
  })

  it('shows the end reason on a result row', () => {
    expect(resultPill(summary)).toEqual({ label: 'Desistência do lado B', tone: 'info' })
    expect(resultPill({ ...summary, endReason: 'time_out', surrenderedSide: null })).toEqual({
      label: 'Tempo esgotado',
      tone: 'info',
    })
    expect(resultPill({ ...summary, endReason: null })).toEqual({
      label: 'Encerrada',
      tone: 'success',
    })
  })
})
