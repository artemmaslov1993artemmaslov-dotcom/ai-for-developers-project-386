import { PostgreSqlContainer } from '@testcontainers/postgresql'
import { Pool } from 'pg'
import { Wait } from 'testcontainers'
import { buildApp } from './app.ts'
import { initializeDatabase } from './database.ts'
import { PostgresRepository } from './postgresRepository.ts'

const port = Number(process.env.PORT ?? 3000)

const container = await new PostgreSqlContainer('postgres:17.6-alpine')
  .withWaitStrategy(Wait.forHealthCheck())
  .start()

const pool = new Pool({ connectionString: container.getConnectionUri() })

await initializeDatabase(pool)

const app = buildApp({ repository: new PostgresRepository(pool), clock: () => new Date() })
await app.listen({ port, host: '0.0.0.0' })

console.log(`[e2e] API server listening on http://127.0.0.1:${port}`)

let stopping = false

async function shutdown(signal: NodeJS.Signals) {
  if (stopping) {
    return
  }

  stopping = true
  console.log(`[e2e] received ${signal}, shutting down`)

  try {
    await app.close()
    await container.stop()
  } finally {
    process.exit(0)
  }
}

process.on('SIGTERM', () => {
  void shutdown('SIGTERM')
})
process.on('SIGINT', () => {
  void shutdown('SIGINT')
})
