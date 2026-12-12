import { expect, test } from '@playwright/test'
import {
  OWNER_TIME_ZONE,
  bookSlot,
  createEventType,
  dateWithoutWeekday,
  selectDayWithSlots,
  slotButtons,
  uniqueSuffix,
  waitForAvailability,
} from './helpers'
import type { EventTypeInput, GuestInput } from './helpers'

test('second guest sees the taken slot and refreshed availability', async ({ browser }) => {
  const suffix = uniqueSuffix()
  const eventType: EventTypeInput = {
    id: `e2e-conflict-${suffix}`,
    title: `E2E конфликт ${suffix}`,
    durationMinutes: 30,
  }
  const firstGuest: GuestInput = {
    name: `Первый гость ${suffix}`,
    email: `first-${suffix}@example.com`,
  }
  const secondGuest: GuestInput = {
    name: `Второй гость ${suffix}`,
    email: `second-${suffix}@example.com`,
  }

  const firstContext = await browser.newContext()
  const firstPage = await firstContext.newPage()
  await createEventType(firstPage, eventType)

  const secondContext = await browser.newContext()
  const secondPage = await secondContext.newPage()

  // Both pages load availability before anybody books, so the second page works
  // with a stale slot list by the time it tries to submit.
  await firstPage.goto(`/events/${eventType.id}`)
  await waitForAvailability(firstPage)
  await secondPage.goto(`/events/${eventType.id}`)
  await waitForAvailability(secondPage)

  const { dateLabel } = await selectDayWithSlots(firstPage, 2)
  const slot = slotButtons(firstPage).first()
  const slotLabel = (await slot.innerText()).trim()
  await slot.click()
  await bookSlot(firstPage, firstGuest)
  await expect(firstPage.getByRole('heading', { name: 'Бронирование создано' })).toBeVisible()
  await expect(
    firstPage.getByText(`${dateWithoutWeekday(dateLabel)}, ${slotLabel} (${OWNER_TIME_ZONE})`, {
      exact: true,
    }),
  ).toBeVisible()

  await secondPage.getByRole('button', { name: dateLabel, exact: true }).click()
  const staleSlot = secondPage.getByRole('button', { name: slotLabel, exact: true })
  await expect(staleSlot).toBeVisible()
  const slotsBeforeBooking = await slotButtons(secondPage).count()

  await staleSlot.click()
  await bookSlot(secondPage, secondGuest)

  await expect(secondPage.getByText('Это время уже занято. Выберите другой слот.')).toBeVisible()
  await expect(secondPage.getByRole('button', { name: slotLabel, exact: true })).toHaveCount(0)
  await expect(secondPage.getByLabel('Имя')).toHaveCount(0)
  await expect.poll(() => slotButtons(secondPage).count()).toBe(slotsBeforeBooking - 1)
  await expect(slotButtons(secondPage).first()).toBeVisible()
})
