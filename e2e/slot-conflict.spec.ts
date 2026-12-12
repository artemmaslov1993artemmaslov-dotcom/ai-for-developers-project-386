import { expect, test } from '@playwright/test'
import {
  OWNER_TIME_ZONE,
  createEventType,
  dateWithoutWeekday,
  selectDayWithSlots,
  slotButtons,
  waitForAvailability,
} from './helpers'

test('second guest sees the taken slot and refreshed availability', async ({ browser }) => {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  const eventType = {
    id: `e2e-conflict-${suffix}`,
    title: `E2E конфликт ${suffix}`,
    durationMinutes: 30,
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
  await firstPage.getByLabel('Имя').fill(`Первый гость ${suffix}`)
  await firstPage.getByLabel('Email').fill(`first-${suffix}@example.com`)
  await firstPage.getByRole('button', { name: 'Подтвердить бронирование' }).click()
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
  await secondPage.getByLabel('Имя').fill(`Второй гость ${suffix}`)
  await secondPage.getByLabel('Email').fill(`second-${suffix}@example.com`)
  await secondPage.getByRole('button', { name: 'Подтвердить бронирование' }).click()

  await expect(secondPage.getByText('Это время уже занято. Выберите другой слот.')).toBeVisible()
  await expect(secondPage.getByRole('button', { name: slotLabel, exact: true })).toHaveCount(0)
  await expect(secondPage.getByLabel('Имя')).toHaveCount(0)
  await expect.poll(() => slotButtons(secondPage).count()).toBe(slotsBeforeBooking - 1)
  await expect(slotButtons(secondPage).first()).toBeVisible()
})
