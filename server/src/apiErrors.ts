export function validationError(fields: Record<string, string>) {
  return {
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Проверьте поля формы.',
      fields,
    },
  }
}

export function internalError() {
  return {
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Внутренняя ошибка сервера.',
    },
  }
}
