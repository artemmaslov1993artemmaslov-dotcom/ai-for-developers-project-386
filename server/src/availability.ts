import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import { eventTypeNotFound } from './apiErrors.ts'
import { toEventType } from './eventTypes.ts'
import type { EventTypeRow } from './eventTypes.ts'

const GRID_MINUTES = 30
const WINDOW_DAYS = 14

type LocalDate = {
  year: number
  month: number
  day: number
}

type OwnerEventTypeRow = EventTypeRow & {
  owner_id: number
  display_name: string
  time_zone: string
}

type ScheduleRow = {
  weekday: number
  start_local: string
  end_local: string
}

type BookingRow = {
  start_at: Date
  end_at: Date
}

type LocalTimeParts = LocalDate & {
  hour: number
  minute: number
  second: number
}

function localTimeParts(date: Date, timeZone: string): LocalTimeParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const parts = formatter.formatToParts(date)
  const values = new Map(parts.map((part) => [part.type, part.value]))

  return {
    year: Number(values.get('year')),
    month: Number(values.get('month')),
    day: Number(values.get('day')),
    hour: Number(values.get('hour')),
    minute: Number(values.get('minute')),
    second: Number(values.get('second')),
  }
}

function timeZoneOffsetMilliseconds(date: Date, timeZone: string) {
  const parts = localTimeParts(date, timeZone)
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  )

  return asUtc - Math.floor(date.getTime() / 1000) * 1000
}

function zonedTimeToUtc(date: LocalDate, hour: number, minute: number, timeZone: string) {
  const utcGuess = Date.UTC(date.year, date.month - 1, date.day, hour, minute)
  const firstGuess = utcGuess - timeZoneOffsetMilliseconds(new Date(utcGuess), timeZone)
  const adjusted = utcGuess - timeZoneOffsetMilliseconds(new Date(firstGuess), timeZone)

  return new Date(adjusted)
}

function localDate(date: Date, timeZone: string): LocalDate {
  const { year, month, day } = localTimeParts(date, timeZone)
  return { year, month, day }
}

function addDays(date: LocalDate, days: number): LocalDate {
  const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day + days))
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  }
}

function isoWeekday(date: LocalDate) {
  const weekday = new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay()
  return weekday === 0 ? 7 : weekday
}

function formatLocalDate(date: LocalDate) {
  const month = String(date.month).padStart(2, '0')
  const day = String(date.day).padStart(2, '0')
  return `${date.year}-${month}-${day}`
}

function parseLocalTime(value: string) {
  const [hour, minute] = value.split(':').map(Number)
  return { hour, minute }
}

export function registerAvailabilityRoutes(app: FastifyInstance, pool: Pool, clock: () => Date) {
  app.get<{ Params: { eventTypeId: string } }>(
    '/api/event-types/:eventTypeId/availability',
    async (request, reply) => {
      const eventTypeResult = await pool.query<OwnerEventTypeRow>(
        `
          SELECT
            e.id,
            e.owner_id,
            e.title,
            e.description,
            e.duration_minutes,
            e.created_at,
            o.display_name,
            o.time_zone
          FROM event_types e
          JOIN owner_profile o ON o.id = e.owner_id
          WHERE e.id = $1
        `,
        [request.params.eventTypeId],
      )
      const eventType = eventTypeResult.rows[0]

      if (!eventType) {
        return reply.status(404).send(eventTypeNotFound())
      }

      const scheduleResult = await pool.query<ScheduleRow>(
        `
          SELECT weekday, start_local::text AS start_local, end_local::text AS end_local
          FROM weekly_schedule
          WHERE owner_id = $1
        `,
        [eventType.owner_id],
      )
      const scheduleByWeekday = new Map(scheduleResult.rows.map((row) => [row.weekday, row]))

      const now = clock()
      const timeZone = eventType.time_zone
      const today = localDate(now, timeZone)
      const windowStart = zonedTimeToUtc(today, 0, 0, timeZone)
      const windowEnd = zonedTimeToUtc(addDays(today, WINDOW_DAYS), 0, 0, timeZone)

      const bookingsResult = await pool.query<BookingRow>(
        `
          SELECT start_at, end_at
          FROM bookings
          WHERE owner_id = $1 AND start_at < $2 AND end_at > $3
        `,
        [eventType.owner_id, windowEnd.toISOString(), windowStart.toISOString()],
      )
      const bookings = bookingsResult.rows
      const durationMilliseconds = eventType.duration_minutes * 60_000
      const days = []

      for (let offset = 0; offset < WINDOW_DAYS; offset += 1) {
        const date = addDays(today, offset)
        const schedule = scheduleByWeekday.get(isoWeekday(date))
        const slots = []

        if (schedule) {
          const start = parseLocalTime(schedule.start_local)
          const end = parseLocalTime(schedule.end_local)
          const workStart = zonedTimeToUtc(date, start.hour, start.minute, timeZone).getTime()
          const workEnd = zonedTimeToUtc(date, end.hour, end.minute, timeZone).getTime()

          for (
            let startAt = workStart;
            startAt + durationMilliseconds <= workEnd;
            startAt += GRID_MINUTES * 60_000
          ) {
            const endAt = startAt + durationMilliseconds
            const overlapsBooking = bookings.some(
              (booking) => booking.start_at.getTime() < endAt && startAt < booking.end_at.getTime(),
            )

            if (
              startAt > now.getTime() &&
              startAt >= windowStart.getTime() &&
              endAt <= windowEnd.getTime() &&
              !overlapsBooking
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

      return {
        eventType: toEventType(eventType),
        owner: { displayName: eventType.display_name, timeZone },
        days,
      }
    },
  )
}
