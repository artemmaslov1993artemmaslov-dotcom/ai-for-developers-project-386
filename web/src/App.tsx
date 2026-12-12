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
import type { AvailabilitySlot, EventType, EventTypeAvailability } from '@calendar/api'
import { loadEventTypeAvailability, loadEventTypes, saveEventType } from './api.ts'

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
        <Title order={2} size="h3">
          Выберите дату
        </Title>
        {totalSlots === 0 && <Text>В ближайшие 14 дней нет доступного времени.</Text>}
        <Group>
          {days.map((day) => (
            <Button
              key={day.date}
              variant={day.date === selectedDate ? 'filled' : 'light'}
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
          <Alert color="blue">
            {`Вы выбрали ${formatLongDate(selectedDay.date)}, ${formatSlot(selectedSlot, timeZone)} (${timeZone})`}
          </Alert>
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

function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/events" element={<EventCatalogPage />} />
      <Route path="/events/new" element={<NewEventPage />} />
      <Route path="/events/:eventTypeId" element={<GuestEventPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}

export default App
