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

export function eventTypeNotFound() {
  return {
    error: {
      code: 'EVENT_TYPE_NOT_FOUND',
      message: 'Тип мероприятия не найден.',
    },
  }
}

export function slotNotBookable() {
  return {
    error: {
      code: 'SLOT_NOT_BOOKABLE',
      message: 'Выбранное время недоступно для записи.',
    },
  }
}

export function slotUnavailable() {
  return {
    error: {
      code: 'SLOT_UNAVAILABLE',
      message: 'Это время уже занято.',
    },
  }
}
