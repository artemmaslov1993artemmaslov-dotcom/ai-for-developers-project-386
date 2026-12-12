import { expect, test } from '@playwright/test'
import {
  OWNER_TIME_ZONE,
  createEventType,
  dateWithoutWeekday,
  selectDayWithSlots,
  slotButtons,
  waitForAvailability,
} from './helpers'

test('owner creates an event type and a guest books a free slot', async ({ page }) => {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  const eventType = {
    id: `e2e-main-${suffix}`,
    title: `E2E звонок ${suffix}`,
    description: 'Основной сценарий',
    durationMinutes: 30,
  }
  const guest = {
    name: `Гость ${suffix}`,
    email: `guest-${suffix}@example.com`,
    comment: `Комментарий ${suffix}`,
  }

  await createEventType(page, eventType)

  await page.getByRole('link', { name: `/events/${eventType.id}` }).click()
  await expect(page.getByRole('heading', { name: eventType.title })).toBeVisible()
  await expect(page.getByText(`Часовой пояс: ${OWNER_TIME_ZONE}`)).toBeVisible()
  await waitForAvailability(page)

  const { dateLabel } = await selectDayWithSlots(page, 1)
  const slot = slotButtons(page).first()
  const slotLabel = (await slot.innerText()).trim()
  await slot.click()

  await page.getByLabel('Имя').fill(guest.name)
  await page.getByLabel('Email').fill(guest.email)
  await page.getByLabel('Комментарий').fill(guest.comment)
  await page.getByRole('button', { name: 'Подтвердить бронирование' }).click()

  await expect(page.getByRole('heading', { name: 'Бронирование создано' })).toBeVisible()

  const bookingDate = dateWithoutWeekday(dateLabel)
  const [slotStart, slotEnd] = slotLabel.split('–')
  const confirmation = page.getByText(`${bookingDate}, ${slotLabel} (${OWNER_TIME_ZONE})`, {
    exact: true,
  })
  await expect(confirmation).toBeVisible()
  await expect(confirmation).toContainText(slotStart)
  await expect(confirmation).toContainText(slotEnd)
  await expect(page.getByText(eventType.title, { exact: true })).toBeVisible()

  await page.goto('/bookings')
  await expect(page.getByRole('heading', { name: 'Бронирования' })).toBeVisible()
  await expect(page.getByText(eventType.title, { exact: true })).toBeVisible()
  await expect(page.getByText(`${bookingDate}, ${slotLabel} (${OWNER_TIME_ZONE})`)).toBeVisible()
  await expect(page.getByText(guest.name, { exact: true })).toBeVisible()
  await expect(page.getByText(guest.email, { exact: true })).toBeVisible()
  await expect(page.getByText(guest.comment, { exact: true })).toBeVisible()
})
