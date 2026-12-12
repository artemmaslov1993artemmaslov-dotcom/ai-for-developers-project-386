import type { Pool } from 'pg'
import type { EventTypeRow } from './eventTypes.ts'

export type OwnerEventTypeRow = EventTypeRow & {
  owner_id: number
  display_name: string
  time_zone: string
}

export type ScheduleRow = {
  weekday: number
  start_local: string
  end_local: string
}

export type BookingIntervalRow = {
  start_at: Date
  end_at: Date
}

export type BookingRow = BookingIntervalRow & {
  id: string
  guest_name: string
  guest_email: string
  guest_comment: string | null
  created_at: Date
}

export async function loadOwnerEventType(pool: Pool, eventTypeId: string) {
  const result = await pool.query<OwnerEventTypeRow>(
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

export async function loadWeeklySchedule(pool: Pool, ownerId: number) {
  const result = await pool.query<ScheduleRow>(
    `
      SELECT weekday, start_local::text AS start_local, end_local::text AS end_local
      FROM weekly_schedule
      WHERE owner_id = $1
    `,
    [ownerId],
  )

  return result.rows
}
