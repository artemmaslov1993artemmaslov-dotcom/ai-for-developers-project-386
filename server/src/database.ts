import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Pool, PoolClient } from 'pg'

const migrationsDirectory = fileURLToPath(new URL('../migrations/', import.meta.url))
const migrationLockKey = 413_972

async function runMigrations(pool: Pool) {
  const client: PoolClient = await pool.connect()

  try {
    await client.query('SELECT pg_advisory_lock($1)', [migrationLockKey])
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `)

    const applied = await client.query<{ version: string }>('SELECT version FROM schema_migrations')
    const appliedVersions = new Set(applied.rows.map((row) => row.version))
    const files = (await readdir(migrationsDirectory))
      .filter((file) => file.endsWith('.sql'))
      .sort()

    for (const file of files) {
      if (appliedVersions.has(file)) {
        continue
      }

      const sql = await readFile(join(migrationsDirectory, file), 'utf8')

      try {
        await client.query('BEGIN')
        await client.query(sql)
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file])
        await client.query('COMMIT')
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    }
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [migrationLockKey])
    } finally {
      client.release()
    }
  }
}

export async function seedOwner(pool: Pool) {
  await pool.query(`
    INSERT INTO owner_profile (id, display_name, time_zone)
    VALUES (1, 'Владелец календаря', 'Europe/Moscow')
    ON CONFLICT (id) DO NOTHING
  `)
}

export async function seedWeeklySchedule(pool: Pool) {
  await pool.query(`
    INSERT INTO weekly_schedule (owner_id, weekday, start_local, end_local)
    VALUES
      (1, 1, '10:00', '18:00'),
      (1, 2, '10:00', '18:00'),
      (1, 3, '10:00', '18:00'),
      (1, 4, '10:00', '18:00'),
      (1, 5, '10:00', '18:00')
    ON CONFLICT (owner_id, weekday)
    DO UPDATE SET start_local = EXCLUDED.start_local, end_local = EXCLUDED.end_local
  `)
}

export async function initializeDatabase(pool: Pool) {
  await runMigrations(pool)
  await seedOwner(pool)
  await seedWeeklySchedule(pool)
}
