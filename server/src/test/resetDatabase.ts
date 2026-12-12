import type { Pool } from 'pg'

export async function resetDatabase(pool: Pool) {
  await pool.query('TRUNCATE bookings, event_types')
}
