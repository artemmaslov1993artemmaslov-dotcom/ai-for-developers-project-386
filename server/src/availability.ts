import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import { eventTypeNotFound } from './apiErrors.ts'
import {
  loadOwnerEventType,
  loadWeeklySchedule,
  type BookingIntervalRow,
  type ScheduleRow,
} from './calendarContext.ts'
import { toEventType } from './eventTypes.ts'
import {
  addDays,
  formatLocalDate,
  isoWeekday,
  localDate,
  parseLocalTime,
  zonedTimeToUtc,
} from './timeZone.ts'

const GRID_MINUTES = 30
const WINDOW_DAYS = 14

export type AvailabilitySlot = {
  startAt: string
  endAt: string
}

export type AvailabilityDay = {
  date: string
  slots: AvailabilitySlot[]
}

type AvailabilityWindowOptions = {
  now: Date
  timeZone: string
  schedule: ScheduleRow[]
  durationMinutes: number
}

export function computeAvailabilityWindow({
  now,
  timeZone,
  schedule,
  durationMinutes,
}: AvailabilityWindowOptions) {
  const scheduleByWeekday = new Map(schedule.map((row) => [row.weekday, row]))
  const today = localDate(now, timeZone)
  const windowStart = zonedTimeToUtc(today, 0, 0, timeZone)
  const windowEnd = zonedTimeToUtc(addDays(today, WINDOW_DAYS), 0, 0, timeZone)
  const durationMilliseconds = durationMinutes * 60_000
  const days: AvailabilityDay[] = []

  for (let offset = 0; offset < WINDOW_DAYS; offset += 1) {
    const date = addDays(today, offset)
    const workday = scheduleByWeekday.get(isoWeekday(date))
    const slots: AvailabilitySlot[] = []

    if (workday) {
      const start = parseLocalTime(workday.start_local)
      const end = parseLocalTime(workday.end_local)
      const workStart = zonedTimeToUtc(date, start.hour, start.minute, timeZone).getTime()
      const workEnd = zonedTimeToUtc(date, end.hour, end.minute, timeZone).getTime()

      for (
        let startAt = workStart;
        startAt + durationMilliseconds <= workEnd;
        startAt += GRID_MINUTES * 60_000
      ) {
        const endAt = startAt + durationMilliseconds

        if (
          startAt > now.getTime() &&
          startAt >= windowStart.getTime() &&
          endAt <= windowEnd.getTime()
        ) {
          slots.push({
            startAt: new Date(startAt).toISOString(),
            endAt: new Date(endAt).toISOString(),
          })
        }
      }
    }

    days.push({ date: formatLocalDate(date), slots })
  }

  return { windowStart, windowEnd, days }
}

export function overlaps(existing: { start_at: Date; end_at: Date }, slot: AvailabilitySlot) {
  const startAt = new Date(slot.startAt).getTime()
  const endAt = new Date(slot.endAt).getTime()

  return existing.start_at.getTime() < endAt && startAt < existing.end_at.getTime()
}

export function registerAvailabilityRoutes(app: FastifyInstance, pool: Pool, clock: () => Date) {
  app.get<{ Params: { eventTypeId: string } }>(
    '/api/event-types/:eventTypeId/availability',
    async (request, reply) => {
      const eventType = await loadOwnerEventType(pool, request.params.eventTypeId)

      if (!eventType) {
        return reply.status(404).send(eventTypeNotFound())
      }

      const schedule = await loadWeeklySchedule(pool, eventType.owner_id)

      const now = clock()
      const timeZone = eventType.time_zone
      const { windowStart, windowEnd, days } = computeAvailabilityWindow({
        now,
        timeZone,
        schedule,
        durationMinutes: eventType.duration_minutes,
      })

      const bookingsResult = await pool.query<BookingIntervalRow>(
        `
          SELECT start_at, end_at
          FROM bookings
          WHERE owner_id = $1 AND start_at < $2 AND end_at > $3
        `,
        [eventType.owner_id, windowEnd.toISOString(), windowStart.toISOString()],
      )
      const bookings = bookingsResult.rows

      return {
        eventType: toEventType(eventType),
        owner: { displayName: eventType.display_name, timeZone },
        days: days.map((day) => ({
          date: day.date,
          slots: day.slots.filter((slot) => !bookings.some((booking) => overlaps(booking, slot))),
        })),
      }
    },
  )
}
