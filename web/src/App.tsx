import {
  Alert,
  Anchor,
  Button,
  Card,
  Center,
  Container,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Route, Routes } from 'react-router-dom'
import type { EventType } from '@calendar/api'
import { loadEventTypes, saveEventType } from './api.ts'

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
  }

  return (
    <Container size="sm" py="xl">
      {created ? (
        <Stack>
          <Title order={1}>Тип мероприятия создан</Title>
          <Text>{created.title} сохранён.</Text>
          <Button onClick={createAnother}>Создать ещё</Button>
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

function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/events" element={<EventCatalogPage />} />
      <Route path="/events/new" element={<NewEventPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}

export default App
