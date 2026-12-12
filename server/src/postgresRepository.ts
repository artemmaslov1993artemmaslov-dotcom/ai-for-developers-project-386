import type { Pool } from 'pg'
import { hasSqlState } from './databaseErrors.ts'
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

export class PostgresRepository implements CalendarRepository {
  private readonly pool: Pool

  constructor(pool: Pool) {
    this.pool = pool
  }

  async listEventTypes(): Promise<EventTypeRow[]> {
    const result = await this.pool.query<EventTypeRow>(`
      SELECT id, title, description, duration_minutes, created_at
      FROM event_types
      ORDER BY created_at, id
    `)

    return result.rows
  }

  async createEventType(input: NewEventType): Promise<EventTypeRow> {
    try {
      const result = await this.pool.query<EventTypeRow>(
        `
          INSERT INTO event_types (id, owner_id, title, description, duration_minutes, created_at)
          VALUES ($1, $2, $3, $4, $5, $6)
          RETURNING id, title, description, duration_minutes, created_at
        `,
        [
          input.id,
          input.ownerId,
          input.title,
          input.description,
          input.durationMinutes,
          input.createdAt.toISOString(),
        ],
      )

      return result.rows[0]
    } catch (error) {
      if (hasSqlState(error, '23505')) {
        throw new EventTypeIdTakenError()
      }

      throw error
    }
  }

  async findOwnerEventType(eventTypeId: string): Promise<OwnerEventTypeRow | undefined> {
    const result = await this.pool.query<OwnerEventTypeRow>(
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
      [eventTypeId],
    )

    return result.rows[0]
  }

  async listWeeklySchedule(ownerId: number): Promise<ScheduleRow[]> {
    const result = await this.pool.query<ScheduleRow>(
      `
        SELECT weekday, start_local::text AS start_local, end_local::text AS end_local
        FROM weekly_schedule
        WHERE owner_id = $1
      `,
      [ownerId],
    )

    return result.rows
  }

  async listBookingIntervals(ownerId: number, from: Date, to: Date): Promise<BookingIntervalRow[]> {
    const result = await this.pool.query<BookingIntervalRow>(
      `
        SELECT start_at, end_at
        FROM bookings
        WHERE owner_id = $1 AND start_at < $2 AND end_at > $3
      `,
      [ownerId, to.toISOString(), from.toISOString()],
    )

    return result.rows
  }

  async createBooking(input: NewBooking): Promise<BookingRow> {
    try {
      const result = await this.pool.query<BookingRow>(
        `
          INSERT INTO bookings
            (owner_id, event_type_id, start_at, end_at, guest_name, guest_email, guest_comment, created_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          RETURNING id, start_at, end_at, guest_name, guest_email, guest_comment, created_at
        `,
        [
          input.ownerId,
          input.eventTypeId,
          input.startAt.toISOString(),
          input.endAt.toISOString(),
          input.guestName,
          input.guestEmail,
          input.guestComment,
          input.createdAt.toISOString(),
        ],
      )

      return result.rows[0]
    } catch (error) {
      if (hasSqlState(error, '23P01')) {
        throw new SlotUnavailableError()
      }

      throw error
    }
  }

  async listUpcomingBookings(now: Date): Promise<UpcomingBookingRow[]> {
    const result = await this.pool.query<UpcomingBookingRow>(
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
      [now.toISOString()],
    )

    return result.rows
  }

  async close(): Promise<void> {
    await this.pool.end()
  }
}
