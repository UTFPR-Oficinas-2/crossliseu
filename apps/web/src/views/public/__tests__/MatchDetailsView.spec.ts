import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

import type { AnalysisState, Championship, FightResult } from '@/types'
import { RESULT_POLL_MS } from '@/composables/useFightResult'
import MatchDetailsView from '../MatchDetailsView.vue'

vi.mock('@/data', () => ({
  getFightResult: vi.fn<typeof getFightResult>(),
  getChampionship: vi.fn<typeof getChampionship>(),
}))
import { getChampionship, getFightResult } from '@/data'

const championship: Championship = {
  id: 'c1',
  name: 'Copa Crossliseu 2026',
  startDate: '2026-12-09',
  createdAt: '2026-01-01T00:00:00.000Z',
  modifiedAt: '2026-01-01T00:00:00.000Z',
}

function fight(
  status: AnalysisState | null,
  heatmapUrl: string | null = null,
  extra: Partial<FightResult> = {},
): FightResult {
  return {
    matchId: 'm1',
    championshipId: 'c1',
    weightClass: 'beetleweight',
    closedAt: '2026-12-09T18:15:00.000Z',
    robots: { A: { id: 'r1', name: 'Aço' }, B: { id: 'r2', name: 'Faísca' } },
    winnerSide: 'A',
    draw: false,
    endReason: 'surrender',
    surrenderedSide: 'B',
    startedAt: '2026-12-09T18:12:00.000Z',
    durationMs: 133_000,
    score: { A: 11, B: 5 },
    analysis: { status, heatmapUrl, expiresAt: null, totalFrames: status === 'done' ? 900 : null },
    ...extra,
  }
}

async function mountView() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: { template: '<p />' } },
      {
        path: '/championships/:championshipId',
        name: 'championship',
        component: { template: '<p />' },
      },
      {
        path: '/matches/:matchId',
        name: 'match-details',
        component: MatchDetailsView,
        props: true,
      },
    ],
  })
  await router.push('/matches/m1')
  const wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

type Wrapper = Awaited<ReturnType<typeof mountView>>
const text = (wrapper: Wrapper) => wrapper.text().replace(/\s+/g, ' ')
const side = (wrapper: Wrapper, s: 'a' | 'b') => wrapper.get(`[data-side="${s}"]`).text()
const processing = (wrapper: Wrapper) => wrapper.get('[aria-labelledby="match-processing"]')
const heatmap = (wrapper: Wrapper) => wrapper.get('[aria-labelledby="match-heatmap"]')

describe('MatchDetailsView', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(getFightResult).mockReset()
    vi.mocked(getChampionship).mockReset().mockResolvedValue(championship)
  })
  afterEach(() => vi.useRealTimers())

  it('shows a processed fight with its result, score and heatmap', async () => {
    vi.mocked(getFightResult).mockResolvedValue(fight('done', 'https://r2/heat.png'))
    const wrapper = await mountView()

    expect(wrapper.get('h1').text()).toBe('Aço × Faísca')
    expect(text(wrapper)).toContain('09 dez 2026, 15h12 · duração 02:13')
    expect(text(wrapper)).toContain('Campeonatos / Copa Crossliseu 2026 / Aço × Faísca')
    expect(side(wrapper, 'a')).toContain('Vencedora')
    expect(side(wrapper, 'b')).toContain('Desistiu')
    expect(text(wrapper)).toContain('Desistência do lado B')
    expect(text(wrapper)).toContain('Lado A · Aço 11')
    expect(text(wrapper)).toContain('Lado B · Faísca 5')
    expect(processing(wrapper).text()).toContain('Concluído')
    const img = heatmap(wrapper).get('img')
    expect(img.attributes('src')).toBe('https://r2/heat.png')
    expect(img.attributes('alt')).toBe('Mapa de calor de Aço e Faísca')
    expect(wrapper.text()).not.toContain('árbitros ·')
  })

  it('links back to the championship', async () => {
    vi.mocked(getFightResult).mockResolvedValue(fight('done'))
    const wrapper = await mountView()

    const back = wrapper.findAll('a').find((a) => a.text() === 'Voltar ao campeonato')!
    expect(back.attributes('href')).toBe('/championships/c1')
  })

  it('shows a fight still processing and turns into the map without a reload', async () => {
    vi.mocked(getFightResult)
      .mockResolvedValueOnce(fight('running'))
      .mockResolvedValueOnce(fight('done', 'https://r2/heat.png'))
    const wrapper = await mountView()

    expect(processing(wrapper).text()).toContain('Processando')
    expect(heatmap(wrapper).find('img').exists()).toBe(false)
    expect(heatmap(wrapper).text()).toContain(
      'O mapa aparece aqui quando o processamento terminar.',
    )

    await vi.advanceTimersByTimeAsync(RESULT_POLL_MS)
    await flushPromises()
    expect(processing(wrapper).text()).toContain('Concluído')
    expect(heatmap(wrapper).get('img').attributes('src')).toBe('https://r2/heat.png')
  })

  it('never leaves a broken image: a map that fails to load gives way to a retry message', async () => {
    vi.mocked(getFightResult).mockResolvedValue(fight('done', 'https://r2/heat.png'))
    const wrapper = await mountView()

    await heatmap(wrapper).get('img').trigger('error')

    expect(heatmap(wrapper).find('img').exists()).toBe(false)
    expect(heatmap(wrapper).text()).toContain('Mapa indisponível no momento. Tentando de novo…')
  })

  it('says when the fight has no video', async () => {
    vi.mocked(getFightResult).mockResolvedValue(fight(null))
    const wrapper = await mountView()

    expect(processing(wrapper).text()).toContain('Sem gravação')
    expect(heatmap(wrapper).text()).toContain('Esta luta não tem gravação.')
  })

  it('says when processing failed', async () => {
    vi.mocked(getFightResult).mockResolvedValue(fight('failed'))
    const wrapper = await mountView()

    expect(processing(wrapper).text()).toContain('Falhou')
    expect(heatmap(wrapper).text()).toContain('Não foi possível gerar o mapa desta luta.')
  })

  it('marks both sides on a draw and neither as winner', async () => {
    vi.mocked(getFightResult).mockResolvedValue(
      fight('done', null, {
        winnerSide: null,
        draw: true,
        endReason: 'time_out',
        surrenderedSide: null,
      }),
    )
    const wrapper = await mountView()

    expect(side(wrapper, 'a')).toContain('Empate')
    expect(side(wrapper, 'b')).toContain('Empate')
    expect(wrapper.text()).not.toContain('Vencedora')
    expect(text(wrapper)).toContain('Tempo esgotado')
  })

  it('says when the result does not exist or is not confirmed', async () => {
    vi.mocked(getFightResult).mockResolvedValue(null)
    const wrapper = await mountView()

    expect(wrapper.get('h1').text()).toBe('Resultado não encontrado')
    expect(wrapper.find('img').exists()).toBe(false)
  })

  it('falls back to "Campeonato" in the breadcrumb when the championship lookup fails', async () => {
    vi.mocked(getFightResult).mockResolvedValue(fight('done'))
    vi.mocked(getChampionship).mockRejectedValue(new Error('offline'))
    const wrapper = await mountView()

    expect(text(wrapper)).toContain('Campeonatos / Campeonato / Aço × Faísca')
  })

  it('offers a retry when the first read fails', async () => {
    vi.mocked(getFightResult)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(fight('done'))
    const wrapper = await mountView()

    expect(wrapper.text()).toContain('Não foi possível carregar o resultado.')
    const retry = wrapper.findAll('button').find((b) => b.text() === 'Tentar novamente')!
    await retry.trigger('click')
    await flushPromises()

    expect(wrapper.get('h1').text()).toBe('Aço × Faísca')
  })
})
