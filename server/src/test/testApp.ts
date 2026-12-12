import type { FastifyInstance } from 'fastify'
import { Pool } from 'pg'
import { expect, inject } from 'vitest'
import { buildApp } from '../app.ts'
import { initializeDatabase } from '../database.ts'
import { PostgresRepository } from '../postgresRepository.ts'
import { resetDatabase } from './resetDatabase.ts'

export type TestApp = {
  app: FastifyInstance
  pool: Pool
  baseUrl: string
  now: Date
  reset: () => Promise<void>
  createEventType: (id: string, durationMinutes: number) => Promise<void>
  close: () => Promise<void>
}

export async function startTestApp(initialNow: string): Promise<TestApp> {
  let now = new Date(initialNow)
  const pool = new Pool({ connectionString: inject('databaseUrl') })

  await initializeDatabase(pool)

  const app = buildApp(
    { repository: new PostgresRepository(pool), clock: () => now },
    { logger: false },
  )
  const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' })

  return {
    app,
    pool,
    baseUrl,
    get now() {
      return now
    },
    set now(value: Date) {
      now = value
    },
    async reset() {
      now = new Date(initialNow)
      await resetDatabase(pool)
    },
    async createEventType(id, durationMinutes) {
      const response = await fetch(`${baseUrl}/api/event-types`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, title: `Тип ${id}`, durationMinutes }),
      })

      expect(response.status).toBe(201)
    },
    async close() {
      await app.close()
    },
  }
}
