import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

import type { Championship, ChampionshipFight, FightResultSummary } from '@/types'
import ChampionshipView from '../ChampionshipView.vue'

vi.mock('@/data', () => ({
  getChampionship: vi.fn<typeof getChampionship>(),
  getChampionshipResults: vi.fn<typeof getChampionshipResults>(),
  getChampionshipFights: vi.fn<typeof getChampionshipFights>(),
}))
import { getChampionship, getChampionshipFights, getChampionshipResults } from '@/data'

const championship: Championship = {
  id: 'c1',
  name: 'Copa Crossliseu 2026',
  startDate: '2026-12-09',
  endDate: '2026-12-09',
  status: 'ongoing',
  robotCount: 16,
  fightsDone: 3,
  fightsTotal: 9,
  createdAt: '2026-01-01T00:00:00.000Z',
  modifiedAt: '2026-01-01T00:00:00.000Z',
}

const fight = (n: number, state: ChampionshipFight['state']): ChampionshipFight => ({
  matchId: `m${n}`,
  number: n,
  robotAName: `A${n}`,
  robotBName: `B${n}`,
  state,
})

const result = (n: number, extra: Partial<FightResultSummary> = {}): FightResultSummary => ({
  matchId: `m${n}`,
  championshipId: 'c1',
  weightClass: 'beetleweight',
  closedAt: '2026-12-09T18:00:00.000Z',
  robots: { A: { id: `ra${n}`, name: `A${n}` }, B: { id: `rb${n}`, name: `B${n}` } },
  winnerSide: 'A',
  draw: false,
  endReason: 'time_out',
  surrenderedSide: null,
  ...extra,
})

// m1..m5 confirmed, m6 finished but not confirmed, m7 scheduled
const fights = [
  ...[1, 2, 3, 4, 5].map((n) => fight(n, 'finished')),
  fight(6, 'finished'),
  fight(7, 'scheduled'),
]
const results = [
  result(5, { endReason: 'surrender', surrenderedSide: 'B' }),
  result(4),
  result(3, { winnerSide: null, draw: true }),
  result(2),
  result(1),
]

async function mountView(path = '/championships/c1') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: { template: '<p />' } },
      {
        path: '/championships/:championshipId',
        name: 'championship',
        component: ChampionshipView,
        props: true,
      },
      { path: '/matches/:matchId', name: 'match-details', component: { template: '<p />' } },
    ],
  })
  await router.push(path)
  const replace = vi.spyOn(router, 'replace')
  const wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
  await flushPromises()
  return { wrapper, replace }
}

type Wrapper = Awaited<ReturnType<typeof mountView>>['wrapper']

const section = (wrapper: Wrapper, heading: string) =>
  wrapper.findAll('section').find((s) => s.find('h2').text() === heading)!
const rows = (wrapper: Wrapper, heading: string) =>
  section(wrapper, heading)
    .findAll('.fight-row')
    // One entry per block of the row (names, draw, pill, action), joined with spaces
    .map((row) =>
      Array.from(row.element.children, (child) => child.textContent ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
const tab = (wrapper: Wrapper, label: string) =>
  wrapper.findAll('[role="tab"]').find((t) => t.text() === label)!

describe('ChampionshipView', () => {
  beforeEach(() => {
    vi.mocked(getChampionship).mockReset().mockResolvedValue(championship)
    vi.mocked(getChampionshipResults).mockReset().mockResolvedValue(results)
    vi.mocked(getChampionshipFights).mockReset().mockResolvedValue(fights)
  })

  it('shows the championship header', async () => {
    const { wrapper } = await mountView()

    expect(wrapper.get('h1').text()).toBe('Copa Crossliseu 2026')
    expect(wrapper.text()).toContain('16 robôs inscritos')
    expect(wrapper.text()).toContain('Em andamento')
    expect(wrapper.text()).toContain('09 dez 2026')
    expect(getChampionship).toHaveBeenCalledWith('c1')
  })

  it('lists unconfirmed fights as upcoming, marking a finished one as awaiting confirmation', async () => {
    const { wrapper } = await mountView()

    expect(rows(wrapper, 'Próximas lutas')).toEqual([
      'A6 × B6 Aguardando confirmação',
      'A7 × B7 Programada',
    ])
    expect(section(wrapper, 'Próximas lutas').text()).not.toContain('Ver resultado')
    expect(section(wrapper, 'Próximas lutas').text()).toContain('2 lutas restantes')
  })

  it('shows the 4 latest results with their end reason and a link to each', async () => {
    const { wrapper } = await mountView()

    expect(rows(wrapper, 'Resultados recentes')).toEqual([
      'A5 venceu B5 Desistência do lado B Ver resultado',
      'A4 venceu B4 Tempo esgotado Ver resultado',
      'A3 × B3 Empate Tempo esgotado Ver resultado',
      'A2 venceu B2 Tempo esgotado Ver resultado',
    ])
    expect(section(wrapper, 'Resultados recentes').text()).toContain('5 lutas concluídas')
    const link = section(wrapper, 'Resultados recentes').get('a')
    expect(link.attributes('href')).toBe('/matches/m5')
  })

  it('keeps the tab in the query string', async () => {
    const { wrapper, replace } = await mountView()
    expect(tab(wrapper, 'Lutas').attributes('aria-selected')).toBe('true')

    await tab(wrapper, 'Resultados').trigger('click')
    expect(replace).toHaveBeenCalledWith({ query: { tab: 'resultados' } })
  })

  it('lists every result on the Resultados tab', async () => {
    const { wrapper } = await mountView('/championships/c1?tab=resultados')

    expect(tab(wrapper, 'Resultados').attributes('aria-selected')).toBe('true')
    expect(rows(wrapper, 'Resultados')).toHaveLength(5)
    expect(section(wrapper, 'Resultados').text()).toContain(
      '5 lutas concluídas · resultados confirmados',
    )
    expect(wrapper.text()).not.toContain('Próximas lutas')
  })

  it('says when there is nothing to list', async () => {
    vi.mocked(getChampionshipResults).mockResolvedValue([])
    vi.mocked(getChampionshipFights).mockResolvedValue([])
    const { wrapper } = await mountView()

    expect(wrapper.text()).toContain('Nenhuma luta programada')
    expect(wrapper.text()).toContain('Nenhum resultado confirmado ainda')
  })

  it('says when the championship does not exist', async () => {
    vi.mocked(getChampionship).mockResolvedValue(null)
    const { wrapper } = await mountView()

    expect(wrapper.get('h1').text()).toBe('Campeonato não encontrado')
    expect(wrapper.find('[role="tab"]').exists()).toBe(false)
  })

  it('says not found for a malformed id, which every call rejects as missing', async () => {
    vi.mocked(getChampionship).mockResolvedValue(null)
    vi.mocked(getChampionshipResults).mockResolvedValue(null)
    vi.mocked(getChampionshipFights).mockResolvedValue(null)
    const { wrapper } = await mountView('/championships/abc')

    expect(wrapper.get('h1').text()).toBe('Campeonato não encontrado')
    expect(wrapper.text()).not.toContain('Tentar novamente')
  })

  it('offers a retry when loading fails', async () => {
    vi.mocked(getChampionshipFights).mockRejectedValueOnce(new Error('offline'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { wrapper } = await mountView()

    expect(wrapper.text()).toContain('Não foi possível carregar o campeonato.')
    const retry = wrapper.findAll('button').find((b) => b.text() === 'Tentar novamente')!
    await retry.trigger('click')
    await flushPromises()

    expect(getChampionshipFights).toHaveBeenCalledTimes(2)
    expect(wrapper.get('h1').text()).toBe('Copa Crossliseu 2026')
  })
})
