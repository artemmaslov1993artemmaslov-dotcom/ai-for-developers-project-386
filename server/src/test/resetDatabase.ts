import type { Pool } from 'pg'
import { seedOwner, seedWeeklySchedule } from '../database.ts'

export async function resetDatabase(pool: Pool) {
  await pool.query('TRUNCATE bookings, event_types')
  await seedOwner(pool)
  await seedWeeklySchedule(pool)
}
