import { Pool } from 'pg'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest'
import { buildApp } from './app.ts'
import { initializeDatabase } from './database.ts'
import { resetDatabase } from './test/resetDatabase.ts'

const NOW = '2026-06-01T08:00:00.000Z'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

type Booking = {
  id: string
  eventType: {
    id: string
    title: string
    description?: string
    durationMinutes: number
    createdAt: string
  }
  startAt: string
  endAt: string
  guestName: string
  guestEmail: string
  guestComment?: string
  createdAt: string
}
type UpcomingBody = { items: Booking[] }
type ErrorBody = { error: { code: string; message: string } }

describe('upcoming bookings HTTP API', () => {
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

  async function createEventType(id: string, durationMinutes: number) {
    const response = await fetch(`${baseUrl}/api/event-types`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, title: `Тип ${id}`, durationMinutes }),
    })
    expect(response.status).toBe(201)
  }

  async function insertBooking(input: {
    eventTypeId: string
    startAt: string
    endAt: string
    guestName: string
    guestEmail: string
    guestComment?: string
    createdAt?: string
  }) {
    const result = await pool.query<{ id: string }>(
      `
        INSERT INTO bookings
          (owner_id, event_type_id, start_at, end_at, guest_name, guest_email, guest_comment, created_at)
        VALUES (1, $1, $2, $3, $4, $5, $6, $7)
        RETURNING id
      `,
      [
        input.eventTypeId,
        input.startAt,
        input.endAt,
        input.guestName,
        input.guestEmail,
        input.guestComment ?? null,
        input.createdAt ?? NOW,
      ],
    )
    return result.rows[0].id
  }

  async function getUpcoming() {
    const response = await fetch(`${baseUrl}/api/bookings/upcoming`)
    return { response, body: (await response.json()) as UpcomingBody & ErrorBody }
  }

  it('returns an empty list when there are no upcoming bookings', async () => {
    await createEventType('team-call', 30)

    const { response, body } = await getUpcoming()

    expect(response.status).toBe(200)
    expect(body).toEqual({ items: [] })
  })

  it('excludes a booking that ends exactly at the current moment', async () => {
    await createEventType('team-call', 30)
    await insertBooking({
      eventTypeId: 'team-call',
      startAt: '2026-06-01T07:30:00.000Z',
      endAt: '2026-06-01T08:00:00.000Z',
      guestName: 'Анна',
      guestEmail: 'anna@example.com',
    })

    const { response, body } = await getUpcoming()

    expect(response.status).toBe(200)
    expect(body.items).toEqual([])
  })

  it('includes a started but not finished booking', async () => {
    await createEventType('team-call', 60)
    const ongoing = await insertBooking({
      eventTypeId: 'team-call',
      startAt: '2026-06-01T07:30:00.000Z',
      endAt: '2026-06-01T08:30:00.000Z',
      guestName: 'Анна',
      guestEmail: 'anna@example.com',
    })

    const { body } = await getUpcoming()

    expect(body.items).toHaveLength(1)
    expect(body.items[0].id).toBe(ongoing)
    expect(body.items[0].startAt).toBe('2026-06-01T07:30:00.000Z')
  })

  it('merges bookings of every event type and sorts them by start time', async () => {
    await createEventType('short-call', 30)
    await createEventType('long-call', 60)
    const future = await insertBooking({
      eventTypeId: 'short-call',
      startAt: '2026-06-01T08:30:00.000Z',
      endAt: '2026-06-01T09:00:00.000Z',
      guestName: 'Борис',
      guestEmail: 'boris@example.com',
    })
    const ongoing = await insertBooking({
      eventTypeId: 'long-call',
      startAt: '2026-06-01T07:30:00.000Z',
      endAt: '2026-06-01T08:30:00.000Z',
      guestName: 'Анна',
      guestEmail: 'anna@example.com',
    })

    const { body } = await getUpcoming()

    expect(body.items.map((item) => item.id)).toEqual([ongoing, future])
    expect(body.items.map((item) => item.eventType.id)).toEqual(['long-call', 'short-call'])
  })

  it('returns nested event type data, guest contacts and the optional comment', async () => {
    await createEventType('team-call', 30)
    const withComment = await insertBooking({
      eventTypeId: 'team-call',
      startAt: '2026-06-01T08:30:00.000Z',
      endAt: '2026-06-01T09:00:00.000Z',
      guestName: 'Анна',
      guestEmail: 'anna@example.com',
      guestComment: 'Обсудим проект.',
    })
    const withoutComment = await insertBooking({
      eventTypeId: 'team-call',
      startAt: '2026-06-01T09:30:00.000Z',
      endAt: '2026-06-01T10:00:00.000Z',
      guestName: 'Борис',
      guestEmail: 'boris@example.com',
    })

    const { response, body } = await getUpcoming()

    expect(response.status).toBe(200)
    expect(body.items).toEqual([
      {
        id: withComment,
        eventType: {
          id: 'team-call',
          title: 'Тип team-call',
          durationMinutes: 30,
          createdAt: NOW,
        },
        startAt: '2026-06-01T08:30:00.000Z',
        endAt: '2026-06-01T09:00:00.000Z',
        guestName: 'Анна',
        guestEmail: 'anna@example.com',
        guestComment: 'Обсудим проект.',
        createdAt: NOW,
      },
      {
        id: withoutComment,
        eventType: {
          id: 'team-call',
          title: 'Тип team-call',
          durationMinutes: 30,
          createdAt: NOW,
        },
        startAt: '2026-06-01T09:30:00.000Z',
        endAt: '2026-06-01T10:00:00.000Z',
        guestName: 'Борис',
        guestEmail: 'boris@example.com',
        createdAt: NOW,
      },
    ])
    for (const item of body.items) {
      expect(item.id).toMatch(UUID_PATTERN)
    }
  })

  it('runs the full event type to booking flow over HTTP', async () => {
    now = new Date('2026-06-01T06:30:00.000Z')

    const createdResponse = await fetch(`${baseUrl}/api/event-types`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'team-call', title: 'Командный звонок', durationMinutes: 30 }),
    })
    expect(createdResponse.status).toBe(201)

    const availabilityResponse = await fetch(`${baseUrl}/api/event-types/team-call/availability`)
    const availability = (await availabilityResponse.json()) as {
      days: Array<{ date: string; slots: Array<{ startAt: string; endAt: string }> }>
    }
    expect(availability.days[0].date).toBe('2026-06-01')
    const slot = availability.days[0].slots[0]
    expect(slot).toEqual({
      startAt: '2026-06-01T07:00:00.000Z',
      endAt: '2026-06-01T07:30:00.000Z',
    })

    const bookingResponse = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        eventTypeId: 'team-call',
        startAt: slot.startAt,
        guestName: 'Анна',
        guestEmail: 'anna@example.com',
        guestComment: 'Обсудим проект.',
      }),
    })
    expect(bookingResponse.status).toBe(201)
    const booking = (await bookingResponse.json()) as Booking

    const { body } = await getUpcoming()

    expect(body.items).toEqual([booking])
  })

  it('shows exactly one booking after a parallel race for the same slot', async () => {
    await createEventType('team-call', 30)
    now = new Date('2026-06-01T06:30:00.000Z')

    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        fetch(`${baseUrl}/api/bookings`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            eventTypeId: 'team-call',
            startAt: '2026-06-01T07:00:00.000Z',
            guestName: `Гость ${index}`,
            guestEmail: `guest${index}@example.com`,
          }),
        }),
      ),
    )
    expect(responses.filter((response) => response.status === 201)).toHaveLength(1)

    now = new Date('2026-06-01T06:45:00.000Z')
    const { body } = await getUpcoming()

    expect(body.items).toHaveLength(1)
    expect(body.items[0].startAt).toBe('2026-06-01T07:00:00.000Z')
    expect(body.items[0].endAt).toBe('2026-06-01T07:30:00.000Z')
    expect(body.items[0].guestEmail).toMatch(/^guest\d+@example\.com$/)
  })
})
