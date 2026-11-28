<script setup lang="ts">
// Figma: `PUB-03 Luta · resultado com mapas de calor` (node 17:181, phone 155:1006) and
// `PUB-04 Luta · resultado · processando` (153:1418). The API serves one combined heatmap (#22), so
// the page shows a single full-width map card instead of Figma's one card per robot. Only confirmed
// fights are public; anything else reads as "Resultado não encontrado".
import { computed, onMounted, ref, watch } from 'vue'
import AppButton from '@/components/ui/AppButton.vue'
import CompetitorTile from '@/components/ui/CompetitorTile.vue'
import StatusPill from '@/components/ui/StatusPill.vue'
import type { StatusTone } from '@/components/ui/status-pill'
import { useFightResult } from '@/composables/useFightResult'
import { getChampionship } from '@/data'
import type { Side } from '@/types'
import { endReasonLabel } from '@/utils/match'
import { analysisStatusPill, formatDuration, formatFightTime } from '@/utils/results'

const props = defineProps<{ matchId: string }>()

const { result, loadState, heatmapUrl, heatmapExpired, heatmapFailed, refresh } = useFightResult(
  () => props.matchId,
)

onMounted(refresh)
watch(() => props.matchId, refresh)

// The breadcrumb's championship name; the page works without it
const championshipName = ref<string | null>(null)
watch(
  () => result.value?.championshipId,
  async (championshipId) => {
    championshipName.value = null
    if (!championshipId) return
    try {
      championshipName.value = (await getChampionship(championshipId))?.name ?? null
    } catch (error) {
      console.error('Failed to load the championship name', error)
    }
  },
)

const numberFormat = new Intl.NumberFormat('pt-BR')
const sides: Side[] = ['A', 'B']

const title = computed(() =>
  result.value ? `${result.value.robots.A.name} × ${result.value.robots.B.name}` : '',
)

const meta = computed(() => {
  if (!result.value) return ''
  const { startedAt, closedAt, durationMs } = result.value
  return `${formatFightTime(startedAt ?? closedAt)} · duração ${formatDuration(durationMs)}`
})

const reason = computed(() =>
  result.value?.endReason
    ? endReasonLabel(result.value.endReason, result.value.surrenderedSide)
    : 'Encerrada',
)

/** The pill above each side: VENCEDORA, DESISTIU or EMPATE; a side that lost on points has none */
function sidePill(side: Side): { label: string; tone: StatusTone } | null {
  const fight = result.value
  if (!fight) return null
  if (fight.draw) return { label: 'Empate', tone: 'neutral' }
  if (fight.winnerSide === side) return { label: 'Vencedora', tone: 'accent' }
  if (fight.surrenderedSide === side) return { label: 'Desistiu', tone: 'neutral' }
  return null
}

const processingPill = computed(() => analysisStatusPill[result.value?.analysis.status ?? 'none'])

/** The empty heatmap frame: a short label inside it and the explanation under it */
const heatmapEmpty = computed(() => {
  if (heatmapExpired.value) {
    return {
      label: 'Mapa indisponível',
      message: 'Mapa indisponível no momento. Tentando de novo…',
    }
  }
  switch (result.value?.analysis.status ?? null) {
    case 'pending':
    case 'running':
      return {
        label: 'Processando a gravação',
        message: 'O mapa aparece aqui quando o processamento terminar.',
      }
    case null:
      return { label: 'Sem gravação', message: 'Esta luta não tem gravação.' }
    default:
      return {
        label: 'Mapa indisponível',
        message: 'Não foi possível gerar o mapa desta luta.',
      }
  }
})

const heatmapCaption = computed(() => {
  const frames = result.value?.analysis.totalFrames
  return frames ? `Baseado em ${numberFormat.format(frames)} quadros da gravação` : null
})
</script>

<template>
  <div class="match">
    <p v-if="loadState === 'loading'" class="match__muted text-body-m" aria-live="polite">
      Carregando resultado…
    </p>

    <div v-else-if="loadState === 'not-found'" class="match__header">
      <h1 class="match__title text-display-page">Resultado não encontrado</h1>
      <p class="match__muted text-body-m">
        Esta luta não existe ou o resultado ainda não foi confirmado.
      </p>
      <div>
        <AppButton variant="secondary" :to="{ name: 'home' }">Ver campeonatos</AppButton>
      </div>
    </div>

    <div v-else-if="loadState === 'error'" class="match__error" role="alert">
      <p class="text-body-m">Não foi possível carregar o resultado.</p>
      <AppButton variant="secondary" @click="refresh">Tentar novamente</AppButton>
    </div>

    <template v-else-if="result">
      <header class="match__header">
        <nav class="match__breadcrumb text-mono-s" aria-label="Você está em">
          <RouterLink :to="{ name: 'home' }">Campeonatos</RouterLink>
          <span aria-hidden="true"> / </span>
          <RouterLink
            :to="{ name: 'championship', params: { championshipId: result.championshipId } }"
            >{{ championshipName ?? 'Campeonato' }}</RouterLink
          >
          <span aria-hidden="true"> / </span>
          <span aria-current="page">{{ title }}</span>
        </nav>
        <div class="match__title-row">
          <div class="match__title-left">
            <h1 class="match__title text-display-page">{{ title }}</h1>
            <StatusPill label="Encerrada" tone="success" />
          </div>
          <AppButton
            class="match__back"
            variant="secondary"
            :to="{ name: 'championship', params: { championshipId: result.championshipId } }"
            >Voltar ao campeonato</AppButton
          >
        </div>
        <p class="match__muted text-body-m">{{ meta }}</p>
      </header>

      <section class="match__card match__result" aria-label="Resultado">
        <p class="match__kicker text-overline">Resultado confirmado</p>
        <div class="match__versus">
          <div
            v-for="side in sides"
            :key="side"
            class="match__side"
            :class="{ 'match__side--winner': !result.draw && result.winnerSide === side }"
            :data-side="side.toLowerCase()"
          >
            <StatusPill
              v-if="sidePill(side)"
              :label="sidePill(side)!.label"
              :tone="sidePill(side)!.tone"
            />
            <CompetitorTile
              :side="side"
              :robot="result.robots[side].name"
              :details="`Peso ${result.weightClass}`"
            />
          </div>
          <div class="match__verdict">
            <p class="match__muted text-overline">Encerramento</p>
            <p class="match__reason text-heading-l">{{ reason }}</p>
            <p class="match__elapsed text-timer-m">{{ formatDuration(result.durationMs) }}</p>
            <p class="match__muted match__caps text-mono-s">Tempo decorrido</p>
          </div>
        </div>
      </section>

      <div class="match__columns">
        <section class="match__card match__score" aria-labelledby="match-score">
          <h2 id="match-score" class="match__card-title text-heading-m">Pontuação total</h2>
          <p class="match__muted text-body-s">Soma dos pontos dos 3 árbitros para cada lado.</p>
          <table class="match__table">
            <thead>
              <tr class="text-overline">
                <th scope="col" class="match__muted">Lado</th>
                <th scope="col" class="match__points match__points-head">Pontos</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="side in sides" :key="side">
                <th scope="row" class="match__side-name text-body-m">
                  Lado {{ side }} · {{ result.robots[side].name }}{{ ' ' }}
                </th>
                <td class="match__points text-mono-m">{{ numberFormat.format(result.score[side]) }}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section class="match__card match__processing" aria-labelledby="match-processing">
          <h2 id="match-processing" class="match__card-title text-heading-m">Processamento</h2>
          <div class="match__kv">
            <p class="match__muted text-body-s">Processamento da gravação</p>
            <StatusPill :label="processingPill.label" :tone="processingPill.tone" />
          </div>
        </section>
      </div>

      <section class="match__heatmap" aria-labelledby="match-heatmap">
        <div class="match__section-header">
          <h2 id="match-heatmap" class="match__card-title text-heading-l">Mapa de calor</h2>
          <p class="match__muted text-body-s">Gerado a partir da gravação · os dois robôs</p>
        </div>
        <div class="match__card match__heatmap-card">
          <img
            v-if="heatmapUrl"
            class="match__heatmap-image"
            :src="heatmapUrl"
            :alt="`Mapa de calor de ${result.robots.A.name} e ${result.robots.B.name}`"
            @error="heatmapFailed"
          />
          <div v-else class="match__heatmap-empty">
            <p class="match__muted match__caps text-mono-s">{{ heatmapEmpty.label }}</p>
          </div>
          <p v-if="heatmapUrl && heatmapCaption" class="match__muted text-body-s">
            {{ heatmapCaption }}
          </p>
          <p v-else-if="!heatmapUrl" class="match__muted text-body-s" aria-live="polite">
            {{ heatmapEmpty.message }}
          </p>
        </div>
      </section>
    </template>

    <footer class="match__footer text-mono-s">
      <p>CROSSLISEU · UTFPR</p>
    </footer>
  </div>
</template>

<style scoped>
.match {
  display: flex;
  flex-direction: column;
  gap: var(--space-9);
}

.match__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-14px);
}

.match__breadcrumb {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
  color: var(--color-muted);
  text-transform: uppercase;
  white-space: pre;
}

.match__breadcrumb a {
  color: inherit;
  text-decoration: none;
}

.match__breadcrumb a:hover,
.match__breadcrumb a:focus-visible {
  color: var(--color-text);
  text-decoration: underline;
}

.match__title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
}

.match__title-left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-5);
}

.match__title,
.match__card-title,
.match__reason {
  color: var(--color-text);
  text-transform: uppercase;
}

.match__muted {
  color: var(--color-muted);
}

.match__caps {
  text-transform: uppercase;
}

.match__card {
  display: flex;
  flex-direction: column;
  gap: var(--space-14px);
  padding: var(--space-6);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-panel);
}

.match__result {
  gap: var(--space-6);
  padding: var(--space-28px) var(--space-7);
}

.match__kicker {
  color: var(--color-green);
}

.match__versus {
  display: grid;
  grid-template-columns: 1fr minmax(0, var(--size-result-verdict)) 1fr;
  gap: var(--space-5);
}

.match__side {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-10px);
  padding: var(--space-5) var(--space-4);
  border: 1px solid var(--color-border-soft);
  border-radius: var(--radius-sm);
  background: var(--color-raised);
}

.match__side[data-side='a'] {
  order: 1;
}

.match__verdict {
  order: 2;
}

.match__side[data-side='b'] {
  order: 3;
}

.match__side--winner {
  border-color: var(--color-orange);
}

.match__verdict {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  padding: var(--space-5);
  border: 1px solid var(--color-border-soft);
  border-radius: var(--radius-sm);
  background: var(--color-raised);
  text-align: center;
}

.match__elapsed {
  color: var(--color-orange);
}

.match__columns {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
  align-items: start;
  gap: var(--space-6);
}

.match__table {
  width: 100%;
  border-collapse: collapse;
}

.match__table th,
.match__table td {
  padding: var(--space-14px) 0;
  border-bottom: 1px solid var(--color-border-soft);
  text-align: left;
  font-weight: inherit;
}

.match__side-name {
  color: var(--color-text);
  text-transform: uppercase;
}

.match__table .match__points {
  width: var(--size-score-column);
  color: var(--color-text);
  text-align: center;
}

/* Beats `.match__table .match__points` above: Figma's PONTOS header is blue */
.match__table .match__points-head {
  color: var(--color-blue);
}

.match__kv {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding-bottom: var(--space-2);
  border-bottom: 1px solid var(--color-border-soft);
}

.match__heatmap {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.match__section-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.match__heatmap-card {
  gap: var(--space-4);
}

.match__heatmap-image {
  display: block;
  width: 100%;
  height: auto;
  border: 1px solid var(--color-border-soft);
  border-radius: var(--radius-sm);
  background: var(--color-bg);
}

.match__heatmap-empty {
  display: flex;
  align-items: flex-end;
  min-height: var(--size-heatmap-min);
  padding: var(--space-4);
  border: 1px solid var(--color-border-soft);
  border-radius: var(--radius-sm);
  background: var(--color-bg);
}

.match__error {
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

.match__footer {
  padding-top: var(--space-2);
  color: var(--color-muted);
}

/* Figma PUB-03 celular: one column, sides stacked A / verdict / B, full-width back button */
@media (max-width: 767px) {
  .match {
    gap: var(--space-5);
  }

  .match__result {
    padding: var(--space-28px) var(--space-5);
  }

  .match__versus,
  .match__columns {
    grid-template-columns: minmax(0, 1fr);
  }

  .match__back {
    width: 100%;
  }

  .match__section-header {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
