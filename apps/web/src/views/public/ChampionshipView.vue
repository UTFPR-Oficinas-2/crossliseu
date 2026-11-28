<script setup lang="ts">
// Figma: `PUB-02 Campeonato` (node 2:14, phone 155:924) for the Lutas tab and
// `PUB-08 Campeonato · resultados` (172:502, phone 172:736). Participantes (PUB-07) is not built
// yet. Only confirmed fights count as results (#22); a fight that ended but is not confirmed stays
// in "Próximas lutas" as "Aguardando confirmação".
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter, type LocationQueryRaw } from 'vue-router'
import AppButton from '@/components/ui/AppButton.vue'
import FightRow from '@/components/ui/FightRow.vue'
import StatusPill from '@/components/ui/StatusPill.vue'
import TabItem from '@/components/ui/TabItem.vue'
import { getChampionship, getChampionshipFights, getChampionshipResults } from '@/data'
import type { Championship, ChampionshipFight, FightResultSummary } from '@/types'
import { championshipStatusPill, formatDateRange } from '@/utils/championship'
import { resultPill } from '@/utils/results'

const props = defineProps<{ championshipId: string }>()

type Tab = 'lutas' | 'resultados'
const tabs: { value: Tab; label: string }[] = [
  { value: 'lutas', label: 'Lutas' },
  { value: 'resultados', label: 'Resultados' },
]
/** How many results the Lutas tab shows under "Resultados recentes" (Figma PUB-02) */
const RECENT_RESULTS = 4

const route = useRoute()
const router = useRouter()

// Kept in `?tab=` so a link, a reload or Back opens the same tab; anything else is Lutas
const activeTab = computed<Tab>(() => (route.query.tab === 'resultados' ? 'resultados' : 'lutas'))

function selectTab(value: Tab) {
  // Lutas is the default, so it leaves no `tab` in the URL
  const query: LocationQueryRaw = { ...route.query, tab: value }
  if (value === 'lutas') delete query.tab
  router.replace({ query })
}

const loadState = ref<'loading' | 'ready' | 'not-found' | 'error'>('loading')
const championship = ref<Championship | null>(null)
const fights = ref<ChampionshipFight[]>([])
const results = ref<FightResultSummary[]>([])

// Single data entry point for this view
async function load() {
  loadState.value = 'loading'
  try {
    const [found, list, confirmed] = await Promise.all([
      getChampionship(props.championshipId),
      getChampionshipFights(props.championshipId),
      getChampionshipResults(props.championshipId),
    ])
    if (!found || !list || !confirmed) {
      loadState.value = 'not-found'
      return
    }
    championship.value = found
    fights.value = list
    results.value = confirmed
    loadState.value = 'ready'
  } catch (error) {
    console.error('Failed to load the championship', error)
    loadState.value = 'error'
  }
}

onMounted(load)
watch(() => props.championshipId, load)

const numberFormat = new Intl.NumberFormat('pt-BR')
const plural = (count: number, one: string, many: string) =>
  `${numberFormat.format(count)} ${count === 1 ? one : many}`

const statusPill = computed(() =>
  championship.value?.status ? championshipStatusPill[championship.value.status] : null,
)
const dateLabel = computed(() =>
  championship.value?.startDate
    ? formatDateRange(championship.value.startDate, championship.value.endDate)
    : null,
)
const robotsLabel = computed(() =>
  championship.value?.robotCount === undefined
    ? null
    : plural(championship.value.robotCount, 'robô inscrito', 'robôs inscritos'),
)

const confirmedIds = computed(() => new Set(results.value.map((r) => r.matchId)))
const upcoming = computed(() => fights.value.filter((f) => !confirmedIds.value.has(f.matchId)))
const fightNumbers = computed(() => new Map(fights.value.map((f) => [f.matchId, f.number])))

const awaitingConfirmation = { label: 'Aguardando confirmação', tone: 'warning' } as const

const shownResults = computed(() =>
  activeTab.value === 'lutas' ? results.value.slice(0, RECENT_RESULTS) : results.value,
)
const resultsCaption = computed(() => {
  const done = plural(results.value.length, 'luta concluída', 'lutas concluídas')
  return activeTab.value === 'resultados' ? `${done} · resultados confirmados` : done
})

function resultRow(result: FightResultSummary, index: number) {
  return {
    fightNumber: fightNumbers.value.get(result.matchId) ?? index + 1,
    robotA: result.robots.A.name,
    robotB: result.robots.B.name,
    state: 'finished' as const,
    // FightRow reads `null` as a draw and an omitted winner as "not known"
    winner: result.draw ? null : (result.winnerSide ?? undefined),
    pill: resultPill(result),
  }
}
</script>

<template>
  <div class="championship">
    <p v-if="loadState === 'loading'" class="championship__muted text-body-m" aria-live="polite">
      Carregando campeonato…
    </p>

    <div v-else-if="loadState === 'not-found'" class="championship__header">
      <h1 class="championship__title text-display-page">Campeonato não encontrado</h1>
      <p class="championship__muted text-body-m">
        Ele pode ter sido removido ou o endereço está errado.
      </p>
      <div>
        <AppButton variant="secondary" :to="{ name: 'home' }">Ver campeonatos</AppButton>
      </div>
    </div>

    <div v-else-if="loadState === 'error'" class="championship__error" role="alert">
      <p class="text-body-m">Não foi possível carregar o campeonato.</p>
      <AppButton variant="secondary" @click="load">Tentar novamente</AppButton>
    </div>

    <template v-else-if="championship">
      <header class="championship__header">
        <nav class="championship__breadcrumb text-mono-s" aria-label="Você está em">
          <RouterLink :to="{ name: 'home' }">Campeonatos</RouterLink>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{{ championship.name }}</span>
        </nav>
        <h1 class="championship__title text-display-page">{{ championship.name }}</h1>
        <div class="championship__meta text-body-m">
          <StatusPill v-if="statusPill" :label="statusPill.label" :tone="statusPill.tone" />
          <span v-if="dateLabel">{{ dateLabel }}</span>
          <span v-if="dateLabel && robotsLabel" class="championship__separator" aria-hidden="true"
            >·</span
          >
          <span v-if="robotsLabel">{{ robotsLabel }}</span>
        </div>
      </header>

      <div class="championship__tabs" role="tablist" aria-label="Seções do campeonato">
        <TabItem
          v-for="tab in tabs"
          :key="tab.value"
          :label="tab.label"
          :active="activeTab === tab.value"
          aria-controls="championship-panel"
          @click="selectTab(tab.value)"
        />
      </div>

      <div id="championship-panel" role="tabpanel" class="championship__panel">
        <section
          v-if="activeTab === 'lutas'"
          class="championship__section"
          aria-labelledby="championship-upcoming"
        >
          <div class="championship__section-header">
            <h2 id="championship-upcoming" class="championship__section-title text-heading-l">
              Próximas lutas
            </h2>
            <p class="championship__muted text-body-s">
              {{ plural(upcoming.length, 'luta restante', 'lutas restantes') }}
            </p>
          </div>
          <p v-if="upcoming.length === 0" class="championship__muted text-body-m">
            Nenhuma luta programada
          </p>
          <div v-else class="championship__list">
            <FightRow
              v-for="fight in upcoming"
              :key="fight.matchId"
              :fight-number="fight.number"
              :robot-a="fight.robotAName"
              :robot-b="fight.robotBName"
              :state="fight.state"
              :pill="fight.state === 'finished' ? awaitingConfirmation : undefined"
            />
          </div>
        </section>

        <section class="championship__section" aria-labelledby="championship-results">
          <div class="championship__section-header">
            <h2 id="championship-results" class="championship__section-title text-heading-l">
              {{ activeTab === 'lutas' ? 'Resultados recentes' : 'Resultados' }}
            </h2>
            <p class="championship__muted text-body-s">{{ resultsCaption }}</p>
          </div>
          <p v-if="results.length === 0" class="championship__muted text-body-m">
            Nenhum resultado confirmado ainda
          </p>
          <div v-else class="championship__list">
            <FightRow
              v-for="(result, index) in shownResults"
              :key="result.matchId"
              v-bind="resultRow(result, index)"
            >
              <AppButton
                variant="secondary"
                :to="{ name: 'match-details', params: { matchId: result.matchId } }"
                >Ver resultado</AppButton
              >
            </FightRow>
          </div>
        </section>
      </div>
    </template>

    <footer class="championship__footer text-mono-s">
      <p>CROSSLISEU · UTFPR</p>
    </footer>
  </div>
</template>

<style scoped>
.championship {
  display: flex;
  flex-direction: column;
  gap: var(--space-8);
}

.championship__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-14px);
}

.championship__breadcrumb {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  color: var(--color-muted);
  text-transform: uppercase;
}

.championship__breadcrumb a {
  color: inherit;
  text-decoration: none;
}

.championship__breadcrumb a:hover,
.championship__breadcrumb a:focus-visible {
  color: var(--color-text);
  text-decoration: underline;
}

.championship__title,
.championship__section-title {
  color: var(--color-text);
  text-transform: uppercase;
}

.championship__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-4);
  color: var(--color-muted);
}

.championship__separator {
  color: var(--color-border);
}

.championship__muted {
  color: var(--color-muted);
}

.championship__tabs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.championship__panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-8);
}

.championship__section {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.championship__section-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.championship__list {
  display: flex;
  flex-direction: column;
  gap: var(--space-10px);
}

.championship__error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-6);
  border: 1px solid var(--color-red);
  border-radius: var(--radius-sm);
  background: var(--color-red-dim);
  color: var(--color-text);
}

.championship__footer {
  padding-top: var(--space-2);
  color: var(--color-muted);
}

/* Figma PUB-02 / PUB-08 celular: the section caption goes under its heading */
@media (max-width: 767px) {
  .championship,
  .championship__panel {
    gap: var(--space-5);
  }

  .championship__section-header {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
