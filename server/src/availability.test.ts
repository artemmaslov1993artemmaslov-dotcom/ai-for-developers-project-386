import { Pool } from 'pg'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest'
import { buildApp } from './app.ts'
import { initializeDatabase } from './database.ts'
import { resetDatabase } from './test/resetDatabase.ts'

const NOW = '2026-06-01T06:30:00.000Z'

type Slot = { startAt: string; endAt: string }
type Day = { date: string; slots: Slot[] }
type Availability = {
  eventType: { id: string; title: string; durationMinutes: number; createdAt: string }
  owner: { displayName: string; timeZone: string }
  days: Day[]
}
type ErrorBody = { error: { code: string; message: string } }

describe('event type availability HTTP API', () => {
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

  async function loadAvailability(id: string) {
    const response = await fetch(`${baseUrl}/api/event-types/${id}/availability`)
    return { response, body: (await response.json()) as Availability & ErrorBody }
  }

  async function createBooking(
    eventTypeId: string,
    startAt: string,
    endAt: string,
    guestName = 'Гость',
  ) {
    await pool.query(
      `
        INSERT INTO bookings
          (owner_id, event_type_id, start_at, end_at, guest_name, guest_email, created_at)
        VALUES (1, $1, $2, $3, $4, 'guest@example.com', $5)
      `,
      [eventTypeId, startAt, endAt, guestName, now.toISOString()],
    )
  }

  it('returns all 14 local dates with a 30-minute grid on weekdays', async () => {
    await createEventType('team-call', 30)

    const { response, body } = await loadAvailability('team-call')

    expect(response.status).toBe(200)
    expect(body.eventType).toEqual({
      id: 'team-call',
      title: 'Тип team-call',
      durationMinutes: 30,
      createdAt: NOW,
    })
    expect(body.owner).toEqual({ displayName: 'Владелец календаря', timeZone: 'Europe/Moscow' })
    expect(body.days).toHaveLength(14)
    expect(body.days.map((day) => day.date)).toEqual([
      '2026-06-01',
      '2026-06-02',
      '2026-06-03',
      '2026-06-04',
      '2026-06-05',
      '2026-06-06',
      '2026-06-07',
      '2026-06-08',
      '2026-06-09',
      '2026-06-10',
      '2026-06-11',
      '2026-06-12',
      '2026-06-13',
      '2026-06-14',
    ])

    const monday = body.days[0]
    expect(monday.slots).toHaveLength(16)
    expect(monday.slots[0]).toEqual({
      startAt: '2026-06-01T07:00:00.000Z',
      endAt: '2026-06-01T07:30:00.000Z',
    })
    expect(monday.slots.at(-1)).toEqual({
      startAt: '2026-06-01T14:30:00.000Z',
      endAt: '2026-06-01T15:00:00.000Z',
    })
    for (const slot of monday.slots) {
      const start = new Date(slot.startAt)
      expect(start.getUTCSeconds()).toBe(0)
      expect(start.getUTCMinutes() % 30).toBe(0)
      expect(slot.startAt.endsWith('Z')).toBe(true)
    }

    for (const day of body.days.slice(5, 7).concat(body.days.slice(12))) {
      expect(day.slots).toEqual([])
    }
  })

  it('keeps the 30-minute grid for a 15-minute event type', async () => {
    await createEventType('quick-call', 15)

    const { body } = await loadAvailability('quick-call')

    const slots = body.days[0].slots
    expect(slots).toHaveLength(16)
    expect(slots[0]).toEqual({
      startAt: '2026-06-01T07:00:00.000Z',
      endAt: '2026-06-01T07:15:00.000Z',
    })
    expect(slots[1]).toEqual({
      startAt: '2026-06-01T07:30:00.000Z',
      endAt: '2026-06-01T07:45:00.000Z',
    })
    expect(slots.some((slot) => slot.startAt === '2026-06-01T07:15:00.000Z')).toBe(false)
    expect(slots.some((slot) => slot.startAt === '2026-06-01T07:45:00.000Z')).toBe(false)
  })

  it.each([
    [60, 15, '2026-06-01T14:00:00.000Z', '2026-06-01T15:00:00.000Z'],
    [90, 14, '2026-06-01T13:30:00.000Z', '2026-06-01T15:00:00.000Z'],
    [240, 9, '2026-06-01T11:00:00.000Z', '2026-06-01T15:00:00.000Z'],
  ])(
    'computes endAt from a %i-minute duration inside the working day',
    async (durationMinutes, expectedCount, lastStart, lastEnd) => {
      await createEventType('meeting', durationMinutes)

      const { body } = await loadAvailability('meeting')

      const slots = body.days[0].slots
      expect(slots).toHaveLength(expectedCount)
      expect(slots.at(-1)).toEqual({ startAt: lastStart, endAt: lastEnd })
      expect(body.eventType.durationMinutes).toBe(durationMinutes)
    },
  )

  it('keeps only strictly future starts', async () => {
    await createEventType('team-call', 30)

    now = new Date('2026-06-01T07:00:00.000Z')
    const atTenLocal = await loadAvailability('team-call')
    expect(atTenLocal.body.days[0].slots).toHaveLength(15)
    expect(atTenLocal.body.days[0].slots[0]).toEqual({
      startAt: '2026-06-01T07:30:00.000Z',
      endAt: '2026-06-01T08:00:00.000Z',
    })

    now = new Date('2026-06-01T06:59:59.000Z')
    const justBeforeTenLocal = await loadAvailability('team-call')
    expect(justBeforeTenLocal.body.days[0].slots).toHaveLength(16)
    expect(justBeforeTenLocal.body.days[0].slots[0]?.startAt).toBe('2026-06-01T07:00:00.000Z')
  })

  it('excludes occupied intervals for every event type and allows adjacent starts', async () => {
    await createEventType('team-call', 30)
    await createEventType('quick-call', 15)
    await createEventType('long-call', 60)
    await createBooking('long-call', '2026-06-01T07:00:00.000Z', '2026-06-01T08:00:00.000Z')

    const forTeamCall = await loadAvailability('team-call')
    const teamCallStarts = forTeamCall.body.days[0].slots.map((slot) => slot.startAt)
    expect(teamCallStarts).not.toContain('2026-06-01T07:00:00.000Z')
    expect(teamCallStarts).not.toContain('2026-06-01T07:30:00.000Z')
    expect(teamCallStarts).toContain('2026-06-01T08:00:00.000Z')

    const forQuickCall = await loadAvailability('quick-call')
    const quickCallStarts = forQuickCall.body.days[0].slots.map((slot) => slot.startAt)
    expect(quickCallStarts).not.toContain('2026-06-01T07:00:00.000Z')
    expect(quickCallStarts).not.toContain('2026-06-01T07:30:00.000Z')
    expect(quickCallStarts).toContain('2026-06-01T08:00:00.000Z')
  })

  it('excludes the local date after the 14-day window', async () => {
    await createEventType('team-call', 30)

    const { body } = await loadAvailability('team-call')

    expect(body.days.map((day) => day.date)).not.toContain('2026-06-15')
    expect(body.days.at(-1)?.date).toBe('2026-06-14')
  })

  it('returns EVENT_TYPE_NOT_FOUND for an unknown or malformed event type id', async () => {
    for (const id of ['missing-event', 'Bad_Id']) {
      const { response, body } = await loadAvailability(id)

      expect(response.status).toBe(404)
      expect(body.error).toEqual({
        code: 'EVENT_TYPE_NOT_FOUND',
        message: 'Тип мероприятия не найден.',
      })
    }
  })

  it('stores the monday to friday schedule in postgres', async () => {
    const result = await pool.query<{
      weekday: number
      start_local: string
      end_local: string
    }>('SELECT weekday, start_local::text, end_local::text FROM weekly_schedule ORDER BY weekday')

    expect(result.rows).toEqual(
      [1, 2, 3, 4, 5].map((weekday) => ({
        weekday,
        start_local: '10:00:00',
        end_local: '18:00:00',
      })),
    )
  })
})
