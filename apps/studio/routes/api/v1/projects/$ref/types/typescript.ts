import { createFileRoute } from '@tanstack/react-router'
import type { components } from 'api-types'

import { constructHeaders } from '@/lib/api/apiHelpers'
import { createApiHandlers } from '@/lib/api/apiWrapper'
import { generateTypescriptTypes } from '@/lib/api/self-hosted/generate-types'
import { isStudioError } from '@/lib/errors/studio-errors'

type TypescriptResponse = components['schemas']['TypescriptResponse_Output']

export const Route = createFileRoute('/api/v1/projects/$ref/types/typescript')({
  server: {
    handlers: createApiHandlers(
      {
        GET: async ({ request }) => {
          const headers = constructHeaders(Object.fromEntries(request.headers))
          const rawSchemas = new URL(request.url).searchParams.get('included_schemas')
          const parsedSchemas = rawSchemas
            ?.split(',')
            .map((schema) => schema.trim())
            .filter(Boolean)
          const schemas = parsedSchemas?.length ? parsedSchemas : undefined

          const response = await generateTypescriptTypes({ headers, schemas })

          if (isStudioError(response)) {
            return Response.json({ message: response.message }, { status: response.code ?? 500 })
          }

          return Response.json(response satisfies TypescriptResponse)
        },
      },
      { withAuth: true }
    ),
  },
})
