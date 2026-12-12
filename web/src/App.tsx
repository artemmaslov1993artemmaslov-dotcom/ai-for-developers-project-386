import {
  Alert,
  Anchor,
  Button,
  Card,
  Center,
  Container,
  Group,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Route, Routes, useParams } from 'react-router-dom'
import type { AvailabilitySlot, Booking, EventType, EventTypeAvailability } from '@calendar/api'
import {
  loadEventTypeAvailability,
  loadEventTypes,
  loadUpcomingBookings,
  saveBooking,
  saveEventType,
} from './api.ts'

const OWNER_TIME_ZONE = 'Europe/Moscow'

const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
  weekday: 'short',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

const longDateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

function parseLocalDate(date: string) {
  return new Date(`${date}T00:00:00.000Z`)
}

function formatDateLabel(date: string) {
  return dateFormatter.format(parseLocalDate(date))
}

function formatLongDate(date: string) {
  return longDateFormatter.format(parseLocalDate(date))
}

function formatTime(instant: string, timeZone: string) {
  return new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone,
  }).format(new Date(instant))
}

function formatSlot(slot: AvailabilitySlot, timeZone: string) {
  return `${formatTime(slot.startAt, timeZone)}–${formatTime(slot.endAt, timeZone)}`
}

function formatInstantDate(instant: string, timeZone: string) {
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone,
  }).format(new Date(instant))
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/

function validateGuestForm(name: string, email: string, comment: string) {
  const errors: Record<string, string> = {}

  if (name.trim().length < 1 || name.trim().length > 100) {
    errors.guestName = 'Имя должно содержать от 1 до 100 символов.'
  }
  if (email.trim().length > 254 || !EMAIL_PATTERN.test(email.trim())) {
    errors.guestEmail = 'Укажите корректный email.'
  }
  if (comment.trim().length > 1000) {
    errors.guestComment = 'Комментарий должен содержать не более 1000 символов.'
  }

  return errors
}

function HomePage() {
  return (
    <Center mih="100vh">
      <Container size="sm" py="xl">
        <Stack align="center" gap="lg">
          <Title order={1} ta="center">
            Календарь звонков
          </Title>
          <Text size="lg" c="dimmed" ta="center">
            Создавайте Типы мероприятий и делитесь расписанием с Гостями.
          </Text>
          <Button component={Link} to="/events/new" size="lg">
            Создать Тип мероприятия
          </Button>
          <Button component={Link} to="/events" variant="light">
            Выбрать время
          </Button>
        </Stack>
      </Container>
    </Center>
  )
}

function validateEventTypeForm(id: string, title: string, description: string, duration: string) {
  const errors: Record<string, string> = {}
  const durationMinutes = Number(duration)

  if (id.length < 3 || id.length > 50 || !/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(id) || id === 'new') {
    errors.id = 'Используйте 3–50 строчных латинских букв, цифр и дефисов; new зарезервировано.'
  }
  if (title.trim().length < 1 || title.trim().length > 100) {
    errors.title = 'Название должно содержать от 1 до 100 символов.'
  }
  if (description.trim().length > 1000) {
    errors.description = 'Описание должно содержать не более 1000 символов.'
  }
  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes < 15 ||
    durationMinutes > 240 ||
    durationMinutes % 15 !== 0
  ) {
    errors.durationMinutes = 'Длительность должна быть целым числом от 15 до 240, кратным 15.'
  }

  return errors
}

function NewEventPage() {
  const [id, setId] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [duration, setDuration] = useState('')
  const [created, setCreated] = useState<EventType | null>(null)
  const [pending, setPending] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle')

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) {
      return
    }

    const validationErrors = validateEventTypeForm(id, title, description, duration)
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors)
      setFormError(null)
      return
    }

    setPending(true)
    setErrors({})
    setFormError(null)

    try {
      const result = await saveEventType({
        id,
        title: title.trim(),
        description: description.trim() || undefined,
        durationMinutes: Number(duration),
      })

      if (result.data) {
        setCreated(result.data)
        return
      }

      if (result.error && 'error' in result.error) {
        const apiError = result.error.error
        setErrors(apiError.fields ?? {})

        if (apiError.code === 'VALIDATION_ERROR') {
          return
        }
        if (apiError.code === 'EVENT_TYPE_ID_TAKEN') {
          setFormError(apiError.message)
          return
        }
      }

      setFormError('Не удалось создать Тип мероприятия. Попробуйте ещё раз.')
    } catch {
      setFormError('Не удалось создать Тип мероприятия. Попробуйте ещё раз.')
    } finally {
      setPending(false)
    }
  }

  function createAnother() {
    setCreated(null)
    setId('')
    setTitle('')
    setDescription('')
    setDuration('')
    setErrors({})
    setFormError(null)
    setCopyStatus('idle')
  }

  async function copyGuestLink() {
    if (!created) {
      return
    }

    try {
      if (!navigator.clipboard) {
        throw new Error('Clipboard is unavailable')
      }
      await navigator.clipboard.writeText(`${window.location.origin}/events/${created.id}`)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('failed')
    }
  }

  const guestLink = created ? `${window.location.origin}/events/${created.id}` : ''

  return (
    <Container size="sm" py="xl">
      {created ? (
        <Stack>
          <Title order={1}>Тип мероприятия создан</Title>
          <Text>{created.title} сохранён.</Text>
          <Text>Ссылка для Гостей:</Text>
          <Anchor href={guestLink}>{guestLink}</Anchor>
          <Group>
            <Button onClick={copyGuestLink}>Скопировать ссылку</Button>
            <Button variant="light" onClick={createAnother}>
              Создать ещё
            </Button>
            <Button component={Link} to="/bookings" variant="light">
              Перейти к Бронированиям
            </Button>
          </Group>
          {copyStatus === 'copied' && <Text>Ссылка скопирована.</Text>}
          {copyStatus === 'failed' && (
            <Text>Не удалось скопировать ссылку. Скопируйте её вручную.</Text>
          )}
        </Stack>
      ) : (
        <form onSubmit={handleSubmit} noValidate>
          <Stack>
            <Title order={1}>Новый Тип мероприятия</Title>
            {formError && <Alert color="red">{formError}</Alert>}
            <TextInput
              label="Идентификатор"
              error={errors.id}
              value={id}
              onChange={(event) => setId(event.currentTarget.value)}
              required
            />
            <TextInput
              label="Название"
              error={errors.title}
              value={title}
              onChange={(event) => setTitle(event.currentTarget.value)}
              required
            />
            <Textarea
              label="Описание"
              error={errors.description}
              value={description}
              onChange={(event) => setDescription(event.currentTarget.value)}
            />
            <TextInput
              label="Длительность (минуты)"
              error={errors.durationMinutes}
              type="number"
              min={15}
              max={240}
              step={15}
              value={duration}
              onChange={(event) => setDuration(event.currentTarget.value)}
              required
            />
            <Button type="submit" disabled={pending}>
              Создать Тип мероприятия
            </Button>
          </Stack>
        </form>
      )}
    </Container>
  )
}

function EventCatalogPage() {
  const [items, setItems] = useState<EventType[] | null>(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true

    void loadEventTypes()
      .then((result) => {
        if (!active) {
          return
        }
        if (result.data) {
          setItems(result.data.items)
        } else {
          setError(true)
        }
      })
      .catch(() => {
        if (active) {
          setError(true)
        }
      })

    return () => {
      active = false
    }
  }, [attempt])

  function retry() {
    setItems(null)
    setError(false)
    setAttempt((value) => value + 1)
  }

  return (
    <Container size="md" py="xl">
      <Stack>
        <Title order={1}>Типы мероприятий</Title>
        {error ? (
          <>
            <Alert color="red">Не удалось загрузить Типы мероприятий.</Alert>
            <Button onClick={retry}>Повторить</Button>
          </>
        ) : items === null ? (
          <Text role="status">Загрузка Типов мероприятий…</Text>
        ) : items.length === 0 ? (
          <Text>Пока нет Типов мероприятий.</Text>
        ) : (
          items.map((item) => (
            <Card key={item.id} withBorder>
              <Stack gap="xs">
                <Title order={2} size="h3">
                  {item.title}
                </Title>
                {item.description && <Text>{item.description}</Text>}
                <Text>{item.durationMinutes} минут</Text>
                <Button component={Link} to={`/events/${item.id}`} variant="light">
                  Выбрать время
                </Button>
              </Stack>
            </Card>
          ))
        )}
      </Stack>
    </Container>
  )
}

type AvailabilityState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'notFound' }
  | { status: 'ready'; data: EventTypeAvailability }

function GuestEventPage() {
  const { eventTypeId = '' } = useParams()

  return <GuestEventPageContent key={eventTypeId} eventTypeId={eventTypeId} />
}

function GuestEventPageContent({ eventTypeId }: { eventTypeId: string }) {
  const [state, setState] = useState<AvailabilityState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [selectedSlot, setSelectedSlot] = useState<AvailabilitySlot | null>(null)
  const [guestName, setGuestName] = useState('')
  const [guestEmail, setGuestEmail] = useState('')
  const [guestComment, setGuestComment] = useState('')
  const [guestErrors, setGuestErrors] = useState<Record<string, string>>({})
  const [bookingError, setBookingError] = useState<string | null>(null)
  const [booking, setBooking] = useState<Booking | null>(null)
  const [bookingPending, setBookingPending] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshFailed, setRefreshFailed] = useState(false)

  useEffect(() => {
    let active = true

    void loadEventTypeAvailability(eventTypeId)
      .then((result) => {
        if (!active) {
          return
        }
        if (result.data) {
          setState({ status: 'ready', data: result.data })
          return
        }
        if (
          result.error &&
          'error' in result.error &&
          result.error.error.code === 'EVENT_TYPE_NOT_FOUND'
        ) {
          setState({ status: 'notFound' })
          return
        }
        setState({ status: 'error' })
      })
      .catch(() => {
        if (active) {
          setState({ status: 'error' })
        }
      })

    return () => {
      active = false
    }
  }, [eventTypeId, attempt])

  function retry() {
    setState({ status: 'loading' })
    setSelectedDate(null)
    setSelectedSlot(null)
    setAttempt((value) => value + 1)
  }

  async function refreshAvailability() {
    setRefreshing(true)
    setRefreshFailed(false)

    try {
      const result = await loadEventTypeAvailability(eventTypeId)

      if (result.data) {
        setState({ status: 'ready', data: result.data })
        return
      }
      if (
        result.error &&
        'error' in result.error &&
        result.error.error.code === 'EVENT_TYPE_NOT_FOUND'
      ) {
        setState({ status: 'notFound' })
        return
      }
      setRefreshFailed(true)
    } catch {
      setRefreshFailed(true)
    } finally {
      setRefreshing(false)
    }
  }

  async function handleBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (bookingPending || !selectedSlot) {
      return
    }

    const validationErrors = validateGuestForm(guestName, guestEmail, guestComment)
    if (Object.keys(validationErrors).length > 0) {
      setGuestErrors(validationErrors)
      setBookingError(null)
      return
    }

    setBookingPending(true)
    setGuestErrors({})
    setBookingError(null)

    try {
      const result = await saveBooking({
        eventTypeId,
        startAt: selectedSlot.startAt,
        guestName: guestName.trim(),
        guestEmail: guestEmail.trim(),
        guestComment: guestComment.trim() || undefined,
      })

      if (result.data) {
        setBooking(result.data)
        return
      }

      if (result.error && 'error' in result.error) {
        const apiError = result.error.error

        if (apiError.code === 'VALIDATION_ERROR') {
          setGuestErrors(apiError.fields ?? {})
          return
        }
        if (apiError.code === 'SLOT_UNAVAILABLE' || apiError.code === 'SLOT_NOT_BOOKABLE') {
          setSelectedSlot(null)
          setBookingError(
            apiError.code === 'SLOT_UNAVAILABLE'
              ? 'Это время уже занято. Выберите другой слот.'
              : 'Это время больше не доступно для записи. Выберите другой слот.',
          )
          await refreshAvailability()
          return
        }
        if (apiError.code === 'EVENT_TYPE_NOT_FOUND') {
          setState({ status: 'notFound' })
          return
        }
      }

      setBookingError('Не удалось создать Бронирование. Попробуйте ещё раз.')
    } catch {
      setBookingError('Не удалось создать Бронирование. Попробуйте ещё раз.')
    } finally {
      setBookingPending(false)
    }
  }

  function startOver() {
    setBooking(null)
    setSelectedDate(null)
    setSelectedSlot(null)
    setGuestName('')
    setGuestEmail('')
    setGuestComment('')
    setGuestErrors({})
    setBookingError(null)
    setRefreshFailed(false)
    void refreshAvailability()
  }

  if (state.status === 'loading') {
    return (
      <Container size="md" py="xl">
        <Text role="status">Загрузка доступности…</Text>
      </Container>
    )
  }

  if (state.status === 'error') {
    return (
      <Container size="md" py="xl">
        <Stack>
          <Alert color="red">Не удалось загрузить доступность.</Alert>
          <Button onClick={retry}>Повторить</Button>
        </Stack>
      </Container>
    )
  }

  if (state.status === 'notFound') {
    return (
      <Container size="md" py="xl">
        <Stack>
          <Alert color="red">
            <Text>Тип мероприятия не найден.</Text>
          </Alert>
          <Anchor component={Link} to="/events">
            Вернуться в каталог
          </Anchor>
        </Stack>
      </Container>
    )
  }

  const { eventType, owner, days } = state.data
  const timeZone = owner.timeZone

  if (booking) {
    return (
      <Container size="md" py="xl">
        <Stack>
          <Title order={1}>Бронирование создано</Title>
          <Text>{booking.eventType.title}</Text>
          <Text>
            {`${formatInstantDate(booking.startAt, timeZone)}, ${formatSlot(booking, timeZone)} (${timeZone})`}
          </Text>
          <Button onClick={startOver}>Выбрать другое время</Button>
        </Stack>
      </Container>
    )
  }

  const selectedDay = selectedDate ? days.find((day) => day.date === selectedDate) : undefined
  const totalSlots = days.reduce((total, day) => total + day.slots.length, 0)

  return (
    <Container size="md" py="xl">
      <Stack>
        <Title order={1}>{eventType.title}</Title>
        {eventType.description && <Text>{eventType.description}</Text>}
        <Text>{eventType.durationMinutes} минут</Text>
        <Text>{owner.displayName}</Text>
        <Text>Часовой пояс: {timeZone}</Text>
        {bookingError && <Alert color="red">{bookingError}</Alert>}
        {refreshFailed && (
          <Stack gap="xs">
            <Alert color="red">Не удалось обновить доступность.</Alert>
            <Button onClick={refreshAvailability}>Повторить</Button>
          </Stack>
        )}
        {refreshing && <Text role="status">Обновление доступности…</Text>}
        <Title order={2} size="h3">
          Выберите дату
        </Title>
        {totalSlots === 0 && <Text>В ближайшие 14 дней нет доступного времени.</Text>}
        <Group>
          {days.map((day) => (
            <Button
              key={day.date}
              variant={day.date === selectedDate ? 'filled' : 'light'}
              disabled={bookingPending}
              onClick={() => {
                setSelectedDate(day.date)
                setSelectedSlot(null)
              }}
            >
              {formatDateLabel(day.date)}
            </Button>
          ))}
        </Group>
        {selectedDay && (
          <Stack>
            <Title order={2} size="h3">
              Время на {formatLongDate(selectedDay.date)}
            </Title>
            {selectedDay.slots.length === 0 ? (
              <Text>На эту дату нет доступного времени.</Text>
            ) : (
              <Group>
                {selectedDay.slots.map((slot) => (
                  <Button
                    key={slot.startAt}
                    variant={slot.startAt === selectedSlot?.startAt ? 'filled' : 'light'}
                    disabled={bookingPending}
                    onClick={() => setSelectedSlot(slot)}
                  >
                    {formatSlot(slot, timeZone)}
                  </Button>
                ))}
              </Group>
            )}
          </Stack>
        )}
        {selectedDay && selectedSlot && (
          <form onSubmit={handleBooking} noValidate>
            <Stack>
              <Alert color="blue">
                {`Вы выбрали ${formatLongDate(selectedDay.date)}, ${formatSlot(selectedSlot, timeZone)} (${timeZone})`}
              </Alert>
              <Title order={2} size="h3">
                Данные Гостя
              </Title>
              <TextInput
                label="Имя"
                value={guestName}
                error={guestErrors.guestName}
                disabled={bookingPending}
                onChange={(event) => setGuestName(event.currentTarget.value)}
                required
              />
              <TextInput
                label="Email"
                value={guestEmail}
                error={guestErrors.guestEmail}
                disabled={bookingPending}
                onChange={(event) => setGuestEmail(event.currentTarget.value)}
                required
              />
              <Textarea
                label="Комментарий"
                value={guestComment}
                error={guestErrors.guestComment}
                disabled={bookingPending}
                onChange={(event) => setGuestComment(event.currentTarget.value)}
              />
              <Button type="submit" disabled={bookingPending}>
                Подтвердить бронирование
              </Button>
            </Stack>
          </form>
        )}
      </Stack>
    </Container>
  )
}

type BookingsState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; items: Booking[] }

function BookingsPage() {
  const [state, setState] = useState<BookingsState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true

    void loadUpcomingBookings()
      .then((result) => {
        if (!active) {
          return
        }
        if (result.data) {
          setState({ status: 'ready', items: result.data.items })
        } else {
          setState({ status: 'error' })
        }
      })
      .catch(() => {
        if (active) {
          setState({ status: 'error' })
        }
      })

    return () => {
      active = false
    }
  }, [attempt])

  function retry() {
    setState({ status: 'loading' })
    setAttempt((value) => value + 1)
  }

  return (
    <Container size="md" py="xl">
      <Stack>
        <Title order={1}>Бронирования</Title>
        {state.status === 'error' ? (
          <>
            <Alert color="red">Не удалось загрузить Бронирования.</Alert>
            <Button onClick={retry}>Повторить</Button>
          </>
        ) : state.status === 'loading' ? (
          <Text role="status">Загрузка Бронирований…</Text>
        ) : state.items.length === 0 ? (
          <Text>Пока нет Бронирований.</Text>
        ) : (
          state.items.map((booking) => (
            <Card key={booking.id} withBorder>
              <Stack gap="xs">
                <Title order={2} size="h3">
                  {booking.eventType.title}
                </Title>
                <Text>
                  {`${formatInstantDate(booking.startAt, OWNER_TIME_ZONE)}, ${formatSlot(booking, OWNER_TIME_ZONE)} (${OWNER_TIME_ZONE})`}
                </Text>
                <Text>{booking.guestName}</Text>
                <Text>{booking.guestEmail}</Text>
                {booking.guestComment && <Text>{booking.guestComment}</Text>}
              </Stack>
            </Card>
          ))
        )}
      </Stack>
    </Container>
  )
}

function NotFoundPage() {
  return (
    <Center mih="100vh">
      <Container size="sm" py="xl">
        <Stack align="center" gap="lg">
          <Title order={1}>Страница не найдена</Title>
          <Anchor component={Link} to="/">
            На главную
          </Anchor>
        </Stack>
      </Container>
    </Center>
  )
}

function AppNavigation() {
  return (
    <Group component="nav" gap="md" p="md" justify="center">
      <Anchor component={Link} to="/events">
        Типы мероприятий
      </Anchor>
      <Anchor component={Link} to="/events/new">
        Новый Тип мероприятия
      </Anchor>
      <Anchor component={Link} to="/bookings">
        Бронирования
      </Anchor>
    </Group>
  )
}

function App() {
  return (
    <>
      <AppNavigation />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/events" element={<EventCatalogPage />} />
        <Route path="/events/new" element={<NewEventPage />} />
        <Route path="/events/:eventTypeId" element={<GuestEventPage />} />
        <Route path="/bookings" element={<BookingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </>
  )
}

export default App
