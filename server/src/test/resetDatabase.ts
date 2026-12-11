import type { Pool } from 'pg'
import { seedOwner } from '../database.ts'

export async function resetDatabase(pool: Pool) {
  await pool.query('TRUNCATE event_types')
  await seedOwner(pool)
}
