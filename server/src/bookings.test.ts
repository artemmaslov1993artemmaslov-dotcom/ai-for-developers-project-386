import type { Pool } from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { startTestApp, type TestApp } from './test/testApp.ts'

const NOW = '2026-06-01T06:30:00.000Z'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

type Booking = {
  id: string
  eventType: { id: string; title: string; durationMinutes: number; createdAt: string }
  startAt: string
  endAt: string
  guestName: string
  guestEmail: string
  guestComment?: string
  createdAt: string
}
type ErrorBody = { error: { code: string; message: string; fields?: Record<string, string> } }

describe('booking creation HTTP API', () => {
  let testApp: TestApp
  let baseUrl: string
  let pool: Pool

  beforeAll(async () => {
    testApp = await startTestApp(NOW)
    baseUrl = testApp.baseUrl
    pool = testApp.pool
  })

  beforeEach(async () => {
    await testApp.reset()
  })

  afterAll(async () => {
    await testApp.close()
  })

  async function postBooking(body: Record<string, unknown>) {
    const response = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    return { response, body: (await response.json()) as Booking & ErrorBody }
  }

  function validBooking(overrides: Record<string, unknown> = {}) {
    return {
      eventTypeId: 'team-call',
      startAt: '2026-06-01T07:00:00.000Z',
      guestName: 'Анна',
      guestEmail: 'anna@example.com',
      ...overrides,
    }
  }

  it('creates a booking and returns it with the computed end', async () => {
    await testApp.createEventType('team-call', 30)

    const { response, body } = await postBooking(
      validBooking({
        guestName: '  Анна  ',
        guestEmail: ' anna@example.com ',
        guestComment: '  Обсудим проект.  ',
      }),
    )

    expect(response.status).toBe(201)
    expect(body.id).toMatch(UUID_PATTERN)
    expect(body).toEqual({
      id: body.id,
      eventType: {
        id: 'team-call',
        title: 'Тип team-call',
        durationMinutes: 30,
        createdAt: NOW,
      },
      startAt: '2026-06-01T07:00:00.000Z',
      endAt: '2026-06-01T07:30:00.000Z',
      guestName: 'Анна',
      guestEmail: 'anna@example.com',
      guestComment: 'Обсудим проект.',
      createdAt: NOW,
    })

    const stored = await pool.query<{
      id: string
      event_type_id: string
      start_at: Date
      end_at: Date
      guest_name: string
      guest_email: string
      guest_comment: string | null
      created_at: Date
    }>(
      'SELECT id, event_type_id, start_at, end_at, guest_name, guest_email, guest_comment, created_at FROM bookings',
    )

    expect(stored.rows).toEqual([
      {
        id: body.id,
        event_type_id: 'team-call',
        start_at: new Date('2026-06-01T07:00:00.000Z'),
        end_at: new Date('2026-06-01T07:30:00.000Z'),
        guest_name: 'Анна',
        guest_email: 'anna@example.com',
        guest_comment: 'Обсудим проект.',
        created_at: new Date(NOW),
      },
    ])
  })

  it('stores a blank comment as absent', async () => {
    await testApp.createEventType('team-call', 30)

    const { response, body } = await postBooking(validBooking({ guestComment: '   ' }))

    expect(response.status).toBe(201)
    expect(body).not.toHaveProperty('guestComment')

    const stored = await pool.query<{ guest_comment: string | null }>(
      'SELECT guest_comment FROM bookings',
    )
    expect(stored.rows).toEqual([{ guest_comment: null }])
  })

  it.each([
    ['an empty guest name', { guestName: '   ' }, 'guestName'],
    ['a guest name longer than 100 characters', { guestName: 'a'.repeat(101) }, 'guestName'],
    ['a guest name of the wrong type', { guestName: 42 }, 'guestName'],
    ['an email without a separator', { guestEmail: 'anna.example.com' }, 'guestEmail'],
    ['an email with two separators', { guestEmail: 'anna@@example.com' }, 'guestEmail'],
    [
      'an email with a local part containing a space',
      { guestEmail: 'an na@example.com' },
      'guestEmail',
    ],
    ['an email with a domain without a dot', { guestEmail: 'anna@example' }, 'guestEmail'],
    [
      'an email with a leading dot in the domain',
      { guestEmail: 'anna@.example.com' },
      'guestEmail',
    ],
    [
      'an email with a trailing dot in the domain',
      { guestEmail: 'anna@example.com.' },
      'guestEmail',
    ],
    ['an email without a local part', { guestEmail: '@example.com' }, 'guestEmail'],
    ['a comment longer than 1000 characters', { guestComment: 'c'.repeat(1001) }, 'guestComment'],
    ['a comment of the wrong type', { guestComment: 42 }, 'guestComment'],
    ['an event type id with uppercase letters', { eventTypeId: 'Team-call' }, 'eventTypeId'],
    ['the reserved event type id', { eventTypeId: 'new' }, 'eventTypeId'],
    ['a start without an explicit offset', { startAt: '2026-06-01T07:00:00' }, 'startAt'],
    ['a start that is not a timestamp', { startAt: 'tomorrow' }, 'startAt'],
    [
      'a start with an impossible calendar date',
      { startAt: '2026-13-45T07:00:00.000Z' },
      'startAt',
    ],
    ['a start of the wrong type', { startAt: 42 }, 'startAt'],
  ])('rejects %s with a field validation error', async (_name, override, field) => {
    await testApp.createEventType('team-call', 30)

    const { response, body } = await postBooking(validBooking(override))

    expect(response.status).toBe(400)
    expect(body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Проверьте поля формы.',
        fields: { [field]: expect.any(String) },
      },
    })
  })

  it('accepts an email at the length limit', async () => {
    await testApp.createEventType('team-call', 30)
    const localPart = 'a'.repeat(254 - '@example.com'.length)

    const { response } = await postBooking(
      validBooking({ guestEmail: `${localPart}@example.com`, guestComment: 'c'.repeat(1000) }),
    )

    expect(response.status).toBe(201)
  })

  it('returns EVENT_TYPE_NOT_FOUND for an unknown event type', async () => {
    const { response, body } = await postBooking(validBooking({ eventTypeId: 'missing-event' }))

    expect(response.status).toBe(404)
    expect(body).toEqual({
      error: {
        code: 'EVENT_TYPE_NOT_FOUND',
        message: 'Тип мероприятия не найден.',
      },
    })
  })

  it.each([
    ['a past start', '2026-05-29T07:00:00.000Z'],
    ['a start after the 14-day window', '2026-06-15T07:00:00.000Z'],
    ['a start before the working day', '2026-06-01T06:30:00.000Z'],
    ['a start at the end of the working day', '2026-06-01T15:00:00.000Z'],
    ['a start outside the 30-minute grid', '2026-06-01T07:15:00.000Z'],
    ['a weekend start', '2026-06-06T07:00:00.000Z'],
    ['a start with non-zero seconds', '2026-06-01T07:00:30.000Z'],
  ])('rejects %s with SLOT_NOT_BOOKABLE', async (_name, startAt) => {
    await testApp.createEventType('team-call', 30)

    const { response, body } = await postBooking(validBooking({ startAt }))

    expect(response.status).toBe(422)
    expect(body).toEqual({
      error: {
        code: 'SLOT_NOT_BOOKABLE',
        message: 'Выбранное время недоступно для записи.',
      },
    })

    const stored = await pool.query('SELECT 1 FROM bookings')
    expect(stored.rowCount).toBe(0)
  })

  it('rejects a start equal to the current moment', async () => {
    await testApp.createEventType('team-call', 30)
    testApp.now = new Date('2026-06-01T07:00:00.000Z')

    const { response, body } = await postBooking(
      validBooking({ startAt: '2026-06-01T07:00:00.000Z' }),
    )

    expect(response.status).toBe(422)
    expect(body.error.code).toBe('SLOT_NOT_BOOKABLE')
  })

  it('accepts the first future start on the grid', async () => {
    await testApp.createEventType('team-call', 30)
    testApp.now = new Date('2026-06-01T06:59:59.000Z')

    const { response } = await postBooking(validBooking({ startAt: '2026-06-01T07:00:00.000Z' }))

    expect(response.status).toBe(201)
  })

  it.each([
    [60, '2026-06-01T14:00:00.000Z', '2026-06-01T15:00:00.000Z', 201],
    [60, '2026-06-01T14:30:00.000Z', '2026-06-01T15:30:00.000Z', 422],
    [240, '2026-06-01T07:00:00.000Z', '2026-06-01T11:00:00.000Z', 201],
    [90, '2026-06-01T13:30:00.000Z', '2026-06-01T15:00:00.000Z', 201],
  ])(
    'handles a %i-minute booking from %s (expected %i)',
    async (durationMinutes, startAt, expectedEndAt, expectedStatus) => {
      await testApp.createEventType('meeting', durationMinutes)

      const { response, body } = await postBooking(
        validBooking({ eventTypeId: 'meeting', startAt }),
      )

      expect(response.status).toBe(expectedStatus)
      if (expectedStatus === 201) {
        expect(body.endAt).toBe(expectedEndAt)
      }
    },
  )

  it('returns a unified validation error for malformed JSON', async () => {
    const response = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"eventTypeId":',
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

  it('excludes the booked interval from every event type and keeps adjacent starts', async () => {
    await testApp.createEventType('team-call', 30)
    await testApp.createEventType('quick-call', 15)
    await testApp.createEventType('long-call', 60)

    expect((await postBooking(validBooking({ eventTypeId: 'long-call' }))).response.status).toBe(
      201,
    )

    async function startsFor(eventTypeId: string) {
      const response = await fetch(`${baseUrl}/api/event-types/${eventTypeId}/availability`)
      const body = (await response.json()) as { days: Array<{ slots: Array<{ startAt: string }> }> }
      return body.days[0].slots.map((slot) => slot.startAt)
    }

    for (const eventTypeId of ['team-call', 'quick-call', 'long-call']) {
      const starts = await startsFor(eventTypeId)
      expect(starts).not.toContain('2026-06-01T07:00:00.000Z')
      expect(starts).not.toContain('2026-06-01T07:30:00.000Z')
      expect(starts).toContain('2026-06-01T08:00:00.000Z')
    }
  })

  it('returns SLOT_UNAVAILABLE for an overlapping booking', async () => {
    await testApp.createEventType('team-call', 30)

    expect((await postBooking(validBooking())).response.status).toBe(201)

    const { response, body } = await postBooking(
      validBooking({ guestName: 'Борис', guestEmail: 'boris@example.com' }),
    )

    expect(response.status).toBe(409)
    expect(body).toEqual({
      error: {
        code: 'SLOT_UNAVAILABLE',
        message: 'Это время уже занято.',
      },
    })

    const stored = await pool.query('SELECT 1 FROM bookings')
    expect(stored.rowCount).toBe(1)
  })

  it('returns SLOT_UNAVAILABLE for a partial overlap from another event type', async () => {
    await testApp.createEventType('long-call', 60)
    await testApp.createEventType('team-call', 30)

    expect(
      (
        await postBooking(
          validBooking({
            eventTypeId: 'long-call',
            startAt: '2026-06-01T07:00:00.000Z',
          }),
        )
      ).response.status,
    ).toBe(201)

    const { response, body } = await postBooking(
      validBooking({
        eventTypeId: 'team-call',
        startAt: '2026-06-01T07:30:00.000Z',
        guestName: 'Борис',
        guestEmail: 'boris@example.com',
      }),
    )

    expect(response.status).toBe(409)
    expect(body).toEqual({
      error: {
        code: 'SLOT_UNAVAILABLE',
        message: 'Это время уже занято.',
      },
    })

    const stored = await pool.query<{ event_type_id: string }>('SELECT event_type_id FROM bookings')
    expect(stored.rows).toEqual([{ event_type_id: 'long-call' }])
  })

  it('allows a start exactly at the end of an existing booking', async () => {
    await testApp.createEventType('team-call', 30)

    expect((await postBooking(validBooking())).response.status).toBe(201)

    const { response, body } = await postBooking(
      validBooking({ startAt: '2026-06-01T07:30:00.000Z' }),
    )

    expect(response.status).toBe(201)
    expect(body.startAt).toBe('2026-06-01T07:30:00.000Z')
  })

  it('allows only one booking when parallel requests target the same slot', async () => {
    await testApp.createEventType('team-call', 30)

    const responses = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        postBooking(
          validBooking({ guestName: `Гость ${index}`, guestEmail: `guest${index}@example.com` }),
        ),
      ),
    )

    expect(responses.filter(({ response }) => response.status === 201)).toHaveLength(1)
    const conflicts = responses.filter(({ response }) => response.status === 409)
    expect(conflicts).toHaveLength(11)
    for (const conflict of conflicts) {
      expect(conflict.body.error.code).toBe('SLOT_UNAVAILABLE')
    }
    expect(responses.filter(({ response }) => response.status >= 500)).toHaveLength(0)
    expect(responses.filter(({ response }) => response.status === 422)).toHaveLength(0)

    const stored = await pool.query<{ count: string }>('SELECT count(*) FROM bookings')
    expect(stored.rows[0].count).toBe('1')
  })

  it('keeps only non-overlapping winners when different event types race', async () => {
    await testApp.createEventType('long-call', 60)
    await testApp.createEventType('team-call', 30)

    const requests = Array.from({ length: 12 }, (_, index) =>
      index % 2 === 0
        ? postBooking(
            validBooking({
              eventTypeId: 'long-call',
              startAt: '2026-06-01T07:00:00.000Z',
              guestEmail: `long${index}@example.com`,
            }),
          )
        : postBooking(
            validBooking({
              eventTypeId: 'team-call',
              startAt: '2026-06-01T07:30:00.000Z',
              guestEmail: `team${index}@example.com`,
            }),
          ),
    )
    const responses = await Promise.all(requests)

    const created = responses.filter(({ response }) => response.status === 201)
    expect(created.length).toBeGreaterThanOrEqual(1)
    for (const { response, body } of responses) {
      if (response.status !== 201) {
        expect(response.status).toBe(409)
        expect(body.error.code).toBe('SLOT_UNAVAILABLE')
      }
    }

    const stored = await pool.query<{ start_at: Date; end_at: Date }>(
      'SELECT start_at, end_at FROM bookings ORDER BY start_at',
    )
    const intervals = stored.rows.map((row) => ({
      start: row.start_at.getTime(),
      end: row.end_at.getTime(),
    }))
    for (let index = 1; index < intervals.length; index += 1) {
      expect(intervals[index].start).toBeGreaterThanOrEqual(intervals[index - 1].end)
    }
  })

  it('allows adjacent intervals created in parallel', async () => {
    await testApp.createEventType('team-call', 30)

    const [first, second] = await Promise.all([
      postBooking(validBooking({ guestEmail: 'first@example.com' })),
      postBooking(
        validBooking({
          startAt: '2026-06-01T07:30:00.000Z',
          guestEmail: 'second@example.com',
        }),
      ),
    ])

    expect(first.response.status).toBe(201)
    expect(second.response.status).toBe(201)
  })

  it('does not mask unexpected database errors as slot conflicts', async () => {
    await testApp.createEventType('team-call', 30)
    await pool.query('ALTER TABLE bookings RENAME TO bookings_unavailable')

    try {
      const { response, body } = await postBooking(validBooking())

      expect(response.status).toBe(500)
      expect(body).toEqual({
        error: { code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера.' },
      })
    } finally {
      await pool.query('ALTER TABLE bookings_unavailable RENAME TO bookings')
    }
  })
})
