import { Pool } from 'pg'
import { buildApp } from './app.ts'
import { initializeDatabase } from './database.ts'

const port = Number(process.env.PORT ?? 3000)
const databaseUrl = process.env.DATABASE_URL

if (!databaseUrl) {
  console.error('DATABASE_URL is required')
  process.exit(1)
}

const pool = new Pool({ connectionString: databaseUrl })
const app = buildApp({ pool, clock: () => new Date() })

try {
  await initializeDatabase(pool)
  await app.listen({ port, host: '0.0.0.0' })
} catch (err) {
  app.log.error(err)
  await app.close()
  process.exit(1)
}
