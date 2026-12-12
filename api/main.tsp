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
  id: string;
  title: string;
  description?: string;
  durationMinutes: int32;
}

model EventTypeCatalog {
  items: EventType[];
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

@route("/api/event-types")
@post
op createEventType(@body body: CreateEventTypeRequest): {
  @statusCode statusCode: 201;
  @body body: EventType;
} | ValidationErrorResponse | EventTypeIdTakenResponse | InternalErrorResponse;
