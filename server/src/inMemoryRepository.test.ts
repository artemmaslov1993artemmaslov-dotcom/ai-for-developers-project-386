import { describe, expect, it } from 'vitest'
import { buildApp } from './app.ts'
import { InMemoryRepository } from './inMemoryRepository.ts'

const NOW = new Date('2026-06-01T06:30:00.000Z')

function startApp(repository = new InMemoryRepository()) {
  const app = buildApp({ repository, clock: () => NOW }, { logger: false })

  return { app, repository }
}

async function createEventType(app: ReturnType<typeof startApp>['app'], id = 'team-call') {
  const response = await app.inject({
    method: 'POST',
    url: '/api/event-types',
    headers: { 'content-type': 'application/json' },
    payload: { id, title: 'Командный звонок', durationMinutes: 30 },
  })

  expect(response.statusCode).toBe(201)
}

async function book(app: ReturnType<typeof startApp>['app'], guestEmail = 'anna@example.com') {
  return app.inject({
    method: 'POST',
    url: '/api/bookings',
    headers: { 'content-type': 'application/json' },
    payload: {
      eventTypeId: 'team-call',
      startAt: '2026-06-01T07:00:00.000Z',
      guestName: 'Анна',
      guestEmail,
    },
  })
}

describe('in-memory calendar storage', () => {
  it('serves the owner and guest flow without a database', async () => {
    const { app } = startApp()
    await createEventType(app)

    const availability = await app.inject({
      method: 'GET',
      url: '/api/event-types/team-call/availability',
    })
    expect(availability.statusCode).toBe(200)
    expect(availability.json().days[0].slots[0]).toEqual({
      startAt: '2026-06-01T07:00:00.000Z',
      endAt: '2026-06-01T07:30:00.000Z',
    })

    const created = await book(app)
    expect(created.statusCode).toBe(201)

    const upcoming = await app.inject({ method: 'GET', url: '/api/bookings/upcoming' })
    expect(upcoming.statusCode).toBe(200)
    expect(upcoming.json().items).toHaveLength(1)
    expect(upcoming.json().items[0].guestEmail).toBe('anna@example.com')

    await app.close()
  })

  it('rejects a repeated booking and a repeated event type id', async () => {
    const { app } = startApp()
    await createEventType(app)

    expect((await book(app)).statusCode).toBe(201)

    const conflict = await book(app, 'boris@example.com')
    expect(conflict.statusCode).toBe(409)
    expect(conflict.json().error.code).toBe('SLOT_UNAVAILABLE')

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/event-types',
      headers: { 'content-type': 'application/json' },
      payload: { id: 'team-call', title: 'Ещё один', durationMinutes: 30 },
    })
    expect(duplicate.statusCode).toBe(409)
    expect(duplicate.json().error.code).toBe('EVENT_TYPE_ID_TAKEN')

    await app.close()
  })

  it('starts empty again after a restart', async () => {
    const { app } = startApp()
    await createEventType(app)
    await app.close()

    const { app: restarted } = startApp()
    const response = await restarted.inject({ method: 'GET', url: '/api/event-types' })
    expect(response.json()).toEqual({ items: [] })
    await restarted.close()
  })

  it('allows only one booking when requests race for the same slot', async () => {
    const { app } = startApp()
    await createEventType(app)

    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, index) => book(app, `guest${index}@example.com`)),
    )

    expect(responses.filter((response) => response.statusCode === 201)).toHaveLength(1)
    expect(responses.filter((response) => response.statusCode === 409)).toHaveLength(9)

    await app.close()
  })
})
