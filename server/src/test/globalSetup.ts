import { PostgreSqlContainer } from '@testcontainers/postgresql'
import { Wait } from 'testcontainers'
import type { TestProject } from 'vitest/node'

declare module 'vitest' {
  interface ProvidedContext {
    databaseUrl: string
  }
}

export async function setup(project: TestProject) {
  const container = await new PostgreSqlContainer('postgres:17.6-alpine')
    .withWaitStrategy(Wait.forHealthCheck())
    .start()

  project.provide('databaseUrl', container.getConnectionUri())

  return async () => {
    await container.stop()
  }
}
