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

export type UpcomingBookingRow = BookingRow & {
  event_type_id: string
  event_type_title: string
  event_type_description: string | null
  event_type_duration_minutes: number
  event_type_created_at: Date
}

export type NewEventType = {
  id: string
  ownerId: number
  title: string
  description: string | null
  durationMinutes: number
  createdAt: Date
}

export type NewBooking = {
  ownerId: number
  eventTypeId: string
  startAt: Date
  endAt: Date
  guestName: string
  guestEmail: string
  guestComment: string | null
  createdAt: Date
}

export class EventTypeIdTakenError extends Error {
  constructor() {
    super('Event type id is already taken')
    this.name = 'EventTypeIdTakenError'
  }
}

export class SlotUnavailableError extends Error {
  constructor() {
    super('Slot is already booked')
    this.name = 'SlotUnavailableError'
  }
}

export type CalendarRepository = {
  listEventTypes: () => Promise<EventTypeRow[]>
  createEventType: (input: NewEventType) => Promise<EventTypeRow>
  findOwnerEventType: (eventTypeId: string) => Promise<OwnerEventTypeRow | undefined>
  listWeeklySchedule: (ownerId: number) => Promise<ScheduleRow[]>
  listBookingIntervals: (ownerId: number, from: Date, to: Date) => Promise<BookingIntervalRow[]>
  createBooking: (input: NewBooking) => Promise<BookingRow>
  listUpcomingBookings: (now: Date) => Promise<UpcomingBookingRow[]>
  close: () => Promise<void>
}
