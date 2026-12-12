import "@typespec/http";

using Http;

@service(#{ title: "Call Calendar API" })
@server("http://localhost:3000", "Local development server")
namespace CallCalendar;

model Health {
  status: string;
}

model EventType {
  id: string;
  title: string;
  description?: string;
  durationMinutes: int32;
  createdAt: utcDateTime;
}

model CreateEventTypeRequest {
  @doc("UUID Типа мероприятия; генерируется клиентом.")
  id: string;
  title: string;
  description?: string;
  durationMinutes: int32;
}

model EventTypeCatalog {
  items: EventType[];
}

model Owner {
  displayName: string;
  timeZone: string;
}

model AvailabilitySlot {
  startAt: utcDateTime;
  endAt: utcDateTime;
}

model AvailabilityDay {
  date: plainDate;
  slots: AvailabilitySlot[];
}

model EventTypeAvailability {
  eventType: EventType;
  owner: Owner;
  days: AvailabilityDay[];
}

model Booking {
  id: string;
  eventType: EventType;
  startAt: utcDateTime;
  endAt: utcDateTime;
  guestName: string;
  guestEmail: string;
  guestComment?: string;
  createdAt: utcDateTime;
}

model BookingList {
  items: Booking[];
}

model CreateBookingRequest {
  eventTypeId: string;
  startAt: utcDateTime;
  guestName: string;
  guestEmail: string;
  guestComment?: string;
}

model ApiError {
  code: string;
  message: string;
  fields?: Record<string>;
}

model ErrorResponse {
  error: ApiError;
}

model ValidationErrorResponse {
  @statusCode statusCode: 400;
  @body body: ErrorResponse;
}

model EventTypeIdTakenResponse {
  @statusCode statusCode: 409;
  @body body: ErrorResponse;
}

model EventTypeNotFoundResponse {
  @statusCode statusCode: 404;
  @body body: ErrorResponse;
}

model SlotUnavailableResponse {
  @statusCode statusCode: 409;
  @body body: ErrorResponse;
}

model SlotNotBookableResponse {
  @statusCode statusCode: 422;
  @body body: ErrorResponse;
}

model InternalErrorResponse {
  @statusCode statusCode: 500;
  @body body: ErrorResponse;
}

@route("/api/health")
@get
op health(): Health;

@route("/api/event-types")
@get
op listEventTypes(): EventTypeCatalog | InternalErrorResponse;

@doc("""
Возвращает 14 календарных дней в часовом поясе Владельца календаря (Europe/Moscow),
начиная с сегодняшней даты. Слоты предлагаются по будням с 10:00 до 18:00 на сетке
стартов каждые 30 минут; длительность слота равна durationMinutes Типа мероприятия.
""")
@route("/api/event-types/{eventTypeId}/availability")
@get
op getEventTypeAvailability(@path eventTypeId: string):
  | EventTypeAvailability
  | EventTypeNotFoundResponse
  | InternalErrorResponse;

@route("/api/event-types")
@post
op createEventType(@body body: CreateEventTypeRequest): {
  @statusCode statusCode: 201;
  @body body: EventType;
} | ValidationErrorResponse | EventTypeIdTakenResponse | InternalErrorResponse;

@route("/api/bookings/upcoming")
@get
op listUpcomingBookings(): BookingList | InternalErrorResponse;

@route("/api/bookings")
@post
op createBooking(@body body: CreateBookingRequest): {
  @statusCode statusCode: 201;
  @body body: Booking;
} | ValidationErrorResponse
  | EventTypeNotFoundResponse
  | SlotUnavailableResponse
  | SlotNotBookableResponse
  | InternalErrorResponse;
