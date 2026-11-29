import { afterEach, describe, expect, it, vi } from 'vitest'
import { getChampionshipResults, getFightResult } from '@/api/results'

function stubFetch(status: number, body?: unknown) {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(body === undefined ? null : JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function lastCall(fetchMock: ReturnType<typeof stubFetch>) {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
  return { url, init, headers: (init.headers ?? {}) as Record<string, string> }
}

describe('api/results', () => {
  afterEach(() => vi.unstubAllGlobals())

  it("reads a championship's results without a token", async () => {
    const fetchMock = stubFetch(200, [])

    expect(await getChampionshipResults('c/1')).toEqual([])
    const { url, init, headers } = lastCall(fetchMock)
    expect(url).toMatch(/\/championships\/c%2F1\/results$/)
    expect(init.method ?? 'GET').toBe('GET')
    expect(headers.Authorization).toBeUndefined()
  })

  it("reads one fight's result without a token", async () => {
    const fetchMock = stubFetch(200, { matchId: 'm1' })

    expect(await getFightResult('m1')).toEqual({ matchId: 'm1' })
    const { url, headers } = lastCall(fetchMock)
    expect(url).toMatch(/\/matches\/m1\/result$/)
    expect(headers.Authorization).toBeUndefined()
  })
})
