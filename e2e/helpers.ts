import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'

const DATE_LABEL = /^[а-яё]{2}, \d{1,2} .+ \d{4} г\.$/i
const SLOT_LABEL = /^\d{2}:\d{2}–\d{2}:\d{2}$/
const EMPTY_DAY_TEXT = 'На эту дату нет доступного времени.'

export const OWNER_TIME_ZONE = 'Europe/Moscow'

export type EventTypeInput = {
  title: string
  description?: string
  durationMinutes: number
}

export type GuestInput = {
  name: string
  email: string
  comment?: string
}

/** Unique suffix so parallel E2E runs never clash on titles or guests. */
export function uniqueSuffix() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export function dateButtons(page: Page) {
  return page.getByRole('button', { name: DATE_LABEL })
}

export function slotButtons(page: Page) {
  return page.getByRole('button', { name: SLOT_LABEL })
}

export async function waitForAvailability(page: Page) {
  await expect(page.getByRole('heading', { name: 'Выберите дату' })).toBeVisible()
  await expect(dateButtons(page).first()).toBeVisible()
}

/**
 * Clicks the first date that offers at least `minimumSlots` free slots and
 * returns its label. Never relies on the current date: the next 14 days are
 * scanned in order until a suitable day is found.
 */
export async function selectDayWithSlots(page: Page, minimumSlots = 1) {
  const dates = dateButtons(page)
  const total = await dates.count()

  for (let index = 0; index < total; index += 1) {
    const dateButton = dates.nth(index)
    const dateLabel = (await dateButton.innerText()).trim()
    await dateButton.click()

    await expect
      .poll(async () => {
        const slots = await slotButtons(page).count()
        const emptyDay = await page.getByText(EMPTY_DAY_TEXT).isVisible()
        return slots >= minimumSlots || emptyDay
      })
      .toBe(true)

    if ((await slotButtons(page).count()) >= minimumSlots) {
      return { dateLabel }
    }
  }

  throw new Error(`No day with at least ${minimumSlots} free slots in the next 14 days`)
}

/** Turns "пт, 12 декабря 2026 г." into "12 декабря 2026 г." */
export function dateWithoutWeekday(dateLabel: string) {
  const [, date = dateLabel] = dateLabel.split(', ')
  return date
}

export async function createEventType(page: Page, eventType: EventTypeInput) {
  await page.goto('/events/new')
  await page.getByLabel('Название').fill(eventType.title)
  if (eventType.description) {
    await page.getByLabel('Описание').fill(eventType.description)
  }
  await page.getByLabel('Длительность (минуты)').fill(String(eventType.durationMinutes))
  await page.getByRole('button', { name: 'Создать Тип мероприятия' }).click()

  await expect(page.getByRole('heading', { name: 'Тип мероприятия создан' })).toBeVisible()

  const guestLink = page.getByRole('link', { name: /\/events\// })
  await expect(guestLink).toBeVisible()

  const href = await guestLink.getAttribute('href')
  const id = href ? new URL(href).pathname.split('/').filter(Boolean).pop() : undefined

  if (!href || !id) {
    throw new Error('Guest link was not generated')
  }

  return { id, href }
}

/** Fills the guest form for an already selected slot and submits the booking. */
export async function bookSlot(page: Page, guest: GuestInput) {
  await page.getByLabel('Имя').fill(guest.name)
  await page.getByLabel('Email').fill(guest.email)
  if (guest.comment) {
    await page.getByLabel('Комментарий').fill(guest.comment)
  }
  await page.getByRole('button', { name: 'Подтвердить бронирование' }).click()
}
