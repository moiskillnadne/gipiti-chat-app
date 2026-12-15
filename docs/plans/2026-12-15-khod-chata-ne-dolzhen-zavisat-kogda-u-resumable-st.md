---
date: 2026-12-15
status: done
branch: fix/chat-hang-on-redis-drop
session: 1fa0c5ce-2979-47f7-8967-37391d448140
---

# Ход чата не должен зависать, когда у resumable-stream падает Redis-сокет

## Context

15.12 в 08:09 UTC и 03.12 в 10:27 UTC запрос `POST /api/chat` висел до таймаута 800 с (504), модель не вызывалась (в AI Gateway за это время запросов к модели нет). Vercel прислал алерт «Function Duration increased 18×».

Цепочка (проверена по `node_modules`):
1. `resumable-stream` 2.2.12 сам создаёт два клиента `redis` 5 (`createClient({ url })`) и **не вешает на них `on("error")`**.
2. На прогретом экземпляре Redis закрыл простаивающее соединение. При следующем запросе `@redis/client` в `#onSocketError` сначала делает `emit('error')`, потом запускает переподключение. Без слушателя `emit` бросает исключение (`Uncaught Exception: Socket closed unexpectedly`), и до переподключения дело не доходит.
3. Клиент остаётся `isOpen && !isReady`, команды уходят в offline-очередь навсегда.
4. `route.ts` ждёт `streamContext.createNewResumableStream(...)` (`SET` + `SUBSCRIBE`) **до** создания потока. Поэтому `execute` не запускается, модель не вызывается, `turnAbort.armDeadline()` не взводится, «Стоп» не помогает, слот хода держится до TTL.

Цель: (а) убрать первопричину, чтобы клиенты resumable-stream переподключались сами; (б) ход больше никогда не должен зависеть от Redis до первого байта: если поток возобновления не создан за 5 с, отдаём обычный поток без возобновления.

## Подход

### 1. Свои Redis-клиенты для resumable-stream (`app/(chat)/api/chat/_lib/stream-context.ts`)
- Создавать `publisher` и `subscriber` самим через `createClient` из `redis` с URL `process.env.REDIS_URL || process.env.KV_URL` (как `getRedisUrl` библиотеки) и вешать на каждый `on("error", …)` с `console.warn("[chat-stream] redis client error", { role }, error)`. С этим слушателем `@redis/client` переподключается сам, а очередь команд доходит после `ready`.
- Библиотека не вызывает `connect()` у переданных клиентов (`runtime.js`: `initPromises` заполняется только для своих). Поэтому `connect()` вызываем сами, без await (`isOpen` становится true синхронно, команды ждут в очереди до `ready`), с `.catch(warn)`.
- Передать их в `createResumableStreamContext({ waitUntil: after, publisher, subscriber })`. Если библиотека не принимает тип клиента `redis` напрямую, сделать узкий адаптер под её `Publisher`/`Subscriber` (`resumable-stream/dist/types.d.ts`), без `any`.
- Нет URL: `null` и одна строка в логе, как сейчас. URL не `redis://`/`rediss://` (например, REST-адрес Upstash): тоже `null` с одним предупреждением. Проверка как `isRedisUrl` в `stop-signal.ts`; повторить её локально или вынести в общий хелпер рядом.

### 2. Таймаут и запасной путь при создании потока (новый `app/(chat)/api/chat/_lib/resumable-turn-stream.ts`)
- `createTurnStream({ streamContext, streamId, makeStream, timeoutMs = RESUMABLE_STREAM_START_TIMEOUT_MS (5_000), logContext })` → `Promise<{ stream: ReadableStream<string>; isResumable: boolean }>`.
- Защита от двойного запуска хода: владелец потока выбирается один раз (`"resumable" | "bare"`). Библиотеке передаётся `makeStream`, который вызывает настоящий `makeStream` только если первым его «занял» resumable. Иначе он возвращает пустой закрытый `ReadableStream`, чтобы библиотека, ожившая через минуту, не запустила модель второй раз.
- Успел за таймаут: `{ stream, isResumable: true }`. Таймаут или reject: если bare удалось занять, лог `[chat-stream] resumable stream unavailable, streaming without resume` (`chatId`, `turnId`, `reason: "timeout" | "error"`) и `{ stream: makeStream(), isResumable: false }`. Если библиотека уже заняла (вызвала `makeStream`), дождаться её промиса.
- Поздний reject оставленного промиса (в том числе `after()` вне request scope) ловится и логируется одной строкой, без unhandled rejection.

### 3. `app/(chat)/api/chat/route.ts`
- Вынести в две локальные функции то, что сейчас делается при `!streamContext`: подписку `request.signal` → `turnAbort.requestAbort` (стр. 171–179) и регистрацию `after(() => turnDone)` / `handlerDone` / `ctx.turnSettlement.promise` (стр. 233–243). Без контекста вызывать их **там же и в том же порядке, что сейчас**: путь без Redis не меняется, на нём стоят характеризационные тесты.
- Строки 372–377 заменить на `createTurnStream(...)`. При `isResumable: false` вызвать обе функции до `return new Response(...)`: без возобновления разрыв соединения означает «стоп», и `after()` должен держать функцию до расчёта.

### 4. `app/(chat)/api/chat/[id]/stream/route.ts`
- `resumeExistingStream` обернуть тем же таймаутом (5 с). По таймауту `console.warn("[chat-stream] resumeExistingStream timed out")` и `stream = null`, то есть существующий путь «нечего возобновлять» (state / реплей из БД). Поток, пришедший после таймаута, отменить (`cancel()`), чтобы не висела подписка.

### 5. Документация
- CLAUDE.md, «Chat request flow», п. 8: свои клиенты с `error`-слушателями, 5-секундный старт с запасным путём без возобновления, ссылка на этот план.

## Файлы

- `app/(chat)/api/chat/_lib/stream-context.ts`: свои клиенты.
- `app/(chat)/api/chat/_lib/resumable-turn-stream.ts` (новый): таймаут, однократный владелец.
- `app/(chat)/api/chat/route.ts`: подключение и вынесенные функции для пути без возобновления.
- `app/(chat)/api/chat/[id]/stream/route.ts`: таймаут на resume.
- Тесты: `_lib/__tests__/resumable-turn-stream.test.ts`, `_lib/__tests__/stream-context.test.ts` (новые), новые кейсы в `[id]/stream/__tests__/route.test.ts`, новый `app/(chat)/api/chat/__tests__/resumable-fallback-route.test.ts` (каркас моков как в `chat-model-route.test.ts`).
- `CLAUDE.md`, этот план.

Переиспользовать: `waitWithTimeout` (`_lib/turn-lifecycle.ts`) как образец гонки с таймаутом (он возвращает boolean, а здесь нужно значение, поэтому, скорее всего, нужен свой маленький race); `isRedisUrl` из `stop-signal.ts`.

## Порядок работы

1. Отдельный git worktree от `origin/main` (`.claude/worktrees/fix-chat-redis-hang`, ветка `fix/chat-hang-on-redis-drop`), чтобы не трогать ветку `feat/model-picker-redesign` в основной копии. Перенести туда этот план из `docs/plans/` основной копии и поправить `branch:`.
2. Код пишет `coder` (Sonnet) по брифу, шаги 1–5 одним заходом с тестами (AAA, моки по `@/`-путям; пакеты `redis` и `resumable-stream` мокаются по имени).
3. `pnpm check:fast`, затем критик `review` (Opus) по диффу; правки отправляются тому же `coder`.
4. Финальное чтение диффа, `pnpm check` и `pnpm check:characterization-diff`.

## Риски

- **Двойной вызов модели**, если библиотека оживёт после запасного пути. Закрыто однократным владельцем, есть отдельный тест.
- **Ход на запасном пути нельзя возобновить** после перезагрузки страницы. Это приемлемо: остаётся реплей из БД, а раньше такой ход висел 800 с.
- **Путь без Redis изменится незаметно.** Порядок вызовов сохраняем; это проверяют характеризационные тесты `tests/characterization/chat-post.test.ts`, которые мокают `getStreamContext: () => null`.
- **Типы клиента `redis` против интерфейсов библиотеки.** Если не сойдутся, нужен адаптер; `any` и `as unknown as` не используем.
- **5 с — лишняя задержка первого байта**, но только при сбое Redis. Обычный `SET` + `SUBSCRIBE` занимает десятки миллисекунд, холодное подключение по TLS меньше секунды.

## Вне объёма

- `requestChatStop` в `POST /api/chat/[id]/stop` ждёт Redis без таймаута, и при недоступном Redis запрос «Стоп» может висеть. Модель это не блокирует; отдельная задача, если всплывёт.

## Проверка

- Юнит-тесты:
  - `createTurnStream`: успех; таймаут → bare и `makeStream` вызван ровно один раз, поздний вызов библиотеки получает пустой поток; reject → bare; поздний reject не даёт unhandled rejection.
  - `stream-context`: у обоих клиентов есть `error`-слушатель, `emit("error")` не бросает, `connect` вызван, клиенты переданы в контекст; без URL возвращается `null`.
  - Маршрут возобновления: зависший `resumeExistingStream` по таймауту уходит в существующий запасной путь.
  - Маршрут POST: зависший `createNewResumableStream` даёт 200 SSE, обработчик хода запускается один раз, регистрируются хуки пути без возобновления.
- `pnpm check` (typecheck, Biome, unit, build) и `pnpm check:characterization-diff`.
- Воспроизведение на живом Redis, если локально поднимается `redis:7` в Docker: скрипт в scratchpad создаёт клиент, делает `CLIENT KILL` его соединения и потом `SET`. Без слушателя `SET` висит, со слушателем выполняется после переподключения.
- После деплоя: в логах нет `Task timed out after 800 seconds` на `/api/chat`, а строку `[chat-stream] resumable stream unavailable` проверять по `vercel logs` (см. память про Vercel-логи).

## Отступления от плана

- В `createTurnStream` добавлен `onFallback`: вызывается один раз прямо перед сборкой bare-потока. `abortWhenClientLeaves` и `keepAliveUntilSettled` регистрируются до старта продюсера (раньше после возврата ход уже успевал запустить вызов провайдера, даже если клиент ушёл за 5 с ожидания). Поле `isResumable` оставлено в результате.
- После перехода в bare библиотечный вызов больше не держит замыкание хода: фабрика потока обнуляется, поздний вызов обёртки получает пустой закрытый поток.
- Ошибки Redis-клиентов логируются один раз за эпизод обрыва (только сообщение, без стека), при `ready` пишется `redis client reconnected`. Во время простоя каждая попытка переподключения порождает `error` примерно раз в секунду.
- Логика `REDIS_URL || KV_URL` и проверка `rediss?://` вынесены в `_lib/redis-url.ts` и используются в `stream-context.ts` и `stop-signal.ts` (в `stop-signal.ts` только импорт, поведение прежнее).
- Добавлен интеграционный тест на живом Redis (`_lib/__integration__/stream-context-redis.integration.test.ts`, нужен `TEST_REDIS_URL`): `CLIENT KILL ID` обоих соединений, следующий ход снова resumable быстрее 5 с.

## Решения, которые не приняты

- Не задаём `commandsQueueMaxLength`: переполненная очередь отклонит `publish` в цикле чтения библиотеки (на каждый чанк), это unhandled rejection, который останавливает живой поток.
- Не повторяем `createNewResumableStream` после отказа: сначала смотрим в логах после деплоя, как часто бывает `reason: "error"`.
