import {
  createBooking,
  createEventType,
  getEventTypeAvailability,
  listEventTypes,
  listUpcomingBookings,
} from '@calendar/api'
import type { CreateBookingRequest, CreateEventTypeRequest } from '@calendar/api'

export function saveEventType(body: CreateEventTypeRequest) {
  return createEventType({ baseUrl: window.location.origin, body })
}

export function saveBooking(body: CreateBookingRequest) {
  return createBooking({ baseUrl: window.location.origin, body })
}

export function loadEventTypes() {
  return listEventTypes({ baseUrl: window.location.origin })
}

export function loadUpcomingBookings() {
  return listUpcomingBookings({ baseUrl: window.location.origin })
}

export function loadEventTypeAvailability(eventTypeId: string) {
  return getEventTypeAvailability({
    baseUrl: window.location.origin,
    path: { eventTypeId },
  })
}
