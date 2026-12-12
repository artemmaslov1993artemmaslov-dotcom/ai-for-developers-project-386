import { MantineProvider } from '@mantine/core'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'

function renderApp(initialEntry: string) {
  return render(
    <MantineProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <App />
      </MemoryRouter>
    </MantineProvider>,
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function stubClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  })
}

function availabilityBody(overrides: Record<string, unknown> = {}) {
  const days = Array.from({ length: 14 }, (_, index) => ({
    date: `2026-06-${String(index + 1).padStart(2, '0')}`,
    slots: [] as Array<{ startAt: string; endAt: string }>,
  }))
  days[0].slots = [
    { startAt: '2026-06-01T07:00:00.000Z', endAt: '2026-06-01T07:30:00.000Z' },
    { startAt: '2026-06-01T07:30:00.000Z', endAt: '2026-06-01T08:00:00.000Z' },
  ]

  return {
    eventType: {
      id: 'team-call',
      title: 'Командный звонок',
      description: 'Обсудим текущие задачи.',
      durationMinutes: 30,
      createdAt: '2026-06-01T06:30:00.000Z',
    },
    owner: { displayName: 'Владелец календаря', timeZone: 'Europe/Moscow' },
    days,
    ...overrides,
  }
}

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

describe('app routing', () => {
  it('navigates from the home page to the new event page', async () => {
    const user = userEvent.setup()
    renderApp('/')

    expect(screen.getByRole('heading', { name: 'Календарь звонков' })).toBeTruthy()
    expect(
      screen.getByText('Создавайте Типы мероприятий и делитесь расписанием с Гостями.'),
    ).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Выбрать время' }).getAttribute('href')).toBe('/events')

    await user.click(screen.getByRole('link', { name: 'Создать Тип мероприятия' }))

    expect(await screen.findByRole('heading', { name: 'Новый Тип мероприятия' })).toBeTruthy()
  })

  it('navigates from the home page to the public catalog', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, { items: [] }))
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/')

    await user.click(screen.getByRole('link', { name: 'Выбрать время' }))

    expect(await screen.findByRole('heading', { name: 'Типы мероприятий' })).toBeTruthy()
    expect(await screen.findByText('Пока нет Типов мероприятий.')).toBeTruthy()
  })

  it('shows a link home on an unknown route', () => {
    renderApp('/missing')

    expect(screen.getByRole('heading', { name: 'Страница не найдена' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'На главную' })).toBeTruthy()
  })
})

describe('event type catalog', () => {
  it('loads event types through the SDK and shows their details', async () => {
    let resolveRequest!: (response: Response) => void
    const fetchMock = vi.fn<typeof fetch>().mockReturnValue(
      new Promise<Response>((resolve) => {
        resolveRequest = resolve
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    renderApp('/events')

    expect(screen.getByRole('status').textContent).toBe('Загрузка Типов мероприятий…')

    resolveRequest(
      jsonResponse(200, {
        items: [
          {
            id: 'team-call',
            title: 'Командный звонок',
            description: 'Обсудим текущие задачи.',
            durationMinutes: 30,
            createdAt: '2026-06-01T06:30:00.000Z',
          },
          {
            id: 'one-to-one',
            title: 'Индивидуальная встреча',
            durationMinutes: 60,
            createdAt: '2026-06-01T06:31:00.000Z',
          },
        ],
      }),
    )

    expect(await screen.findByText('Командный звонок')).toBeTruthy()
    expect(screen.getByText('Обсудим текущие задачи.')).toBeTruthy()
    expect(screen.getByText('30 минут')).toBeTruthy()
    expect(screen.getByText('Индивидуальная встреча')).toBeTruthy()
    expect(screen.getByText('60 минут')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const request = fetchMock.mock.calls[0][0] as Request
    expect(request.method).toBe('GET')
    expect(new URL(request.url).pathname).toBe('/api/event-types')
    expect(new URL(request.url).origin).toBe(window.location.origin)
  })

  it('shows an error and retries loading', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse(500, {
          error: { code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера.' },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(200, {
          items: [
            {
              id: 'team-call',
              title: 'Командный звонок',
              durationMinutes: 30,
              createdAt: '2026-06-01T06:30:00.000Z',
            },
          ],
        }),
      )
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/events')

    const failure = await screen.findByRole('alert')
    expect(failure.textContent).toBe('Не удалось загрузить Типы мероприятий.')

    await user.click(screen.getByRole('button', { name: 'Повторить' }))

    expect(await screen.findByText('Командный звонок')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('shows an empty catalog state', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, { items: [] }))
    vi.stubGlobal('fetch', fetchMock)
    renderApp('/events')

    expect(await screen.findByText('Пока нет Типов мероприятий.')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('opens the selected event type from its catalog card', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const path = new URL((input as Request).url).pathname
      if (path === '/api/event-types') {
        return jsonResponse(200, {
          items: [
            {
              id: 'team-call',
              title: 'Командный звонок',
              durationMinutes: 30,
              createdAt: '2026-06-01T06:30:00.000Z',
            },
          ],
        })
      }
      if (path === '/api/event-types/team-call/availability') {
        return jsonResponse(200, availabilityBody())
      }
      return jsonResponse(500, {
        error: { code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера.' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/events')

    const link = await screen.findByRole('link', { name: 'Выбрать время' })
    expect(link.getAttribute('href')).toBe('/events/team-call')

    await user.click(link)

    expect(await screen.findByRole('heading', { name: 'Командный звонок' })).toBeTruthy()
  })
})

describe('event type creation', () => {
  it('creates an event type through the SDK and shows confirmation', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(201, {
        id: 'team-call',
        title: 'Командный звонок',
        description: 'Обсудим текущие задачи.',
        durationMinutes: 30,
        createdAt: '2026-06-01T06:30:00.000Z',
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/events/new')

    await user.type(screen.getByLabelText(/^Идентификатор/), 'team-call')
    await user.type(screen.getByLabelText(/^Название/), '  Командный звонок  ')
    await user.type(screen.getByLabelText('Описание'), '  Обсудим текущие задачи.  ')
    await user.type(screen.getByLabelText(/^Длительность \(минуты\)/), '30')
    await user.click(screen.getByRole('button', { name: 'Создать Тип мероприятия' }))

    expect(await screen.findByRole('heading', { name: 'Тип мероприятия создан' })).toBeTruthy()
    expect(screen.getByText('Командный звонок сохранён.')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const request = fetchMock.mock.calls[0][0] as Request
    expect(request.method).toBe('POST')
    expect(new URL(request.url).pathname).toBe('/api/event-types')
    expect(new URL(request.url).origin).toBe(window.location.origin)
    expect(await request.json()).toEqual({
      id: 'team-call',
      title: 'Командный звонок',
      description: 'Обсудим текущие задачи.',
      durationMinutes: 30,
    })

    await user.click(screen.getByRole('button', { name: 'Создать ещё' }))
    expect(screen.getByRole('heading', { name: 'Новый Тип мероприятия' })).toBeTruthy()
    expect((screen.getByLabelText(/^Идентификатор/) as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText(/^Название/) as HTMLInputElement).value).toBe('')
  })

  it('validates the form before sending a request', async () => {
    const fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/events/new')

    await user.type(screen.getByLabelText(/^Идентификатор/), 'new')
    await user.type(screen.getByLabelText(/^Название/), '   ')
    const description = screen.getByLabelText('Описание')
    await user.click(description)
    await user.paste('d'.repeat(1001))
    await user.type(screen.getByLabelText(/^Длительность \(минуты\)/), '20')
    await user.click(screen.getByRole('button', { name: 'Создать Тип мероприятия' }))

    expect(
      await screen.findByText(
        'Используйте 3–50 строчных латинских букв, цифр и дефисов; new зарезервировано.',
      ),
    ).toBeTruthy()
    expect(screen.getByText('Название должно содержать от 1 до 100 символов.')).toBeTruthy()
    expect(screen.getByText('Описание должно содержать не более 1000 символов.')).toBeTruthy()
    expect(
      screen.getByText('Длительность должна быть целым числом от 15 до 240, кратным 15.'),
    ).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows server field errors and preserves entered values', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Проверьте поля формы.',
          fields: { id: 'Некорректный идентификатор.' },
        },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/events/new')

    const id = screen.getByLabelText(/^Идентификатор/) as HTMLInputElement
    const title = screen.getByLabelText(/^Название/) as HTMLInputElement
    await user.type(id, 'team-call')
    await user.type(title, 'Командный звонок')
    await user.type(screen.getByLabelText(/^Длительность \(минуты\)/), '30')
    await user.click(screen.getByRole('button', { name: 'Создать Тип мероприятия' }))

    expect(await screen.findByText('Некорректный идентификатор.')).toBeTruthy()
    expect(id.value).toBe('team-call')
    expect(title.value).toBe('Командный звонок')
    expect(id.getAttribute('aria-invalid')).toBe('true')
    expect(
      (screen.getByRole('button', { name: 'Создать Тип мероприятия' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false)
  })

  it('shows a distinct error when the id is already taken', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(409, {
        error: {
          code: 'EVENT_TYPE_ID_TAKEN',
          message: 'Этот идентификатор уже занят.',
          fields: { id: 'Выберите другой идентификатор.' },
        },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/events/new')

    await user.type(screen.getByLabelText(/^Идентификатор/), 'team-call')
    await user.type(screen.getByLabelText(/^Название/), 'Командный звонок')
    await user.type(screen.getByLabelText(/^Длительность \(минуты\)/), '30')
    await user.click(screen.getByRole('button', { name: 'Создать Тип мероприятия' }))

    expect(await screen.findByText('Этот идентификатор уже занят.')).toBeTruthy()
    expect(screen.getByText('Выберите другой идентификатор.')).toBeTruthy()
    expect((screen.getByLabelText(/^Название/) as HTMLInputElement).value).toBe('Командный звонок')
  })

  it('keeps values and allows retry after a network failure', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        jsonResponse(201, {
          id: 'team-call',
          title: 'Командный звонок',
          durationMinutes: 30,
          createdAt: '2026-06-01T06:30:00.000Z',
        }),
      )
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/events/new')

    await user.type(screen.getByLabelText(/^Идентификатор/), 'team-call')
    await user.type(screen.getByLabelText(/^Название/), 'Командный звонок')
    await user.type(screen.getByLabelText(/^Длительность \(минуты\)/), '30')
    await user.click(screen.getByRole('button', { name: 'Создать Тип мероприятия' }))

    const failure = await screen.findByRole('alert')
    expect(failure.textContent).toBe('Не удалось создать Тип мероприятия. Попробуйте ещё раз.')
    expect((screen.getByLabelText(/^Название/) as HTMLInputElement).value).toBe('Командный звонок')

    await user.click(screen.getByRole('button', { name: 'Создать Тип мероприятия' }))
    expect(await screen.findByRole('heading', { name: 'Тип мероприятия создан' })).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('disables submission while the create request is pending', async () => {
    let resolveRequest!: (response: Response) => void
    const fetchMock = vi.fn<typeof fetch>().mockReturnValue(
      new Promise<Response>((resolve) => {
        resolveRequest = resolve
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/events/new')

    await user.type(screen.getByLabelText(/^Идентификатор/), 'team-call')
    await user.type(screen.getByLabelText(/^Название/), 'Командный звонок')
    await user.type(screen.getByLabelText(/^Длительность \(минуты\)/), '30')

    const submit = screen.getByRole('button', {
      name: 'Создать Тип мероприятия',
    }) as HTMLButtonElement
    await user.click(submit)

    expect(submit.disabled).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    resolveRequest(
      jsonResponse(201, {
        id: 'team-call',
        title: 'Командный звонок',
        durationMinutes: 30,
        createdAt: '2026-06-01T06:30:00.000Z',
      }),
    )
    expect(await screen.findByRole('heading', { name: 'Тип мероприятия создан' })).toBeTruthy()
  })

  it('shows a working guest link and copies it', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
    stubClipboard(writeText)
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(201, {
        id: 'team-call',
        title: 'Командный звонок',
        durationMinutes: 30,
        createdAt: '2026-06-01T06:30:00.000Z',
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    renderApp('/events/new')

    await user.type(screen.getByLabelText(/^Идентификатор/), 'team-call')
    await user.type(screen.getByLabelText(/^Название/), 'Командный звонок')
    await user.type(screen.getByLabelText(/^Длительность \(минуты\)/), '30')
    await user.click(screen.getByRole('button', { name: 'Создать Тип мероприятия' }))

    const guestLink = await screen.findByRole('link', {
      name: `${window.location.origin}/events/team-call`,
    })
    expect(guestLink.getAttribute('href')).toBe(`${window.location.origin}/events/team-call`)

    await user.click(screen.getByRole('button', { name: 'Скопировать ссылку' }))

    expect(await screen.findByText('Ссылка скопирована.')).toBeTruthy()
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/events/team-call`)
  })

  it('keeps the guest link selectable when copying fails', async () => {
    const user = userEvent.setup()
    stubClipboard(vi.fn<(text: string) => Promise<void>>().mockRejectedValue(new Error('denied')))
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(201, {
        id: 'team-call',
        title: 'Командный звонок',
        durationMinutes: 30,
        createdAt: '2026-06-01T06:30:00.000Z',
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    renderApp('/events/new')

    await user.type(screen.getByLabelText(/^Идентификатор/), 'team-call')
    await user.type(screen.getByLabelText(/^Название/), 'Командный звонок')
    await user.type(screen.getByLabelText(/^Длительность \(минуты\)/), '30')
    await user.click(screen.getByRole('button', { name: 'Создать Тип мероприятия' }))

    expect(
      await screen.findByRole('link', {
        name: `${window.location.origin}/events/team-call`,
      }),
    ).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Скопировать ссылку' }))

    expect(
      await screen.findByText('Не удалось скопировать ссылку. Скопируйте её вручную.'),
    ).toBeTruthy()
    expect(screen.queryByText('Ссылка скопирована.')).toBeNull()
    expect(
      screen.getByRole('link', {
        name: `${window.location.origin}/events/team-call`,
      }),
    ).toBeTruthy()
  })
})

describe('guest availability', () => {
  it('opens an event type by direct link and shows 14 dates', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, availabilityBody()))
    vi.stubGlobal('fetch', fetchMock)
    renderApp('/events/team-call')

    expect(await screen.findByRole('heading', { name: 'Командный звонок' })).toBeTruthy()
    expect(screen.getByText('Обсудим текущие задачи.')).toBeTruthy()
    expect(screen.getByText('30 минут')).toBeTruthy()
    expect(screen.getByText('Владелец календаря')).toBeTruthy()
    expect(screen.getByText('Часовой пояс: Europe/Moscow')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /июня 2026/ })).toHaveLength(14)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const request = fetchMock.mock.calls[0][0] as Request
    expect(request.method).toBe('GET')
    expect(new URL(request.url).pathname).toBe('/api/event-types/team-call/availability')
    expect(new URL(request.url).origin).toBe(window.location.origin)
  })

  it('shows slots for the selected date and a summary for the selected slot', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, availabilityBody())),
    )
    const user = userEvent.setup()
    renderApp('/events/team-call')

    await user.click(await screen.findByRole('button', { name: /^пн, 1 июня 2026/ }))

    expect(screen.getByRole('button', { name: '10:00–10:30' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '10:30–11:00' })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '10:30–11:00' }))

    expect(screen.getByText('Вы выбрали 1 июня 2026 г., 10:30–11:00 (Europe/Moscow)')).toBeTruthy()
  })

  it('distinguishes a day without slots from a fully empty window', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, availabilityBody())),
    )
    const user = userEvent.setup()
    renderApp('/events/team-call')

    await user.click(await screen.findByRole('button', { name: /^вт, 2 июня 2026/ }))

    expect(screen.getByText('На эту дату нет доступного времени.')).toBeTruthy()
    expect(screen.queryByText('В ближайшие 14 дней нет доступного времени.')).toBeNull()
  })

  it('shows an empty window state when no date has slots', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        jsonResponse(
          200,
          availabilityBody({
            days: Array.from({ length: 14 }, (_, index) => ({
              date: `2026-06-${String(index + 1).padStart(2, '0')}`,
              slots: [],
            })),
          }),
        ),
      ),
    )
    renderApp('/events/team-call')

    expect(await screen.findByText('В ближайшие 14 дней нет доступного времени.')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('shows a loading state while availability is requested', () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockReturnValue(new Promise<Response>(() => {})))
    renderApp('/events/team-call')

    expect(screen.getByRole('status').textContent).toBe('Загрузка доступности…')
  })

  it('shows an error and retries loading availability', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse(500, {
          error: { code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера.' },
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, availabilityBody()))
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/events/team-call')

    const failure = await screen.findByRole('alert')
    expect(failure.textContent).toBe('Не удалось загрузить доступность.')

    await user.click(screen.getByRole('button', { name: 'Повторить' }))

    expect(await screen.findByRole('heading', { name: 'Командный звонок' })).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('shows a not found state with a link to the catalog', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        jsonResponse(404, {
          error: { code: 'EVENT_TYPE_NOT_FOUND', message: 'Тип мероприятия не найден.' },
        }),
      ),
    )
    renderApp('/events/missing-event')

    expect(await screen.findByText('Тип мероприятия не найден.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Вернуться в каталог' }).getAttribute('href')).toBe(
      '/events',
    )
  })
})

function bookingBody(overrides: Record<string, unknown> = {}) {
  return {
    id: '0f8fad5b-d9cb-469f-a165-70867728950e',
    eventType: {
      id: 'team-call',
      title: 'Командный звонок',
      description: 'Обсудим текущие задачи.',
      durationMinutes: 30,
      createdAt: '2026-06-01T06:30:00.000Z',
    },
    startAt: '2026-06-01T07:00:00.000Z',
    endAt: '2026-06-01T07:30:00.000Z',
    guestName: 'Анна',
    guestEmail: 'anna@example.com',
    guestComment: 'Обсудим проект.',
    createdAt: '2026-06-01T06:35:00.000Z',
    ...overrides,
  }
}

function availabilityWithSlot(
  startAt = '2026-06-01T07:00:00.000Z',
  endAt = '2026-06-01T07:30:00.000Z',
) {
  const body = availabilityBody()
  body.days[0].slots = [{ startAt, endAt }]
  return body
}

async function chooseFirstSlot(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /^пн, 1 июня 2026/ }))
  await user.click(screen.getByRole('button', { name: '10:00–10:30' }))
}

describe('upcoming bookings', () => {
  it('loads upcoming bookings through the SDK and renders them in response order', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(200, {
        items: [
          bookingBody({
            id: '0f8fad5b-d9cb-469f-a165-70867728950e',
            guestName: 'Анна',
            guestEmail: 'anna@example.com',
            guestComment: 'Обсудим проект.',
          }),
          bookingBody({
            id: '1f8fad5b-d9cb-469f-a165-70867728950f',
            eventType: {
              id: 'one-to-one',
              title: 'Индивидуальная встреча',
              durationMinutes: 60,
              createdAt: '2026-06-01T06:31:00.000Z',
            },
            startAt: '2026-06-01T09:30:00.000Z',
            endAt: '2026-06-01T10:30:00.000Z',
            guestName: 'Борис',
            guestEmail: 'boris@example.com',
            guestComment: undefined,
          }),
        ],
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    renderApp('/bookings')

    expect(await screen.findByRole('heading', { name: 'Бронирования' })).toBeTruthy()
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['Командный звонок', 'Индивидуальная встреча'])
    expect(screen.getByText('1 июня 2026 г., 10:00–10:30 (Europe/Moscow)')).toBeTruthy()
    expect(screen.getByText('1 июня 2026 г., 12:30–13:30 (Europe/Moscow)')).toBeTruthy()
    expect(screen.getByText('Анна')).toBeTruthy()
    expect(screen.getByText('anna@example.com')).toBeTruthy()
    expect(screen.getByText('Обсудим проект.')).toBeTruthy()
    expect(screen.getByText('Борис')).toBeTruthy()
    expect(screen.getByText('boris@example.com')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const request = fetchMock.mock.calls[0][0] as Request
    expect(request.method).toBe('GET')
    expect(new URL(request.url).pathname).toBe('/api/bookings/upcoming')
    expect(new URL(request.url).origin).toBe(window.location.origin)
  })

  it('shows a loading state while bookings are requested', () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockReturnValue(new Promise<Response>(() => {})))
    renderApp('/bookings')

    expect(screen.getByRole('status').textContent).toBe('Загрузка Бронирований…')
  })

  it('shows an empty state when there are no bookings', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, { items: [] })),
    )
    renderApp('/bookings')

    expect(await screen.findByText('Пока нет Бронирований.')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('shows an error and retries loading bookings', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse(500, {
          error: { code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера.' },
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { items: [bookingBody()] }))
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/bookings')

    const failure = await screen.findByRole('alert')
    expect(failure.textContent).toBe('Не удалось загрузить Бронирования.')
    expect(screen.queryByText('Пока нет Бронирований.')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Повторить' }))

    expect(await screen.findByText('1 июня 2026 г., 10:00–10:30 (Europe/Moscow)')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('opens the bookings list from the shared navigation', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, { items: [] })),
    )
    const user = userEvent.setup()
    renderApp('/')

    const link = screen.getByRole('link', { name: 'Бронирования' })
    expect(link.getAttribute('href')).toBe('/bookings')

    await user.click(link)

    expect(await screen.findByRole('heading', { name: 'Бронирования' })).toBeTruthy()
    expect(await screen.findByText('Пока нет Бронирований.')).toBeTruthy()
  })

  it('leads to the bookings list from the created event type confirmation', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const request = input as Request
      const path = new URL(request.url).pathname
      if (path === '/api/event-types' && request.method === 'POST') {
        return jsonResponse(201, {
          id: 'team-call',
          title: 'Командный звонок',
          durationMinutes: 30,
          createdAt: '2026-06-01T06:30:00.000Z',
        })
      }
      if (path === '/api/bookings/upcoming') {
        return jsonResponse(200, { items: [] })
      }
      return jsonResponse(500, { error: { code: 'INTERNAL_ERROR', message: 'Ошибка.' } })
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/events/new')

    await user.type(screen.getByLabelText(/^Идентификатор/), 'team-call')
    await user.type(screen.getByLabelText(/^Название/), 'Командный звонок')
    await user.type(screen.getByLabelText(/^Длительность \(минуты\)/), '30')
    await user.click(screen.getByRole('button', { name: 'Создать Тип мероприятия' }))

    const link = await screen.findByRole('link', { name: 'Перейти к Бронированиям' })
    expect(link.getAttribute('href')).toBe('/bookings')

    await user.click(link)

    expect(await screen.findByRole('heading', { name: 'Бронирования' })).toBeTruthy()
    expect(await screen.findByText('Пока нет Бронирований.')).toBeTruthy()
  })
})

describe('full booking scenario', () => {
  it('runs from event type creation to the owner bookings list', async () => {
    const now = '2026-06-01T06:30:00.000Z'
    const eventTypes: Array<Record<string, unknown>> = []
    const bookings: Array<Record<string, unknown>> = []
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const request = input as Request
      const path = new URL(request.url).pathname

      if (path === '/api/event-types' && request.method === 'POST') {
        const body = (await request.json()) as Record<string, unknown>
        const eventType = { ...body, createdAt: now }
        eventTypes.push(eventType)
        return jsonResponse(201, eventType)
      }

      if (path === '/api/event-types' && request.method === 'GET') {
        return jsonResponse(200, { items: eventTypes })
      }

      if (path === '/api/event-types/team-call/availability') {
        const days = Array.from({ length: 14 }, (_, index) => ({
          date: `2026-06-${String(index + 1).padStart(2, '0')}`,
          slots: [] as Array<{ startAt: string; endAt: string }>,
        }))
        days[0].slots = [{ startAt: '2026-06-01T07:00:00.000Z', endAt: '2026-06-01T07:30:00.000Z' }]
        return jsonResponse(200, {
          eventType: eventTypes[0],
          owner: { displayName: 'Владелец календаря', timeZone: 'Europe/Moscow' },
          days,
        })
      }

      if (path === '/api/bookings' && request.method === 'POST') {
        const body = (await request.json()) as {
          eventTypeId: string
          startAt: string
          guestName: string
          guestEmail: string
          guestComment?: string
        }
        const booking = {
          id: '0f8fad5b-d9cb-469f-a165-70867728950e',
          eventType: eventTypes[0],
          startAt: body.startAt,
          endAt: '2026-06-01T07:30:00.000Z',
          guestName: body.guestName,
          guestEmail: body.guestEmail,
          guestComment: body.guestComment,
          createdAt: now,
        }
        bookings.push(booking)
        return jsonResponse(201, booking)
      }

      if (path === '/api/bookings/upcoming') {
        return jsonResponse(200, {
          items: bookings.filter(
            (booking) => new Date(booking.endAt as string).getTime() > new Date(now).getTime(),
          ),
        })
      }

      return jsonResponse(404, {
        error: { code: 'EVENT_TYPE_NOT_FOUND', message: 'Тип мероприятия не найден.' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/events/new')

    await user.type(screen.getByLabelText(/^Идентификатор/), 'team-call')
    await user.type(screen.getByLabelText(/^Название/), 'Командный звонок')
    await user.type(screen.getByLabelText(/^Длительность \(минуты\)/), '30')
    await user.click(screen.getByRole('button', { name: 'Создать Тип мероприятия' }))
    expect(await screen.findByRole('heading', { name: 'Тип мероприятия создан' })).toBeTruthy()

    await user.click(screen.getByRole('link', { name: 'Типы мероприятий' }))
    expect(await screen.findByRole('heading', { name: 'Командный звонок' })).toBeTruthy()

    await user.click(screen.getByRole('link', { name: 'Выбрать время' }))
    await user.click(await screen.findByRole('button', { name: /^пн, 1 июня 2026/ }))
    await user.click(screen.getByRole('button', { name: '10:00–10:30' }))

    await user.type(screen.getByLabelText(/^Имя/), 'Анна')
    await user.type(screen.getByLabelText(/^Email/), 'anna@example.com')
    await user.type(screen.getByLabelText(/^Комментарий/), 'Обсудим проект.')
    await user.click(screen.getByRole('button', { name: 'Подтвердить бронирование' }))
    expect(await screen.findByRole('heading', { name: 'Бронирование создано' })).toBeTruthy()

    await user.click(screen.getByRole('link', { name: 'Бронирования' }))

    expect(await screen.findByRole('heading', { name: 'Бронирования' })).toBeTruthy()
    expect(screen.getByText('Командный звонок')).toBeTruthy()
    expect(screen.getByText('1 июня 2026 г., 10:00–10:30 (Europe/Moscow)')).toBeTruthy()
    expect(screen.getByText('Анна')).toBeTruthy()
    expect(screen.getByText('anna@example.com')).toBeTruthy()
    expect(screen.getByText('Обсудим проект.')).toBeTruthy()
  })
})

describe('guest booking', () => {
  it('creates a booking through the SDK and shows a confirmation', async () => {
    let resolveBooking!: (response: Response) => void
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const request = input as Request
      const path = new URL(request.url).pathname
      if (path === '/api/event-types/team-call/availability') {
        return jsonResponse(200, availabilityWithSlot())
      }
      if (path === '/api/bookings' && request.method === 'POST') {
        return new Promise<Response>((resolve) => {
          resolveBooking = resolve
        })
      }
      return jsonResponse(500, { error: { code: 'INTERNAL_ERROR', message: 'Ошибка.' } })
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/events/team-call')

    await chooseFirstSlot(user)

    expect(screen.getByLabelText(/^Имя/)).toBeTruthy()
    expect(screen.getByLabelText(/^Email/)).toBeTruthy()
    expect(screen.getByLabelText(/^Комментарий/)).toBeTruthy()

    await user.type(screen.getByLabelText(/^Имя/), '  Анна  ')
    await user.type(screen.getByLabelText(/^Email/), ' anna@example.com ')
    await user.type(screen.getByLabelText(/^Комментарий/), '  Обсудим проект.  ')

    const submit = screen.getByRole('button', {
      name: 'Подтвердить бронирование',
    }) as HTMLButtonElement
    await user.click(submit)

    expect(submit.disabled).toBe(true)
    expect((screen.getByLabelText(/^Имя/) as HTMLInputElement).disabled).toBe(true)

    const bookingCall = fetchMock.mock.calls.find(
      ([input]) => new URL((input as Request).url).pathname === '/api/bookings',
    )
    expect(bookingCall).toBeTruthy()
    const bookingRequest = bookingCall![0] as Request
    expect(bookingRequest.method).toBe('POST')
    expect(new URL(bookingRequest.url).origin).toBe(window.location.origin)
    expect(await bookingRequest.json()).toEqual({
      eventTypeId: 'team-call',
      startAt: '2026-06-01T07:00:00.000Z',
      guestName: 'Анна',
      guestEmail: 'anna@example.com',
      guestComment: 'Обсудим проект.',
    })

    resolveBooking(jsonResponse(201, bookingBody()))

    expect(await screen.findByRole('heading', { name: 'Бронирование создано' })).toBeTruthy()
    expect(screen.getByText('1 июня 2026 г., 10:00–10:30 (Europe/Moscow)')).toBeTruthy()
    expect(screen.getAllByText('Командный звонок').length).toBeGreaterThan(0)
    expect(screen.queryByLabelText(/^Имя/)).toBeNull()
  })

  it('starts the scenario over with refreshed availability', async () => {
    let availabilityCalls = 0
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const path = new URL((input as Request).url).pathname
      if (path === '/api/event-types/team-call/availability') {
        availabilityCalls += 1
        return jsonResponse(
          200,
          availabilityCalls === 1
            ? availabilityWithSlot()
            : availabilityWithSlot('2026-06-01T08:00:00.000Z', '2026-06-01T08:30:00.000Z'),
        )
      }
      if (path === '/api/bookings') {
        return jsonResponse(201, bookingBody())
      }
      return jsonResponse(500, { error: { code: 'INTERNAL_ERROR', message: 'Ошибка.' } })
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/events/team-call')

    await chooseFirstSlot(user)
    await user.type(screen.getByLabelText(/^Имя/), 'Анна')
    await user.type(screen.getByLabelText(/^Email/), 'anna@example.com')
    await user.click(screen.getByRole('button', { name: 'Подтвердить бронирование' }))
    await screen.findByRole('heading', { name: 'Бронирование создано' })

    await user.click(screen.getByRole('button', { name: 'Выбрать другое время' }))

    expect(await screen.findByRole('heading', { name: 'Командный звонок' })).toBeTruthy()
    expect(availabilityCalls).toBe(2)
    expect(screen.queryByLabelText(/^Имя/)).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Бронирование создано' })).toBeNull()

    await user.click(screen.getByRole('button', { name: /^пн, 1 июня 2026/ }))
    expect(screen.getByRole('button', { name: '11:00–11:30' })).toBeTruthy()
  })

  it('validates guest data before sending a request', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const path = new URL((input as Request).url).pathname
      if (path === '/api/event-types/team-call/availability') {
        return jsonResponse(200, availabilityWithSlot())
      }
      return jsonResponse(500, { error: { code: 'INTERNAL_ERROR', message: 'Ошибка.' } })
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/events/team-call')

    await chooseFirstSlot(user)
    await user.click(screen.getByRole('button', { name: 'Подтвердить бронирование' }))

    expect(await screen.findByText('Имя должно содержать от 1 до 100 символов.')).toBeTruthy()
    expect(screen.getByText('Укажите корректный email.')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shows server field errors and preserves guest data', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const path = new URL((input as Request).url).pathname
      if (path === '/api/event-types/team-call/availability') {
        return jsonResponse(200, availabilityWithSlot())
      }
      return jsonResponse(400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Проверьте поля формы.',
          fields: { guestEmail: 'Этот email уже нельзя использовать.' },
        },
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/events/team-call')

    await chooseFirstSlot(user)
    await user.type(screen.getByLabelText(/^Имя/), 'Анна')
    await user.type(screen.getByLabelText(/^Email/), 'anna@example.com')
    await user.type(screen.getByLabelText(/^Комментарий/), 'Обсудим проект.')
    await user.click(screen.getByRole('button', { name: 'Подтвердить бронирование' }))

    expect(await screen.findByText('Этот email уже нельзя использовать.')).toBeTruthy()
    expect((screen.getByLabelText(/^Имя/) as HTMLInputElement).value).toBe('Анна')
    expect((screen.getByLabelText(/^Email/) as HTMLInputElement).value).toBe('anna@example.com')
    expect((screen.getByLabelText(/^Комментарий/) as HTMLTextAreaElement).value).toBe(
      'Обсудим проект.',
    )
    expect(
      (screen.getByRole('button', { name: 'Подтвердить бронирование' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false)
    expect((screen.getByLabelText(/^Email/) as HTMLInputElement).getAttribute('aria-invalid')).toBe(
      'true',
    )
  })

  it.each([
    [
      'SLOT_UNAVAILABLE',
      'Это время уже занято. Выберите другой слот.',
      '2026-06-01T08:00:00.000Z',
      '2026-06-01T08:30:00.000Z',
      '11:00–11:30',
    ],
    [
      'SLOT_NOT_BOOKABLE',
      'Это время больше не доступно для записи. Выберите другой слот.',
      '2026-06-01T07:30:00.000Z',
      '2026-06-01T08:00:00.000Z',
      '10:30–11:00',
    ],
  ])(
    'recovers from %s by refreshing availability and keeping guest data',
    async (code, message, nextStartAt, nextEndAt, nextSlotLabel) => {
      let availabilityCalls = 0
      const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const path = new URL((input as Request).url).pathname
        if (path === '/api/event-types/team-call/availability') {
          availabilityCalls += 1
          return jsonResponse(
            200,
            availabilityCalls === 1
              ? availabilityWithSlot()
              : availabilityWithSlot(nextStartAt, nextEndAt),
          )
        }
        return jsonResponse(409, { error: { code, message: 'Конфликт.' } })
      })
      vi.stubGlobal('fetch', fetchMock)
      const user = userEvent.setup()
      renderApp('/events/team-call')

      await chooseFirstSlot(user)
      await user.type(screen.getByLabelText(/^Имя/), 'Анна')
      await user.type(screen.getByLabelText(/^Email/), 'anna@example.com')
      await user.type(screen.getByLabelText(/^Комментарий/), 'Обсудим проект.')
      await user.click(screen.getByRole('button', { name: 'Подтвердить бронирование' }))

      expect(await screen.findByText(message)).toBeTruthy()
      expect(availabilityCalls).toBe(2)
      expect(screen.queryByLabelText(/^Имя/)).toBeNull()
      expect(screen.queryByRole('button', { name: '10:00–10:30' })).toBeNull()

      await user.click(screen.getByRole('button', { name: nextSlotLabel }))

      expect((screen.getByLabelText(/^Имя/) as HTMLInputElement).value).toBe('Анна')
      expect((screen.getByLabelText(/^Email/) as HTMLInputElement).value).toBe('anna@example.com')
      expect((screen.getByLabelText(/^Комментарий/) as HTMLTextAreaElement).value).toBe(
        'Обсудим проект.',
      )
    },
  )

  it('keeps guest data when the date or slot changes before success', async () => {
    const body = availabilityBody()
    body.days[0].slots = [
      { startAt: '2026-06-01T07:00:00.000Z', endAt: '2026-06-01T07:30:00.000Z' },
    ]
    body.days[1].slots = [
      { startAt: '2026-06-02T07:00:00.000Z', endAt: '2026-06-02T07:30:00.000Z' },
    ]
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, body)))
    const user = userEvent.setup()
    renderApp('/events/team-call')

    await chooseFirstSlot(user)
    await user.type(screen.getByLabelText(/^Имя/), 'Анна')
    await user.type(screen.getByLabelText(/^Email/), 'anna@example.com')
    await user.type(screen.getByLabelText(/^Комментарий/), 'Обсудим проект.')

    await user.click(screen.getByRole('button', { name: /^вт, 2 июня 2026/ }))
    await user.click(screen.getByRole('button', { name: '10:00–10:30' }))

    expect((screen.getByLabelText(/^Имя/) as HTMLInputElement).value).toBe('Анна')
    expect((screen.getByLabelText(/^Email/) as HTMLInputElement).value).toBe('anna@example.com')
    expect((screen.getByLabelText(/^Комментарий/) as HTMLTextAreaElement).value).toBe(
      'Обсудим проект.',
    )
  })

  it('shows a network error and allows retrying', async () => {
    let bookingCalls = 0
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const path = new URL((input as Request).url).pathname
      if (path === '/api/event-types/team-call/availability') {
        return jsonResponse(200, availabilityWithSlot())
      }
      bookingCalls += 1
      return bookingCalls === 1
        ? Promise.reject(new TypeError('Failed to fetch'))
        : jsonResponse(201, bookingBody())
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderApp('/events/team-call')

    await chooseFirstSlot(user)
    await user.type(screen.getByLabelText(/^Имя/), 'Анна')
    await user.type(screen.getByLabelText(/^Email/), 'anna@example.com')
    await user.click(screen.getByRole('button', { name: 'Подтвердить бронирование' }))

    expect(
      await screen.findByText('Не удалось создать Бронирование. Попробуйте ещё раз.'),
    ).toBeTruthy()
    expect((screen.getByLabelText(/^Имя/) as HTMLInputElement).value).toBe('Анна')

    await user.click(screen.getByRole('button', { name: 'Подтвердить бронирование' }))
    expect(await screen.findByRole('heading', { name: 'Бронирование создано' })).toBeTruthy()
  })
})
