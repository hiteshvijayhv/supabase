import { http, HttpResponse } from 'msw'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { Route } from '@/routes/api/mcp/index'
import { mswServer } from '@/tests/lib/msw'

const UNSUPPORTED_TOOLS = [
  'create_project',
  'create_branch',
  'deploy_edge_function',
  'create_edge_function_secret',
  'list_storage_buckets',
  'create_notebook',
  'list_notebooks',
  'get_notebook',
  'run_notebook',
  'delete_notebook',
  'show_issues',
  'app_paginate_issues',
  'app_get_issue',
  'show_query',
  'app_run_query',
]

const appsMeta = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientCapabilities': {
    extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } },
  },
}

function postMcp(method: string, params: Record<string, unknown> = {}, search = '') {
  const handlers = Route.options.server?.handlers as {
    POST: (ctx: { request: Request }) => Promise<Response>
  }
  return handlers.POST({
    request: new Request(`http://localhost/api/mcp${search}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
  })
}

async function mcpRequest(method: string, params: Record<string, unknown> = {}) {
  const response = await postMcp(method, params)
  return response.json()
}

beforeEach(() => {
  // `search_docs` loads the docs GraphQL schema while listing tools.
  mswServer.use(
    http.get('https://supabase.com/docs/api/graphql', () =>
      HttpResponse.json({ data: { schema: 'type Query { ping: String }' } })
    )
  )
})

describe('self-hosted /api/mcp', () => {
  it('lists SQL and diagnostics without hosted or Apps tools', async () => {
    const { result } = await mcpRequest('tools/list', { _meta: appsMeta })
    const names: string[] = result.tools.map((tool: { name: string }) => tool.name)

    expect(names).toEqual(expect.arrayContaining(['execute_sql', 'get_issues', 'query_logs']))
    expect(names.filter((name) => UNSUPPORTED_TOOLS.includes(name))).toEqual([])
  })

  it.each(UNSUPPORTED_TOOLS)('refuses to call %s', async (name) => {
    const body = await mcpRequest('tools/call', { name, arguments: {}, _meta: appsMeta })

    expect(body.result?.isError ?? true).toBe(true)
    expect(JSON.stringify(body)).toMatch(/not found|unknown tool/i)
  })
})

describe('/api/mcp query validation', () => {
  it('accepts supported feature groups', async () => {
    const response = await postMcp('tools/list', {}, '?features=docs,database,feedback')

    expect(response.status).toBe(200)
  })

  it.each(['notebooks', 'apps', 'invalid,unknown'])(
    'rejects the %s feature groups',
    async (features) => {
      const response = await postMcp('tools/list', {}, `?features=${features}`)

      expect(response.status).toBe(400)
      expect(await response.json()).toHaveProperty('error.features')
    }
  )
})

describe('self-hosted /api/mcp generate_typescript_types', () => {
  const PG_META_URL = 'http://meta.test'
  let DynamicRoute: typeof Route

  beforeAll(async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_PLATFORM', 'false')
    vi.stubEnv('STUDIO_PG_META_URL', PG_META_URL)
    vi.resetModules()
    ;({ Route: DynamicRoute } = await import('@/routes/api/mcp/index'))
  })

  afterAll(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('returns { types } when pg-meta responds with plain-text TypeScript', async () => {
    const generated = 'export type Database = { public: { Tables: {} } }'
    mswServer.use(
      http.get(`${PG_META_URL}/generators/typescript`, () => HttpResponse.text(generated))
    )

    const handlers = DynamicRoute.options.server?.handlers as {
      POST: (ctx: { request: Request }) => Promise<Response>
    }
    const response = await handlers.POST({
      request: new Request('http://localhost/api/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'generate_typescript_types', arguments: {} },
        }),
      }),
    })

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.result?.isError).not.toBe(true)
    expect(JSON.parse(body.result.content[0].text)).toEqual({ types: generated })
  })
})
