import fastifyStatic from '@fastify/static'
import Fastify from 'fastify'
import type { FastifyError, FastifyServerOptions } from 'fastify'
import { internalError, validationError } from './apiErrors.ts'
import { registerAvailabilityRoutes } from './availability.ts'
import { registerBookingRoutes } from './bookings.ts'
import { registerEventTypeRoutes } from './eventTypes.ts'
import type { CalendarRepository } from './repository.ts'

type AppDependencies = {
  repository: CalendarRepository
  clock: () => Date
}

type AppOptions = FastifyServerOptions & {
  staticRoot?: string
}

export function buildApp(dependencies: AppDependencies, options: AppOptions = { logger: true }) {
  const { staticRoot, ...fastifyOptions } = options
  const app = Fastify(fastifyOptions)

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

  registerEventTypeRoutes(app, dependencies.repository, dependencies.clock)
  registerAvailabilityRoutes(app, dependencies.repository, dependencies.clock)
  registerBookingRoutes(app, dependencies.repository, dependencies.clock)

  if (staticRoot) {
    app.register(fastifyStatic, { root: staticRoot, wildcard: false })

    app.setNotFoundHandler((request, reply) => {
      if (request.method === 'GET' && !request.url.startsWith('/api/')) {
        return reply.type('text/html').sendFile('index.html')
      }

      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'Маршрут не найден.' },
      })
    })
  }

  app.addHook('onClose', async () => {
    await dependencies.repository.close()
  })

  return app
}
