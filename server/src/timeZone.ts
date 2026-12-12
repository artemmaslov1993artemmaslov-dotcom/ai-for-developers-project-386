export type LocalDate = {
  year: number
  month: number
  day: number
}

export type LocalTimeParts = LocalDate & {
  hour: number
  minute: number
  second: number
}

export function localTimeParts(date: Date, timeZone: string): LocalTimeParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const parts = formatter.formatToParts(date)
  const values = new Map(parts.map((part) => [part.type, part.value]))

  return {
    year: Number(values.get('year')),
    month: Number(values.get('month')),
    day: Number(values.get('day')),
    hour: Number(values.get('hour')),
    minute: Number(values.get('minute')),
    second: Number(values.get('second')),
  }
}

function timeZoneOffsetMilliseconds(date: Date, timeZone: string) {
  const parts = localTimeParts(date, timeZone)
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  )

  return asUtc - Math.floor(date.getTime() / 1000) * 1000
}

export function zonedTimeToUtc(date: LocalDate, hour: number, minute: number, timeZone: string) {
  const utcGuess = Date.UTC(date.year, date.month - 1, date.day, hour, minute)
  const firstGuess = utcGuess - timeZoneOffsetMilliseconds(new Date(utcGuess), timeZone)
  const adjusted = utcGuess - timeZoneOffsetMilliseconds(new Date(firstGuess), timeZone)

  return new Date(adjusted)
}

export function localDate(date: Date, timeZone: string): LocalDate {
  const { year, month, day } = localTimeParts(date, timeZone)
  return { year, month, day }
}

export function addDays(date: LocalDate, days: number): LocalDate {
  const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day + days))
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  }
}

export function isoWeekday(date: LocalDate) {
  const weekday = new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay()
  return weekday === 0 ? 7 : weekday
}

export function formatLocalDate(date: LocalDate) {
  const month = String(date.month).padStart(2, '0')
  const day = String(date.day).padStart(2, '0')
  return `${date.year}-${month}-${day}`
}

export function parseLocalTime(value: string) {
  const [hour, minute] = value.split(':').map(Number)
  return { hour, minute }
}
