import { randomUUID } from 'node:crypto'
import type { EventTypeRow } from './eventTypes.ts'
import {
  EventTypeIdTakenError,
  SlotUnavailableError,
  type BookingIntervalRow,
  type BookingRow,
  type CalendarRepository,
  type NewBooking,
  type NewEventType,
  type OwnerEventTypeRow,
  type ScheduleRow,
  type UpcomingBookingRow,
} from './repository.ts'

const OWNER_ID = 1
const OWNER_DISPLAY_NAME = 'Владелец календаря'
const OWNER_TIME_ZONE = 'Europe/Moscow'

type StoredBooking = BookingRow & {
  owner_id: number
  event_type_id: string
}

function copyInterval(row: BookingIntervalRow): BookingIntervalRow {
  return { start_at: new Date(row.start_at), end_at: new Date(row.end_at) }
}

function copyEventType(row: EventTypeRow): EventTypeRow {
  return { ...row, created_at: new Date(row.created_at) }
}

export class InMemoryRepository implements CalendarRepository {
  private readonly eventTypes: OwnerEventTypeRow[] = []
  private readonly bookings: StoredBooking[] = []
  private readonly schedule: ScheduleRow[] = [1, 2, 3, 4, 5].map((weekday) => ({
    weekday,
    start_local: '10:00:00',
    end_local: '18:00:00',
  }))

  async listEventTypes(): Promise<EventTypeRow[]> {
    return [...this.eventTypes]
      .sort(
        (left, right) =>
          left.created_at.getTime() - right.created_at.getTime() || left.id.localeCompare(right.id),
      )
      .map(copyEventType)
  }

  async createEventType(input: NewEventType): Promise<EventTypeRow> {
    if (this.eventTypes.some((eventType) => eventType.id === input.id)) {
      throw new EventTypeIdTakenError()
    }

    const eventType: OwnerEventTypeRow = {
      id: input.id,
      owner_id: input.ownerId,
      title: input.title,
      description: input.description,
      duration_minutes: input.durationMinutes,
      created_at: new Date(input.createdAt),
      display_name: OWNER_DISPLAY_NAME,
      time_zone: OWNER_TIME_ZONE,
    }

    this.eventTypes.push(eventType)

    return copyEventType(eventType)
  }

  async findOwnerEventType(eventTypeId: string): Promise<OwnerEventTypeRow | undefined> {
    const eventType = this.eventTypes.find((candidate) => candidate.id === eventTypeId)

    return eventType
      ? {
          ...copyEventType(eventType),
          owner_id: OWNER_ID,
          display_name: OWNER_DISPLAY_NAME,
          time_zone: OWNER_TIME_ZONE,
        }
      : undefined
  }

  async listWeeklySchedule(ownerId: number): Promise<ScheduleRow[]> {
    if (ownerId !== OWNER_ID) {
      return []
    }

    return this.schedule.map((row) => ({ ...row }))
  }

  async listBookingIntervals(ownerId: number, from: Date, to: Date): Promise<BookingIntervalRow[]> {
    return this.bookings
      .filter(
        (booking) =>
          booking.owner_id === ownerId &&
          booking.start_at.getTime() < to.getTime() &&
          booking.end_at.getTime() > from.getTime(),
      )
      .map(copyInterval)
  }

  async createBooking(input: NewBooking): Promise<BookingRow> {
    const overlap = this.bookings.some(
      (booking) =>
        booking.owner_id === input.ownerId &&
        booking.start_at.getTime() < input.endAt.getTime() &&
        input.startAt.getTime() < booking.end_at.getTime(),
    )

    if (overlap) {
      throw new SlotUnavailableError()
    }

    const booking: StoredBooking = {
      id: randomUUID(),
      owner_id: input.ownerId,
      event_type_id: input.eventTypeId,
      start_at: new Date(input.startAt),
      end_at: new Date(input.endAt),
      guest_name: input.guestName,
      guest_email: input.guestEmail,
      guest_comment: input.guestComment,
      created_at: new Date(input.createdAt),
    }

    this.bookings.push(booking)

    return {
      id: booking.id,
      start_at: new Date(booking.start_at),
      end_at: new Date(booking.end_at),
      guest_name: booking.guest_name,
      guest_email: booking.guest_email,
      guest_comment: booking.guest_comment,
      created_at: new Date(booking.created_at),
    }
  }

  async listUpcomingBookings(now: Date): Promise<UpcomingBookingRow[]> {
    const upcoming: UpcomingBookingRow[] = []

    for (const booking of this.bookings) {
      if (booking.end_at.getTime() <= now.getTime()) {
        continue
      }

      const eventType = this.eventTypes.find(
        (candidate) =>
          candidate.id === booking.event_type_id && candidate.owner_id === booking.owner_id,
      )

      if (!eventType) {
        continue
      }

      upcoming.push({
        id: booking.id,
        start_at: new Date(booking.start_at),
        end_at: new Date(booking.end_at),
        guest_name: booking.guest_name,
        guest_email: booking.guest_email,
        guest_comment: booking.guest_comment,
        created_at: new Date(booking.created_at),
        event_type_id: eventType.id,
        event_type_title: eventType.title,
        event_type_description: eventType.description,
        event_type_duration_minutes: eventType.duration_minutes,
        event_type_created_at: new Date(eventType.created_at),
      })
    }

    return upcoming.sort(
      (left, right) =>
        left.start_at.getTime() - right.start_at.getTime() || left.id.localeCompare(right.id),
    )
  }

  async close(): Promise<void> {}
}
