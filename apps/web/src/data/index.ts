// Data access for pages. Every function is async and talks to apps/api through `@/api/*`; the
// mappers turn API payloads into the `@/types` the screens use. There is no demo data: a page
// whose backend does not exist yet gets a rejected `ApiError` (see `notImplemented`).
import { ApiError } from '@/api/client'
import {
  createChampionship as postChampionship,
  deleteChampionship,
  getChampionship as fetchChampionship,
  listChampionships,
  listMyChampionships,
  updateChampionship as patchChampionship,
  type ApiChampionship,
} from '@/api/championships'
import {
  createArena,
  deleteArena,
  listArenas,
  renameArena as patchArena,
  rotateArenaToken,
  setArenaCurrentMatch,
  type ApiArena,
} from '@/api/arenas'
import { login } from '@/api/auth'
import {
  getAnalysis,
  markUploaded,
  requestUploadUrl,
  type ApiMatchAnalysis,
} from '@/api/recordings'
import {
  createMatch as postMatch,
  deleteMatch as removeMatch,
  getMatchById,
  listMatches,
  updateMatch as patchMatch,
  type ApiMatch,
} from '@/api/matches'

// The referee's own endpoints already return what the referee screen needs.
export {
  joinReferee,
  submitScore,
  type RefereeAction,
  type RefereeCounts,
  type RefereeJoin,
  type RefereeSide,
} from '@/api/referees'
import {
  getChampionshipResults as fetchChampionshipResults,
  getFightResult as fetchFightResult,
  type ApiFightResult,
} from '@/api/results'
import {
  createRobot as postRobot,
  deleteRobot as removeRobot,
  listRobots,
  updateRobot as patchRobot,
  type ApiRobot,
} from '@/api/robots'
import type {
  Arena,
  Championship,
  ChampionshipFight,
  FightResult,
  FightResultSummary,
  DeviceCredentials,
  ManagedArena,
  Match,
  MatchAnalysis,
  MatchSummary,
  ProcessingStatus,
  Robot,
  WeightClass,
} from '@/types'

function toChampionship(api: ApiChampionship): Championship {
  return {
    id: api.id,
    name: api.name,
    startDate: api.startDate,
    endDate: api.endDate,
    status: api.status,
    robotCount: api.robotCount,
    fightsDone: api.fightsDone,
    fightsTotal: api.fightsTotal,
    createdAt: api.createdAt,
    modifiedAt: api.modifiedAt,
  }
}

/** GET /championships. Errors propagate to the caller. */
export async function getChampionships(): Promise<Championship[]> {
  return (await listChampionships()).map(toChampionship)
}

/** POST /auth/login. Resolves to the JWT; wrong credentials throw `ApiError(401)`. */
export async function signIn(username: string, password: string): Promise<string> {
  return (await login(username, password)).token
}

/** Form payload for create and update; dates are `YYYY-MM-DD` (`CreateChampionshipDto`) */
export interface ChampionshipInput {
  name: string
  startDate: string
  endDate: string
}

/** GET /championships/:id. Unknown or malformed ids resolve to `null`. */
export async function getChampionship(id: string): Promise<Championship | null> {
  try {
    return toChampionship(await fetchChampionship(id))
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return null
    throw error
  }
}

/** GET /championships/mine (JWT): the championships the signed-in account owns */
export async function getManagedChampionships(token: string): Promise<Championship[]> {
  return (await listMyChampionships(token)).map(toChampionship)
}

/** Whether the signed-in account owns the championship. Unknown or malformed ids are not owned. */
export async function ownsChampionship(championshipId: string, token: string): Promise<boolean> {
  return (await listMyChampionships(token)).some((c) => c.id === championshipId)
}

/** Championship of a match (GET /matches/:id). Unknown or malformed ids resolve to `null`. */
export async function matchChampionshipId(matchId: string): Promise<string | null> {
  try {
    return (await getMatchById(matchId)).championshipId
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return null
    throw error
  }
}

/** POST /championships (JWT) */
export async function createChampionship(
  input: ChampionshipInput,
  token: string,
): Promise<Championship> {
  return toChampionship(await postChampionship(input, token))
}

/** PATCH /championships/:id (JWT) */
export async function updateChampionship(
  id: string,
  input: ChampionshipInput,
  token: string,
): Promise<Championship> {
  return toChampionship(await patchChampionship(id, input, token))
}

function toRobot(api: ApiRobot): Robot {
  return {
    id: api.id,
    championshipId: api.championshipId,
    name: api.name,
    team: api.team,
    weightClass: api.weightClass,
    createdAt: api.createdAt,
    modifiedAt: api.modifiedAt,
  }
}

/** GET /robots of a championship, in registration order */
export async function getRobots(championshipId: string): Promise<Robot[]> {
  return (await listRobots(championshipId)).map(toRobot)
}

/** Form payload for create and update (`CreateRobotDto` without the championship) */
export interface RobotInput {
  name: string
  team: string
  weightClass: WeightClass
}

/** POST /robots (JWT) */
export async function createRobot(
  championshipId: string,
  input: RobotInput,
  token: string,
): Promise<Robot> {
  return toRobot(await postRobot({ ...input, championshipId }, token))
}

/** PATCH /robots/:id (JWT) */
export async function updateRobot(id: string, input: RobotInput, token: string): Promise<Robot> {
  return toRobot(await patchRobot(id, input, token))
}

/** DELETE /robots/:id (JWT). Refused by the API while any match uses the robot. */
export async function deleteRobot(id: string, token: string): Promise<void> {
  return removeRobot(id, token)
}

function toMatchSummary(api: ApiMatch): MatchSummary {
  return {
    id: api.id,
    championshipId: api.championshipId,
    weightClass: api.weightClass,
    robotAId: api.robotAId,
    robotBId: api.robotBId,
    arenaId: api.arenaId,
    state: api.state,
    startedAt: api.startedAt,
    createdAt: api.createdAt,
    modifiedAt: api.modifiedAt,
  }
}

/** GET /matches/:id. Unknown or malformed ids resolve to `null`. */
export async function getMatchSummary(id: string): Promise<MatchSummary | null> {
  try {
    return toMatchSummary(await getMatchById(id))
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return null
    throw error
  }
}

/** GET /matches of a championship for the organizer screens */
export async function getMatchSummaries(championshipId: string): Promise<MatchSummary[]> {
  return (await listMatches(championshipId)).map(toMatchSummary)
}

/** A 404 or a malformed id (400) means "not there" for the public pages */
function isMissing(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 400)
}

/** GET /championships/:id/results: confirmed fights, most recently closed first. Unknown → null. */
export async function getChampionshipResults(
  championshipId: string,
): Promise<FightResultSummary[] | null> {
  try {
    return await fetchChampionshipResults(championshipId)
  } catch (error) {
    if (isMissing(error)) return null
    throw error
  }
}

function toFightResult(api: ApiFightResult): FightResult {
  const { detectedPositions: _positions, ...analysis } = api.analysis
  return { ...api, analysis }
}

/** GET /matches/:id/result. Unknown, unconfirmed or malformed ids resolve to `null`. */
export async function getFightResult(matchId: string): Promise<FightResult | null> {
  try {
    return toFightResult(await fetchFightResult(matchId))
  } catch (error) {
    if (isMissing(error)) return null
    throw error
  }
}

/**
 * GET /matches of a championship for its public page, numbered in the API's fight order.
 * A malformed id (400) resolves to `null`, like an unknown championship elsewhere.
 */
export async function getChampionshipFights(
  championshipId: string,
): Promise<ChampionshipFight[] | null> {
  let matches: ApiMatch[]
  try {
    matches = await listMatches(championshipId)
  } catch (error) {
    if (isMissing(error)) return null
    throw error
  }
  return matches.map((match, index) => {
    if (!match.robotA || !match.robotB) {
      throw new Error(`match ${match.id}: GET /matches did not include both robots`)
    }
    return {
      matchId: match.id,
      number: index + 1,
      robotAName: match.robotA.name,
      robotBName: match.robotB.name,
      state: match.state,
    }
  })
}

/** Form payload for create and update */
export interface MatchInput {
  robotAId: string
  robotBId: string
}

/** POST /matches (JWT) */
export async function createMatch(
  championshipId: string,
  input: MatchInput,
  token: string,
): Promise<MatchSummary> {
  return toMatchSummary(await postMatch({ ...input, championshipId }, token))
}

/** PATCH /matches/:id (JWT). Only scheduled matches. */
export async function updateMatch(
  id: string,
  input: MatchInput,
  token: string,
): Promise<MatchSummary> {
  return toMatchSummary(await patchMatch(id, input, token))
}

/** DELETE /matches/:id (JWT). Only scheduled matches. */
export async function deleteMatch(id: string, token: string): Promise<void> {
  return removeMatch(id, token)
}

// The richer match view has no data source yet. These reject with a clear
// error instead of inventing endpoints; replace each with a request once the API provides it.
const notImplemented = () => new ApiError(501, 'not_implemented', ['not_implemented'])

// Shared by both arena views; the match id already comes as `currentMatchId`
function toCurrentMatch(api: ApiArena): Arena['currentMatch'] {
  return (
    api.currentMatch && {
      robotAName: api.currentMatch.robotAName,
      robotBName: api.currentMatch.robotBName,
    }
  )
}

function toManagedArena(api: ApiArena): ManagedArena {
  return {
    id: api.id,
    name: api.name,
    deviceId: api.deviceId,
    currentMatch: toCurrentMatch(api),
  }
}

/** GET /arenas (JWT). The account's own arenas. */
export async function getMyArenas(token: string): Promise<ManagedArena[]> {
  return (await listArenas(token)).map(toManagedArena)
}

/** POST /arenas (JWT). The credentials (with the plain token) come only in this response. */
export async function addArena(
  name: string,
  token: string,
): Promise<{ arena: ManagedArena; credentials: DeviceCredentials }> {
  const { arena, credentials } = await createArena(name, token)
  return { arena: toManagedArena(arena), credentials }
}

/** PATCH /arenas/:id (JWT). The device id does not change. */
export async function renameArena(id: string, name: string, token: string): Promise<ManagedArena> {
  return toManagedArena(await patchArena(id, name, token))
}

/** POST /arenas/:id/token (JWT). The old token stops working; refused while a match is live. */
export async function newArenaToken(id: string, token: string): Promise<DeviceCredentials> {
  return rotateArenaToken(id, token)
}

/** DELETE /championships/:id (JWT). Refused while a match is live. */
export async function removeChampionship(id: string, token: string): Promise<void> {
  return deleteChampionship(id, token)
}

/** DELETE /arenas/:id (JWT). Refused while a match is live. */
export async function removeArena(id: string, token: string): Promise<void> {
  return deleteArena(id, token)
}

function toArena(api: ApiArena): Arena {
  return {
    id: api.id,
    name: api.name,
    online: api.online,
    currentMatchId: api.currentMatchId,
    currentMatch: toCurrentMatch(api),
  }
}

/** GET /arenas (JWT). The account's arenas for the operator: online flag and current match. */
export async function getArenas(token: string): Promise<Arena[]> {
  return (await listArenas(token)).map(toArena)
}

/** PUT /arenas/:id/current-match (JWT). The operator's pick; refusals come through as ApiError. */
export async function selectArenaMatch(
  arenaId: string,
  matchId: string,
  token: string,
): Promise<Arena> {
  return toArena(await setArenaCurrentMatch(arenaId, matchId, token))
}

/** A match with its operator data (fights, end reason). The API only has `MatchSummary`. */
export const getMatch: (id: string) => Promise<Match | null> = async () => {
  throw notImplemented()
}

/**
 * The side whose robot gave up, or null when the fight did not end by surrender. The referee
 * screen uses it to name that side; the winner itself is only set once the operator closes the
 * fight (#50).
 */
export async function getMatchSurrenderedSide(matchId: string): Promise<'A' | 'B' | null> {
  const match = await getMatchById(matchId)
  if (match.surrenderedRobotId === null) return null
  if (match.surrenderedRobotId === match.robotAId) return 'A'
  if (match.surrenderedRobotId === match.robotBId) return 'B'
  return null
}

// The video itself goes directly to R2. The API authorizes and confirms the upload.
export interface RecordingUploadTarget {
  url: string
  key: string
}

export async function requestRecordingUpload(
  matchId: string,
  contentType: string,
  size: number,
  token: string,
): Promise<RecordingUploadTarget> {
  const { url, key } = await requestUploadUrl(matchId, contentType, size, token)
  return { url, key }
}

export const confirmRecordingUpload = markUploaded

const analysisStatus: Record<ApiMatchAnalysis['status'], ProcessingStatus> = {
  pending: 'pending',
  running: 'processing',
  done: 'completed',
  failed: 'failed',
}

/**
 * GET /matches/:id/analysis (#21), or null while the match has no uploaded video yet (404
 * analysis_not_found). Other errors propagate.
 */
export async function getMatchAnalysis(
  matchId: string,
  token: string,
): Promise<MatchAnalysis | null> {
  let api: ApiMatchAnalysis
  try {
    api = await getAnalysis(matchId, token)
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status === 404 &&
      error.details.includes('analysis_not_found')
    ) {
      return null
    }
    throw error
  }
  const status = analysisStatus[api.status]
  return {
    status,
    error: api.error,
    mock: api.mock,
    totalFrames: api.totalFrames,
    heatmaps: api.robots.map((robot) => ({
      robotId: robot.robotId,
      side: robot.side,
      status,
      detectedPositions: robot.detectedPositions,
      imageUrl: robot.heatmapUrl,
    })),
  }
}

// The operator snapshot already matches the view's data model.
export {
  correctEndReason,
  freeRefereeSeat,
  getFightState,
  getRefereeSeats,
  getRefereeToken,
  sendFightCommand,
  type EndReasonCorrection,
  type FightCommand,
  type OperatorFightState,
  type RefereeSeat,
} from '@/api/matches'
