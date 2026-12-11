import { createEventType, listEventTypes } from '@calendar/api'
import type { CreateEventTypeRequest } from '@calendar/api'

export function saveEventType(body: CreateEventTypeRequest) {
  return createEventType({ baseUrl: window.location.origin, body })
}

export function loadEventTypes() {
  return listEventTypes({ baseUrl: window.location.origin })
}
