import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import {
  eventTypeNotFound,
  slotNotBookable,
  slotUnavailable,
  validationError,
} from './apiErrors.ts'
import { computeAvailabilityWindow } from './availability.ts'
import type { ScheduleRow } from './availability.ts'
import { hasSqlState } from './databaseErrors.ts'
import { toEventType } from './eventTypes.ts'
import type { EventTypeRow } from './eventTypes.ts'

type BookingInput = {
  eventTypeId: string
  startAt: Date
  guestName: string
  guestEmail: string
  guestComment?: string
}

type ValidationResult =
  | { ok: true; data: BookingInput }
  | { ok: false; fields: Record<string, string> }

type OwnerEventTypeRow = EventTypeRow & {
  owner_id: number
  time_zone: string
}

type BookingRow = {
  id: string
  start_at: Date
  end_at: Date
  guest_name: string
  guest_email: string
  guest_comment: string | null
  created_at: Date
}

type UpcomingBookingRow = BookingRow & {
  event_type_id: string
  event_type_title: string
  event_type_description: string | null
  event_type_duration_minutes: number
  event_type_created_at: Date
}

const EVENT_TYPE_ID_PATTERN = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/
const TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validateBooking(body: unknown): ValidationResult {
  if (!isObject(body)) {
    return { ok: false, fields: { body: 'Ожидался объект JSON.' } }
  }

  const fields: Record<string, string> = {}
  const eventTypeId = body.eventTypeId
  const startAt = body.startAt
  const guestName = body.guestName
  const guestEmail = body.guestEmail
  const guestComment = body.guestComment

  if (
    typeof eventTypeId !== 'string' ||
    eventTypeId.length < 3 ||
    eventTypeId.length > 50 ||
    !EVENT_TYPE_ID_PATTERN.test(eventTypeId) ||
    eventTypeId === 'new'
  ) {
    fields.eventTypeId = 'Некорректный идентификатор Типа мероприятия.'
  }

  if (
    typeof startAt !== 'string' ||
    !TIMESTAMP_PATTERN.test(startAt) ||
    Number.isNaN(new Date(startAt).getTime())
  ) {
    fields.startAt = 'Укажите момент начала в формате RFC 3339 с часовым поясом.'
  }

  if (
    typeof guestName !== 'string' ||
    guestName.trim().length < 1 ||
    guestName.trim().length > 100
  ) {
    fields.guestName = 'Имя должно содержать от 1 до 100 символов.'
  }

  if (
    typeof guestEmail !== 'string' ||
    guestEmail.trim().length > 254 ||
    !EMAIL_PATTERN.test(guestEmail.trim())
  ) {
    fields.guestEmail = 'Укажите корректный email.'
  }

  if (
    guestComment !== undefined &&
    (typeof guestComment !== 'string' || guestComment.trim().length > 1000)
  ) {
    fields.guestComment = 'Комментарий должен содержать не более 1000 символов.'
  }

  if (Object.keys(fields).length > 0) {
    return { ok: false, fields }
  }

  return {
    ok: true,
    data: {
      eventTypeId: eventTypeId as string,
      startAt: new Date(startAt as string),
      guestName: (guestName as string).trim(),
      guestEmail: (guestEmail as string).trim(),
      guestComment: (guestComment as string | undefined)?.trim() || undefined,
    },
  }
}

function toBooking(row: BookingRow, eventType: EventTypeRow) {
  return {
    id: row.id,
    eventType: toEventType(eventType),
    startAt: row.start_at.toISOString(),
    endAt: row.end_at.toISOString(),
    guestName: row.guest_name,
    guestEmail: row.guest_email,
    ...(row.guest_comment === null ? {} : { guestComment: row.guest_comment }),
    createdAt: row.created_at.toISOString(),
  }
}

function toUpcomingBooking(row: UpcomingBookingRow) {
  return toBooking(row, {
    id: row.event_type_id,
    title: row.event_type_title,
    description: row.event_type_description,
    duration_minutes: row.event_type_duration_minutes,
    created_at: row.event_type_created_at,
  })
}

export function registerBookingRoutes(app: FastifyInstance, pool: Pool, clock: () => Date) {
  app.get('/api/bookings/upcoming', async () => {
    const result = await pool.query<UpcomingBookingRow>(
      `
        SELECT
          b.id,
          b.start_at,
          b.end_at,
          b.guest_name,
          b.guest_email,
          b.guest_comment,
          b.created_at,
          e.id AS event_type_id,
          e.title AS event_type_title,
          e.description AS event_type_description,
          e.duration_minutes AS event_type_duration_minutes,
          e.created_at AS event_type_created_at
        FROM bookings b
        JOIN event_types e ON e.id = b.event_type_id AND e.owner_id = b.owner_id
        WHERE b.end_at > $1
        ORDER BY b.start_at, b.id
      `,
      [clock().toISOString()],
    )

    return { items: result.rows.map(toUpcomingBooking) }
  })

  app.post<{ Body: unknown }>('/api/bookings', async (request, reply) => {
    const validation = validateBooking(request.body)

    if (!validation.ok) {
      return reply.status(400).send(validationError(validation.fields))
    }

    const { eventTypeId, startAt, guestName, guestEmail, guestComment } = validation.data

    const eventTypeResult = await pool.query<OwnerEventTypeRow>(
      `
        SELECT
          e.id,
          e.owner_id,
          e.title,
          e.description,
          e.duration_minutes,
          e.created_at,
          o.time_zone
        FROM event_types e
        JOIN owner_profile o ON o.id = e.owner_id
        WHERE e.id = $1
      `,
      [eventTypeId],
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

    const now = clock()
    const { days } = computeAvailabilityWindow({
      now,
      timeZone: eventType.time_zone,
      schedule: scheduleResult.rows,
      durationMinutes: eventType.duration_minutes,
    })
    const slot = days
      .flatMap((day) => day.slots)
      .find((candidate) => new Date(candidate.startAt).getTime() === startAt.getTime())

    if (!slot) {
      return reply.status(422).send(slotNotBookable())
    }

    try {
      const result = await pool.query<BookingRow>(
        `
          INSERT INTO bookings
            (owner_id, event_type_id, start_at, end_at, guest_name, guest_email, guest_comment, created_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          RETURNING id, start_at, end_at, guest_name, guest_email, guest_comment, created_at
        `,
        [
          eventType.owner_id,
          eventType.id,
          slot.startAt,
          slot.endAt,
          guestName,
          guestEmail,
          guestComment ?? null,
          now.toISOString(),
        ],
      )

      return reply.status(201).send(toBooking(result.rows[0], eventType))
    } catch (error) {
      if (hasSqlState(error, '23P01')) {
        return reply.status(409).send(slotUnavailable())
      }

      throw error
    }
  })
}
