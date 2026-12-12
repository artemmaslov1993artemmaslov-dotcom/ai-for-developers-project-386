import { Pool } from 'pg'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest'
import { buildApp } from './app.ts'
import { initializeDatabase } from './database.ts'
import { resetDatabase } from './test/resetDatabase.ts'

const NOW = '2026-06-01T06:30:00.000Z'

type Catalog = { items: Array<{ id: string }> }
type ErrorBody = { error: { code: string } }

describe('event types HTTP API', () => {
  let app: FastifyInstance
  let baseUrl: string
  let pool: Pool
  let now: Date

  beforeAll(async () => {
    pool = new Pool({ connectionString: inject('databaseUrl') })
    await initializeDatabase(pool)
    app = buildApp({ pool, clock: () => now }, { logger: false })
    baseUrl = await app.listen({ port: 0, host: '127.0.0.1' })
  })

  beforeEach(async () => {
    now = new Date(NOW)
    await resetDatabase(pool)
  })

  afterAll(async () => {
    await app.close()
  })

  it('responds to GET /api/health', async () => {
    const response = await fetch(`${baseUrl}/api/health`)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok' })
  })

  it('creates an event type and returns it in the catalog', async () => {
    const response = await fetch(`${baseUrl}/api/event-types`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id: 'team-call',
        title: '  Командный звонок  ',
        description: '  Обсудим текущие задачи.  ',
        durationMinutes: 30,
      }),
    })

    const eventType = {
      id: 'team-call',
      title: 'Командный звонок',
      description: 'Обсудим текущие задачи.',
      durationMinutes: 30,
      createdAt: NOW,
    }
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual(eventType)

    const catalogResponse = await fetch(`${baseUrl}/api/event-types`)
    expect(catalogResponse.status).toBe(200)
    expect(await catalogResponse.json()).toEqual({ items: [eventType] })
  })

  it.each([
    ['an id shorter than 3 characters', { id: 'ab' }, 'id'],
    ['an id longer than 50 characters', { id: 'a'.repeat(51) }, 'id'],
    ['an id with uppercase letters', { id: 'Team-call' }, 'id'],
    ['an id with a leading hyphen', { id: '-team' }, 'id'],
    ['an id with a trailing hyphen', { id: 'team-' }, 'id'],
    ['the reserved id', { id: 'new' }, 'id'],
    ['an empty title', { title: '   ' }, 'title'],
    ['a title longer than 100 characters', { title: 'a'.repeat(101) }, 'title'],
    ['a description longer than 1000 characters', { description: 'a'.repeat(1001) }, 'description'],
    ['a duration outside the range', { durationMinutes: 241 }, 'durationMinutes'],
    ['a duration below the range', { durationMinutes: 14 }, 'durationMinutes'],
    ['a duration not divisible by 15', { durationMinutes: 20 }, 'durationMinutes'],
    ['a fractional duration', { durationMinutes: 15.5 }, 'durationMinutes'],
    ['a duration of the wrong type', { durationMinutes: '30' }, 'durationMinutes'],
  ])('rejects %s with a field validation error', async (_name, override, field) => {
    const response = await fetch(`${baseUrl}/api/event-types`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id: 'team-call',
        title: 'Командный звонок',
        durationMinutes: 30,
        ...override,
      }),
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Проверьте поля формы.',
        fields: { [field]: expect.any(String) },
      },
    })
  })

  it('returns an empty catalog', async () => {
    const response = await fetch(`${baseUrl}/api/event-types`)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ items: [] })
  })

  it('accepts boundary values and stores a blank description as absent', async () => {
    const create = (body: unknown) =>
      fetch(`${baseUrl}/api/event-types`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })

    const shortest = await create({
      id: 'a1c',
      title: ' x ',
      description: '   ',
      durationMinutes: 15,
    })
    expect(shortest.status).toBe(201)
    expect(await shortest.json()).toEqual({
      id: 'a1c',
      title: 'x',
      durationMinutes: 15,
      createdAt: NOW,
    })

    const longest = await create({
      id: 'a'.repeat(50),
      title: 'n'.repeat(100),
      description: 'd'.repeat(1000),
      durationMinutes: 240,
    })
    expect(longest.status).toBe(201)
    expect(await longest.json()).toEqual({
      id: 'a'.repeat(50),
      title: 'n'.repeat(100),
      description: 'd'.repeat(1000),
      durationMinutes: 240,
      createdAt: NOW,
    })
  })

  it('sorts the catalog by creation time and then by id', async () => {
    const create = (id: string) =>
      fetch(`${baseUrl}/api/event-types`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, title: id, durationMinutes: 30 }),
      })

    expect((await create('z-first')).status).toBe(201)
    now = new Date('2026-06-01T06:31:00.000Z')
    expect((await create('b-later')).status).toBe(201)
    expect((await create('a-later')).status).toBe(201)

    const response = await fetch(`${baseUrl}/api/event-types`)
    const catalog = (await response.json()) as Catalog
    expect(catalog.items.map((item) => item.id)).toEqual(['z-first', 'a-later', 'b-later'])
  })

  it('rejects a repeated id without creating a duplicate', async () => {
    const request = () =>
      fetch(`${baseUrl}/api/event-types`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: 'team-call', title: 'Командный звонок', durationMinutes: 30 }),
      })

    expect((await request()).status).toBe(201)
    const duplicate = await request()

    expect(duplicate.status).toBe(409)
    expect(await duplicate.json()).toEqual({
      error: {
        code: 'EVENT_TYPE_ID_TAKEN',
        message: 'Этот идентификатор уже занят.',
        fields: { id: 'Выберите другой идентификатор.' },
      },
    })

    const catalog = await fetch(`${baseUrl}/api/event-types`)
    expect(((await catalog.json()) as Catalog).items).toHaveLength(1)
  })

  it('allows only one creation when parallel requests use the same id', async () => {
    const request = () =>
      fetch(`${baseUrl}/api/event-types`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: 'team-call', title: 'Командный звонок', durationMinutes: 30 }),
      })

    const responses = await Promise.all(Array.from({ length: 10 }, request))

    expect(responses.filter((response) => response.status === 201)).toHaveLength(1)
    const duplicates = responses.filter((response) => response.status === 409)
    expect(duplicates).toHaveLength(9)
    for (const duplicate of duplicates) {
      expect(((await duplicate.json()) as ErrorBody).error.code).toBe('EVENT_TYPE_ID_TAKEN')
    }

    const catalog = await fetch(`${baseUrl}/api/event-types`)
    expect(((await catalog.json()) as Catalog).items).toHaveLength(1)
  })

  it('rejects a JSON body that is not an object', async () => {
    const response = await fetch(`${baseUrl}/api/event-types`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'null',
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Проверьте поля формы.',
        fields: { body: 'Ожидался объект JSON.' },
      },
    })
  })

  it('hides database details behind a unified internal error', async () => {
    await pool.query('ALTER TABLE event_types RENAME TO event_types_unavailable')

    try {
      const response = await fetch(`${baseUrl}/api/event-types`)

      expect(response.status).toBe(500)
      expect(await response.json()).toEqual({
        error: { code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера.' },
      })
    } finally {
      await pool.query('ALTER TABLE event_types_unavailable RENAME TO event_types')
    }
  })

  it('returns a unified validation error for malformed JSON', async () => {
    const response = await fetch(`${baseUrl}/api/event-types`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"id":',
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Проверьте поля формы.',
        fields: { body: 'Некорректный JSON.' },
      },
    })
  })

  it.each(['application/x-www-form-urlencoded', 'application/xml'])(
    'returns a unified validation error for unsupported content type %s',
    async (contentType) => {
      const response = await fetch(`${baseUrl}/api/event-types`, {
        method: 'POST',
        headers: { 'content-type': contentType },
        body: 'id=team-call',
      })

      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Проверьте поля формы.',
          fields: { body: 'Поддерживается только application/json.' },
        },
      })
    },
  )

  it('returns a unified validation error for a body above the size limit', async () => {
    const response = await fetch(`${baseUrl}/api/event-types`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'team-call', title: 'a'.repeat(1024 * 1024) }),
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Проверьте поля формы.',
        fields: { body: 'Тело запроса слишком большое.' },
      },
    })
  })
})
