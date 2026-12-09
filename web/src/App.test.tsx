import { MantineProvider } from '@mantine/core'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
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

afterEach(cleanup)

describe('app routing', () => {
  it('navigates from the home page to the new event page', async () => {
    const user = userEvent.setup()
    renderApp('/')

    expect(screen.getByRole('heading', { name: 'Календарь звонков' })).toBeTruthy()
    expect(
      screen.getByText(
        'Создавайте мероприятия, делитесь ссылкой и собирайте участников в одном месте.',
      ),
    ).toBeTruthy()

    await user.click(screen.getByRole('link', { name: 'Создать мероприятие' }))

    expect(await screen.findByRole('heading', { name: 'Новое мероприятие' })).toBeTruthy()
  })

  it('shows a link home on an unknown route', () => {
    renderApp('/missing')

    expect(screen.getByRole('heading', { name: 'Страница не найдена' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'На главную' })).toBeTruthy()
  })
})
