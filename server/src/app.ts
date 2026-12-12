import Fastify from 'fastify'
import type { FastifyError, FastifyServerOptions } from 'fastify'
import type { Pool } from 'pg'
import { internalError, validationError } from './apiErrors.ts'
import { registerAvailabilityRoutes } from './availability.ts'
import { registerBookingRoutes } from './bookings.ts'
import { registerEventTypeRoutes } from './eventTypes.ts'

type AppDependencies = {
  pool: Pool
  clock: () => Date
}

export function buildApp(
  dependencies: AppDependencies,
  options: FastifyServerOptions = { logger: true },
) {
  const app = Fastify(options)

  app.setErrorHandler((error: FastifyError, _request, reply) => {
    if (
      error.code === 'FST_ERR_CTP_INVALID_JSON_BODY' ||
      error.code === 'FST_ERR_CTP_EMPTY_JSON_BODY'
    ) {
      return reply.status(400).send(validationError({ body: 'Некорректный JSON.' }))
    }

    if (error.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
      return reply
        .status(400)
        .send(validationError({ body: 'Поддерживается только application/json.' }))
    }

    if (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      return reply.status(400).send(validationError({ body: 'Тело запроса слишком большое.' }))
    }

    if (error.code === 'FST_ERR_CTP_INVALID_CONTENT_LENGTH') {
      return reply
        .status(400)
        .send(validationError({ body: 'Размер тела запроса не совпадает с Content-Length.' }))
    }

    app.log.error(error)
    return reply.status(500).send(internalError())
  })

  app.get('/api/health', async () => {
    return { status: 'ok' }
  })

  registerEventTypeRoutes(app, dependencies.pool, dependencies.clock)
  registerAvailabilityRoutes(app, dependencies.pool, dependencies.clock)
  registerBookingRoutes(app, dependencies.pool, dependencies.clock)

  app.addHook('onClose', async () => {
    await dependencies.pool.end()
  })

  return app
}
