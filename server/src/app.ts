import Fastify from 'fastify'
import type { FastifyServerOptions } from 'fastify'

export function buildApp(options: FastifyServerOptions = { logger: true }) {
  const app = Fastify(options)

  app.get('/api/health', async () => {
    return { status: 'ok' }
  })

  return app
}
