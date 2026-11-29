// Display helpers for the public results pages (#53)
import type { StatusTone } from '@/components/ui/status-pill'
import type { AnalysisState, FightResultSummary } from '@/types'
import { endReasonLabel } from './match'

/** The event runs in Brasília: fight times are shown in its zone, not the visitor's */
const fightTime = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'America/Sao_Paulo',
})

/** "09 dez 2026, 15h12" */
export function formatFightTime(iso: string): string {
  const parts = fightTime.formatToParts(new Date(iso))
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? ''
  const month = get('month').replace('.', '')
  return `${get('day')} ${month} ${get('year')}, ${get('hour')}h${get('minute')}`
}

/** "02:13": whole minutes and seconds, partial seconds dropped */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`
}

/** The processing pill; `none` is a fight with no video */
export const analysisStatusPill: Record<
  AnalysisState | 'none',
  { label: string; tone: StatusTone }
> = {
  pending: { label: 'Aguardando', tone: 'warning' },
  running: { label: 'Processando', tone: 'warning' },
  done: { label: 'Concluído', tone: 'success' },
  failed: { label: 'Falhou', tone: 'danger' },
  none: { label: 'Sem gravação', tone: 'neutral' },
}

/** A result row's pill: how the fight ended (Figma PUB-02 shows these in blue) */
export function resultPill(result: FightResultSummary): { label: string; tone: StatusTone } {
  if (!result.endReason) return { label: 'Encerrada', tone: 'success' }
  return { label: endReasonLabel(result.endReason, result.surrenderedSide), tone: 'info' }
}
