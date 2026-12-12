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
