# Календарь звонков

[![hexlet-check](https://github.com/artemmaslov1993artemmaslov-dotcom/ai-for-developers-project-386/actions/workflows/hexlet-check.yml/badge.svg)](https://github.com/artemmaslov1993artemmaslov-dotcom/ai-for-developers-project-386/actions)

Разработайте совместно с ИИ сервис для бронирования календаря

Учебный проект Хекслета: https://ru.hexlet.io/programs/ai-for-developers
Как это должно работать: https://files.hexlet.app/a/2ipc5m

## Стек

- TypeScript, монорепозиторий npm workspaces
- `server/` — Fastify, Node.js 24
- `web/` — Vite + React + Mantine
- `api/` — TypeSpec → OpenAPI → клиентский SDK (`@hey-api/openapi-ts`)
- Проверки: Vitest, oxlint, oxfmt, tsc; окружение и задачи — mise, git-хуки — hk

## Установка

Требуется [mise](https://mise.jdx.dev/) (например, `winget install jdx.mise` на Windows). Версии Node.js и hk установятся автоматически из `mise.toml`.

```bash
git clone https://github.com/artemmaslov1993artemmaslov-dotcom/ai-for-developers-project-386.git
cd ai-for-developers-project-386
mise install
mise run setup
hk install --mise # git-хуки: линтер на pre-commit, Conventional Commits на commit-msg
```

## Запуск

Для локальной разработки с PostgreSQL задайте `DATABASE_URL` со строкой подключения; миграции и начальное наполнение единственного Владельца календаря применяются автоматически при старте. Без `DATABASE_URL` сервер запускается с хранилищем в памяти — этого достаточно для Docker и демо-деплоя.

В двух терминалах:

```bash
mise run dev-server # бекенд на http://localhost:3000
mise run dev-web    # фронтенд на http://localhost:5173, проксирует /api на бекенд
```

Проверки одной командой (локально и в GitHub Actions): `mise run check`. Рабочие команды и правила — в [AGENTS.md](AGENTS.md).

## Docker

Образ собирается из корня репозитория и запускает API и собранный фронтенд одним процессом. Порт берётся из `PORT`.

```bash
docker build -t call-calendar .
docker run --rm -e PORT=8080 -p 8080:8080 call-calendar
```

Приложение будет доступно на `http://localhost:8080`, проверка живости — `/api/health`. `DATABASE_URL` в контейнере не нужен: без него сервер использует хранилище в памяти.

## Деплой на Render

Публичная ссылка: https://call-calendar-386-nkbo.onrender.com (план free).

Сервис создаётся из этого репозитория по `Dockerfile`. Конфигурация Render MCP лежит в [`opencode.json`](opencode.json): URL `https://mcp.render.com/mcp`, ключ подставляется из переменной окружения, в репозитории его нет.

Подключение MCP:

1. Создайте API key в Render: Dashboard → Account Settings → API Keys.
2. Выставьте переменную окружения `RENDER_API_KEY` в своей оболочке (в файлы репозитория ключ не записывайте).
3. Перезапустите OpenCode и проверьте `/mcps` или `opencode mcp list` — сервер `render` должен быть подключён.

### Хранение данных

В деплое `DATABASE_URL` не задан, поэтому данные хранятся в памяти процесса. После перезапуска, редеплоя или засыпания бесплатного сервиса Render (после 15 минут без запросов) созданные Типы мероприятий и Бронирования сбрасываются. Для постоянного хранения задайте `DATABASE_URL` на PostgreSQL и примените миграции из `server/migrations/` — сервер делает это при старте.

## Релизы

Версия проекта — поле `version` в корневом `package.json`. На каждый push в `main` workflow [`.github/workflows/release-please.yml`](.github/workflows/release-please.yml) запускает [release-please](https://github.com/googleapis/release-please), который по Conventional Commits готовит release-PR: обновляет `CHANGELOG.md` и версию в `package.json`. Версию поднимают `feat` (minor) и `fix` (patch), а вместе с ним `perf` и обновления зависимостей; остальные типы версию не меняют, и попадают ли они в CHANGELOG, решают настройки release-please по умолчанию (служебные `chore`, `ci`, `docs`, `refactor`, `test`, `build`, `style` скрыты). Merge этого PR создаёт git-тег и GitHub Release; вручную версию поднимать не нужно.

Workflow запрашивает у `GITHUB_TOKEN` права `contents: write` и `pull-requests: write`. Чтобы release-PR создавался, в настройках репозитория (Settings → Actions → General → Workflow permissions) должно быть разрешено «Allow GitHub Actions to create and approve pull requests».

## Использование

Сервис работает для одного предустановленного Владельца календаря с часовым поясом `Europe/Moscow` и фиксированным расписанием: понедельник–пятница, 10:00–18:00. Регистрации и входа нет.

### Владелец календаря

1. На главной нажмите «Создать Тип мероприятия» или откройте `/events/new`.
2. Заполните идентификатор (3–50 строчных латинских букв, цифр и дефисов, например `team-call`), название, необязательное описание и длительность от 15 до 240 минут, кратную 15.
3. После создания сервис покажет постоянную ссылку вида `/events/team-call`, кнопку копирования, а также действия «Создать ещё» и «Перейти к Бронированиям».
4. Общий список текущих и предстоящих Бронирований доступен по `/bookings` и через ссылку «Бронирования» в навигации. В нём видны название Типа мероприятия, дата и время начала и окончания по `Europe/Moscow`, имя, email и необязательный комментарий Гостя. Записи с прошедшим временем окончания в список не попадают.

Тип мероприятия неизменяем: после создания его нельзя отредактировать, скрыть или удалить.

### Гость

1. Откройте каталог `/events` или прямую ссылку `/events/{идентификатор}`.
2. Выберите дату в ближайших 14 календарных днях и свободный слот.
3. Введите имя, email и при желании комментарий, затем подтвердите Бронирование.
4. После успеха отображается подтверждение с датой, временем начала и окончания и часовым поясом.

Доступность общая для всех Типов мероприятий: занятое время исключается, а старт ровно в момент окончания другого Бронирования разрешён. Если слот заняли параллельно, сервис сообщит об этом и предложит выбрать другое время, сохранив введённые данные.

В MVP нет уведомлений на email, интеграций с внешними календарями, отмены и переноса Бронирований, нескольких Владельцев, авторизации, приватности, места проведения и списка участников.
---

<details>
<summary>Автоматические тесты Хекслета</summary>

Тесты запускаются на каждый коммит. За запуск отвечает файл `.github/workflows/hexlet-check.yml` — не удаляйте и не переименовывайте ни его, ни репозиторий.

</details>

## О Хекслете

[Хекслет](https://ru.hexlet.io/) — школа программирования: авторские программы обучения с практикой, поддержкой наставников и реальными проектами, которые остаются в резюме. Этот репозиторий — один из таких проектов.
