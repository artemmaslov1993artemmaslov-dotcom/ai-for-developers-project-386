import "@typespec/http";

using Http;

@service(#{ title: "Call Calendar API" })
@server("http://localhost:3000", "Local development server")
namespace CallCalendar;

model Health {
  status: string;
}

@route("/api/health")
@get
op health(): Health;
