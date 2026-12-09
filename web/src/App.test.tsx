import { MantineProvider } from '@mantine/core'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import App from './App.tsx'

describe('event creation navigation', () => {
  it('navigates from the home page to the new event page', async () => {
    const user = userEvent.setup()

    render(
      <MantineProvider>
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>
      </MantineProvider>,
    )

    await user.click(screen.getByRole('link', { name: 'Создать мероприятие' }))

    expect(await screen.findByRole('heading', { name: 'Новое мероприятие' })).toBeTruthy()
  })

  it('shows a link home on an unknown route', () => {
    render(
      <MantineProvider>
        <MemoryRouter initialEntries={['/missing']}>
          <App />
        </MemoryRouter>
      </MantineProvider>,
    )

    expect(screen.getByRole('heading', { name: 'Страница не найдена' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'На главную' })).toBeTruthy()
  })
})
