import type { FastifyInstance } from 'fastify'
import {
  eventTypeNotFound,
  slotNotBookable,
  slotUnavailable,
  validationError,
} from './apiErrors.ts'
import { computeAvailabilityWindow } from './availability.ts'
import { toEventType } from './eventTypes.ts'
import type { EventTypeRow } from './eventTypes.ts'
import {
  SlotUnavailableError,
  type BookingRow,
  type CalendarRepository,
  type UpcomingBookingRow,
} from './repository.ts'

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

export function registerBookingRoutes(
  app: FastifyInstance,
  repository: CalendarRepository,
  clock: () => Date,
) {
  app.get('/api/bookings/upcoming', async () => {
    const items = await repository.listUpcomingBookings(clock())

    return { items: items.map(toUpcomingBooking) }
  })

  app.post<{ Body: unknown }>('/api/bookings', async (request, reply) => {
    const validation = validateBooking(request.body)

    if (!validation.ok) {
      return reply.status(400).send(validationError(validation.fields))
    }

    const { eventTypeId, startAt, guestName, guestEmail, guestComment } = validation.data

    const eventType = await repository.findOwnerEventType(eventTypeId)

    if (!eventType) {
      return reply.status(404).send(eventTypeNotFound())
    }

    const schedule = await repository.listWeeklySchedule(eventType.owner_id)

    const now = clock()
    const { days } = computeAvailabilityWindow({
      now,
      timeZone: eventType.time_zone,
      schedule,
      durationMinutes: eventType.duration_minutes,
    })
    const slot = days
      .flatMap((day) => day.slots)
      .find((candidate) => new Date(candidate.startAt).getTime() === startAt.getTime())

    if (!slot) {
      return reply.status(422).send(slotNotBookable())
    }

    try {
      const booking = await repository.createBooking({
        ownerId: eventType.owner_id,
        eventTypeId: eventType.id,
        startAt: new Date(slot.startAt),
        endAt: new Date(slot.endAt),
        guestName,
        guestEmail,
        guestComment: guestComment ?? null,
        createdAt: now,
      })

      return reply.status(201).send(toBooking(booking, eventType))
    } catch (error) {
      if (error instanceof SlotUnavailableError) {
        return reply.status(409).send(slotUnavailable())
      }

      throw error
    }
  })
}
