import { Pool } from 'pg'
import { buildApp } from './app.ts'
import { initializeDatabase } from './database.ts'
import { InMemoryRepository } from './inMemoryRepository.ts'
import { PostgresRepository } from './postgresRepository.ts'
import type { CalendarRepository } from './repository.ts'

const port = Number(process.env.PORT ?? 3000)
const databaseUrl = process.env.DATABASE_URL
const staticRoot = process.env.WEB_DIST_DIR

async function createRepository(): Promise<CalendarRepository> {
  if (!databaseUrl) {
    console.warn('DATABASE_URL is not set, using in-memory storage; data resets on restart')
    return new InMemoryRepository()
  }

  const pool = new Pool({ connectionString: databaseUrl })

  try {
    await initializeDatabase(pool)
  } catch (error) {
    await pool.end()
    throw error
  }

  return new PostgresRepository(pool)
}

let repository: CalendarRepository

try {
  repository = await createRepository()
} catch (error) {
  console.error(error)
  process.exit(1)
}

const app = buildApp({ repository, clock: () => new Date() }, { logger: true, staticRoot })

try {
  await app.listen({ port, host: '0.0.0.0' })
} catch (err) {
  app.log.error(err)
  await app.close()
  process.exit(1)
}
