import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import { validationError } from './apiErrors.ts'

type EventTypeInput = {
  id: string
  title: string
  description?: string
  durationMinutes: number
}

export type EventTypeRow = {
  id: string
  title: string
  description: string | null
  duration_minutes: number
  created_at: Date
}

type ValidationResult =
  | { ok: true; data: EventTypeInput }
  | { ok: false; fields: Record<string, string> }

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validateEventType(body: unknown): ValidationResult {
  if (!isObject(body)) {
    return { ok: false, fields: { body: 'Ожидался объект JSON.' } }
  }

  const fields: Record<string, string> = {}
  const id = body.id
  const title = body.title
  const description = body.description
  const durationMinutes = body.durationMinutes

  if (
    typeof id !== 'string' ||
    id.length < 3 ||
    id.length > 50 ||
    !/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(id) ||
    id === 'new'
  ) {
    fields.id = 'Используйте 3–50 строчных латинских букв, цифр и дефисов; new зарезервировано.'
  }

  if (typeof title !== 'string' || title.trim().length < 1 || title.trim().length > 100) {
    fields.title = 'Название должно содержать от 1 до 100 символов.'
  }

  if (
    description !== undefined &&
    (typeof description !== 'string' || description.trim().length > 1000)
  ) {
    fields.description = 'Описание должно содержать не более 1000 символов.'
  }

  if (
    typeof durationMinutes !== 'number' ||
    !Number.isInteger(durationMinutes) ||
    durationMinutes < 15 ||
    durationMinutes > 240 ||
    durationMinutes % 15 !== 0
  ) {
    fields.durationMinutes = 'Длительность должна быть целым числом от 15 до 240, кратным 15.'
  }

  if (Object.keys(fields).length > 0) {
    return { ok: false, fields }
  }

  return {
    ok: true,
    data: {
      id: id as string,
      title: (title as string).trim(),
      description: (description as string | undefined)?.trim() || undefined,
      durationMinutes: durationMinutes as number,
    },
  }
}

function hasSqlState(error: unknown, code: string) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code
}

export function toEventType(row: EventTypeRow) {
  return {
    id: row.id,
    title: row.title,
    ...(row.description === null ? {} : { description: row.description }),
    durationMinutes: row.duration_minutes,
    createdAt: row.created_at.toISOString(),
  }
}

export function registerEventTypeRoutes(app: FastifyInstance, pool: Pool, clock: () => Date) {
  app.get('/api/event-types', async () => {
    const result = await pool.query<EventTypeRow>(`
      SELECT id, title, description, duration_minutes, created_at
      FROM event_types
      ORDER BY created_at, id
    `)

    return { items: result.rows.map(toEventType) }
  })

  app.post<{ Body: unknown }>('/api/event-types', async (request, reply) => {
    const validation = validateEventType(request.body)

    if (!validation.ok) {
      return reply.status(400).send(validationError(validation.fields))
    }

    const { id, title, durationMinutes } = validation.data
    const description = validation.data.description ?? null

    try {
      const result = await pool.query<EventTypeRow>(
        `
          INSERT INTO event_types (id, owner_id, title, description, duration_minutes, created_at)
          VALUES ($1, 1, $2, $3, $4, $5)
          RETURNING id, title, description, duration_minutes, created_at
        `,
        [id, title, description, durationMinutes, clock().toISOString()],
      )

      return reply.status(201).send(toEventType(result.rows[0]))
    } catch (error) {
      if (hasSqlState(error, '23505')) {
        return reply.status(409).send({
          error: {
            code: 'EVENT_TYPE_ID_TAKEN',
            message: 'Этот идентификатор уже занят.',
            fields: { id: 'Выберите другой идентификатор.' },
          },
        })
      }

      throw error
    }
  })
}
