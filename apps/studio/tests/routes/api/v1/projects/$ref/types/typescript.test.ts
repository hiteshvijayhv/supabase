import { http, HttpResponse } from 'msw'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { mswServer } from '@/tests/lib/msw'
import { callRoute } from '@/tests/lib/server-route'

const PG_META_URL = 'http://meta.test'

describe('/api/v1/projects/$ref/types/typescript', () => {
  let Route: typeof import('@/routes/api/v1/projects/$ref/types/typescript').Route

  beforeAll(async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_PLATFORM', 'false')
    vi.stubEnv('STUDIO_PG_META_URL', PG_META_URL)
    vi.resetModules()
    ;({ Route } = await import('@/routes/api/v1/projects/$ref/types/typescript'))
  })

  afterAll(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('returns { types } from a plain-text pg-meta response and forwards included_schemas', async () => {
    const generated = 'export type Database = { custom: { Tables: {} } }'
    let capturedIncludedSchemas: string | null = null

    mswServer.use(
      http.get(`${PG_META_URL}/generators/typescript`, ({ request }) => {
        capturedIncludedSchemas = new URL(request.url).searchParams.get('included_schemas')
        return HttpResponse.text(generated)
      })
    )

    const response = await callRoute(
      Route,
      new Request(
        'http://localhost/api/v1/projects/default/types/typescript?included_schemas=public,%20custom',
        { method: 'GET' }
      ),
      { ref: 'default' }
    )

    expect(response.status).toBe(200)
    expect(capturedIncludedSchemas).toBe('public,custom')
    expect(await response.json()).toEqual({ types: generated })
  })

  it('preserves error status codes from pg-meta', async () => {
    mswServer.use(
      http.get(`${PG_META_URL}/generators/typescript`, () =>
        HttpResponse.json({ message: 'Database unavailable' }, { status: 503 })
      )
    )

    const response = await callRoute(
      Route,
      new Request('http://localhost/api/v1/projects/default/types/typescript', { method: 'GET' }),
      { ref: 'default' }
    )

    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ message: 'Database unavailable' })
  })
})
