---
date: 2026-12-07
status: done
session: 4a2d1f40-804b-4e4f-a5c3-e1b6fd33dc3c
---

# Обновление AI SDK до 7.1.1 (мажор 7)

## Контекст

PR #354 (`4c41266`, 2026-12-07) довёл `ai` до 6.0.343, последнего релиза мажора 6. Мажор 7 был
вынесен в отдельную задачу, потому что меняет поведение на путях денег и надёжности: `usage`
становится суммой по шагам, из `usage` уходят `cachedInputTokens` / `reasoningTokens`, `onChunk`
получает все части потока, после Stop не вызывается `onEnd`, телеметрия уезжает в отдельный пакет,
пакеты становятся ESM-only. Голосовой ввод (PR #355) уже держит вторую копию SDK под псевдонимом
`ai-v7`; после обновления копия должна остаться одна.

Цель: `package.json` и lock-файл на версиях ниже, по одной копии каждого пакета SDK, а списание за
ход (`chargeUsage`, одна строка `Transaction` на ход) и поведение Stop / обрыва / перезагрузки не
меняются. Каждое изменение поведения либо доказано безвредным, либо закрыто правкой с тестом,
который без правки падает. PR против `main`, не мержить.

Источники: гид `node_modules/ai/docs/08-migration-guides/23-migration-guide-7-0.mdx`, `CHANGELOG.md`
7.0.0 → 7.1.1, сравнение `src/` версий 6.0.343 и 7.1.1 (`ai`, `@ai-sdk/gateway`, `@ai-sdk/react`,
`@ai-sdk/provider`, `@ai-sdk/provider-utils`, `@ai-sdk/google`). Номера строк ниже относятся к
`ai@7.1.1/src/generate-text/stream-text.ts`, если не сказано иное.

## Версии

| Пакет | Было | Станет |
|---|---|---|
| `ai` | 6.0.343 | 7.1.1 |
| `@ai-sdk/react` | 3.0.346 | 4.0.196 |
| `@ai-sdk/gateway` | 3.0.248 | 4.0.163 |
| `@ai-sdk/provider` | 3.0.19 | 4.0.40 |
| `@ai-sdk/google` (только типы) | 3.0.152 | 4.0.133 |
| `@ai-sdk/provider-utils` (транзитивный) | 4.0.69 | 5.0.88 |
| `@ai-sdk/otel` (новый, см. A7) | нет | 1.0.191 |
| `ai-v7` (псевдоним `npm:ai@7.1.1`) | есть | удалён |

Все версии закреплены точно. `ai@7.1.1` сам зависит ровно от gateway 4.0.163, provider 4.0.40,
provider-utils 5.0.88, поэтому копий не будет две. Node ≥ 22: локально 22.14, CI 22.

## Изменения поведения

### A. Нужна правка и тест

**A1. `usage` в `onEnd` стал суммой по шагам (деньги).** В v6 `onFinish` получал `usage` последнего
шага и `totalUsage` суммы; в v7 `usage === totalUsage` (`:2005-2088`), шаг лежит в `finalStep`.
`text-chat.ts` передаёт `usage` в `mergeUsage`: из него берутся счётчики токенов в `AppUsage`
(`Chat.lastContext`, часть `data-usage`) и цена TokenLens, когда шлюз не прислал стоимость.
Правка: в `mergeUsage` идёт `finalStep.usage`, в `lifecycle.beginFinish` идёт сумма,
`sumGatewayCostUsd(steps)` остаётся. Тест (пишется на 6.0.343 до обновления): ход из двух шагов
через `runTextChat` и настоящий `streamText`; закреплены аргументы `chargeUsageSafe` и
`ctx.lastUsage` в двух вариантах, со стоимостью шлюза и без неё. Без правки во втором варианте
цена и токены становятся суммой двух шагов.

**A2. `cachedInputTokens` и `reasoningTokens` исчезли из `LanguageModelUsage` (деньги).**
`asLanguageModelUsage` их больше не ставит (`types/usage.ts:81-102`). TokenLens 1.3.0
(`breakdownTokens`) читает именно эти два поля и не читает `inputTokenDetails` /
`outputTokenDetails`, так что запасная цена теряет слагаемые кэша и рассуждений: обычный ход без
стоимости шлюза, оценка шага при Stop, шаги без стоимости при ошибке. Правка: помощник
`withLegacyTokenFields(usage)` в `_lib/usage.ts` добавляет оба поля из деталей; вызывается в
`resolveUsageSummary` и `priceUsageUsd` перед TokenLens. `sumStepUsage` перестаёт писать поля в
тип SDK, тип `AppUsage` получает их как необязательные (форма записи в `lastContext` та же).
Тест: отдельный файл с настоящим TokenLens и каталогом-фикстурой (существующий `usage.test.ts`
подменяет `tokenlens/helpers` константой и правку не заметит). `usage` берётся из настоящего
прогона `streamText` с мок-моделью, а не из литерала: литерал с полем `cachedInputTokens` прошёл
бы и без помощника. Ожидается тот же USD, что закреплён на 6.0.343; без помощника сумма меньше.
То же требование к варианту A1 «без стоимости шлюза».

**A3. `onChunk` получает все части потока (Stop и сторожевой таймер).** В v6 это были 8 типов
(`text-delta`, `reasoning-delta`, `source`, `tool-call`, `tool-result`, `tool-input-start`,
`tool-input-delta`, `raw`), в v7 любая часть (`:1709-1717`). Последствия без правки: `tool-error`
снимает ожидающий вызов в `createInFlightStepTracker` до конца шага, и Stop между `tool-error` и
`finish-step` обрывает ход сразу, с оценкой вместо настоящего `usage` шага; `start-step`, `finish`,
`text-start` и прочие сбивают `longestSilenceMs` и ожидание первого вывода в `turn-watchdog.ts`.
Правка: в `turn-lifecycle.ts` `callbacks.onChunk` пропускает дальше только набор v6 (именованная
константа). Тесты на настоящем `streamText`: инструмент бросает исключение, Stop запрашивается
после того, как часть `tool-error` дошла до `onChunk` (Stop во время работы инструмента даёт
одинаковый исход с фильтром и без него), и остаётся отложенным до конца шага со списанием `usage`
шага; сторожевой таймер видит только 8 типов.

**A4. `await result.providerMetadata` внутри цикла по потоку (деньги, картинки).** В v7 слушатель
`cancelOnAbort` при Stop сразу отклоняет промисы результата (`:2114-2196`). В
`_lib/image/providers.ts` и `lib/ai/tools/generate-image.ts` стоимость читается через
`await result.providerMetadata` на `finish-step`; если Stop приходит между `finish-step` и концом
потока, `await` бросает, готовая картинка теряется и не оплачивается (в v6 возвращалась и
оплачивалась). Правка: читать `providerMetadata` из самой части `finish-step` (поле есть в обеих
версиях). Инструмент `abortSignal` в `streamText` не передаёт, там сценарий невозможен; правка
делается и в нём, ради одного способа чтения, без теста на Stop. Тест для мультимодального пути:
новый файл с настоящим `streamText` и мок-моделью (в `image-providers-abort.test.ts` пакет `ai`
подменён целиком, и такой тест зависел бы от подделки, а не от 7.1.1).

**A4b. Приложение читает приватное поле сгенерированного файла (деньги, картинки).** Оба пути
берут `file.base64Data`. Поле заполнено, только когда данные пришли строкой
(`generated-file.ts:40-62`). В v7 появился путь, где модель отдаёт URL, SDK скачивает файл и
строит его из байтов (`resolve-generated-file-data.ts`); тогда `base64Data` пусто, и приложение
сообщит «файла нет» после того, как провайдер уже взял деньги. Правка: читать публичный геттер
`file.base64` (есть в обеих версиях). Тест: мок-модель отдаёт файл байтами, картинка возвращается
и оплачивается. В каком виде шлюз v4 отдаёт файл, проверяется в разделе C.

**A5. Файлы из рассуждений стали частями `reasoning-file`.** В v6 они приходили как `file`.
Мультимодальный путь берёт последний `file`, поэтому обычно результат тот же (итоговая картинка
идёт последней). Правка на случай, когда модель отдаёт картинку только в рассуждениях:
`reasoning-file` принимается, только если ни одного `file` не пришло, с записью в лог. Тест с
поддельным потоком.

**A6. Старые вкладки и новые типы чанков.** После деплоя открытая вкладка работает на клиенте
6.0.343: лишние поля он пропускает, а неизвестный `type` или значение перечисления роняет поток.
Сервер 7.1.1 может прислать `reasoning-file` (включён `sendReasoning`), `custom` и `finish` с
`finishReason: "interrupted"`. Экрана для `reasoning-file` и `custom` нет и в новом клиенте.
Правка в `legacy-ui-chunks.ts`, для всех клиентов: `reasoning-file` превращается в `file` (как в
v6), `custom` отбрасывается, `interrupted` становится `other`. Для вкладок 6.0.73, у которых схема
строгая, в `FIELDS_UNKNOWN_TO_OLD_CLIENTS` добавляется `"text-end": ["citations"]` (v7 шлёт это
поле, `to-ui-message-chunk.ts:143`). Правила для вкладок 6.0.73 остаются
до 2027-01-15, у новых своя дата (2027-02-15) и пометка, что `reasoning-file` → `file` живёт, пока
нет экрана. Тесты в `legacy-ui-chunks.test.ts`, плюс разбор результата настоящей схемой чанков
6.0.343, скопированной в фикстуру.

**A7. Телеметрия ушла из `ai` в `@ai-sdk/otel`.** Без правки спаны текстового хода (`functionId:
"stream-text"`) в проде исчезнут молча. Правка: `telemetry: { isEnabled: isProductionEnvironment,
functionId: "stream-text", integrations: new LegacyOpenTelemetry() }` только на этом вызове (сборка
вынесена в функцию). `LegacyOpenTelemetry` сохраняет имена спанов v6; глобальный
`registerTelemetry` не используется, он включил бы телеметрию на всех вызовах SDK. Тест: настоящий
`streamText` с этим объектом и трассировщиком в памяти даёт спан `ai.streamText`; без интеграции
спанов нет. **Решение владельца:** если спаны никто не читает, вместо этого убрать телеметрию и не
ставить пакет; по умолчанию сохраняю.

**A8. Псевдоним `ai-v7`.** `components/composer/voice/voice-stream.ts` и
`server/integrations/gateway-stt/mint-token.ts` переходят на `import("ai")` (импорт остаётся
динамическим), тест `mint-token` мокает `ai`. Правило `ai-sdk-v7-isolation`
(`tests/architecture/rules.ts`) и его тест удаляются, CLAUDE.md (п. 8 и абзац про диктовку)
обновляется.

**A9. Устаревшие комментарии и ловушка в тесте клиента.** `@ai-sdk/react` 4 снова передаёт
`resumeStreamIsReplay`, поэтому `components/__tests__/chat-replay-after-cut.test.ts` (ожидает
`"HelloHello world"` от обёртки в стиле 3.x) и комментарий в `hooks/use-chat-stop.ts` описывают
прошлое. Правка: тест переписывается на настоящий `useChat` 4 и закрепляет, что повтор после обрыва
не дублирует текст; нейтральный `TypeError` в `chat-stream-liveness.ts` остаётся.

**A10. `convertToModelMessages` бросает на файле с неабсолютным URL.** v7 строит
`new URL(part.url)` для файлов пользователя, ассистента и рассуждений
(`ui/convert-to-model-messages.ts:216,224,509`); v6 передавал строку дальше. Входящее сообщение
проверяется схемой (`z.string().url()`, `isAllowedAttachmentUrl`), но история читается из базы без
проверки, включая части ассистента. Одна старая строка с пустым или относительным URL ломала бы
каждый следующий ход чата. Правка: общий помощник перед каждым `convertToModelMessages` убирает
файловые части, чей URL не разбирается, и пишет предупреждение в лог. Тест: история с такой частью
конвертируется, часть пропущена; без помощника `TypeError`.

### B. Безвредно, с доказательством

- **После Stop `onEnd` не вызывается** (`:2001`). В v6 он вызывался с пустой суммой, и
  `beginFinish` сразу выходил. Списание при Stop идёт из `onAbort` (`settleAborted`), который v7
  вызывает и ждёт. Ветка «прервано и сумма пуста» в `beginFinish` становится недостижимой, остаётся
  как защита. Существующие тесты `turn-lifecycle`, `turn-stall-billing`, `turn-slot-release` должны
  пройти без смены ожиданий.
- **Stop сразу отменяет чтение потока.** Зависший инструмент больше не держит SDK;
  `closeStreamOnForcedAbort` и срок `DEFERRAL_CAP_MS` работают как раньше. Порядки событий
  прослежены по исходникам: Stop в тексте, отложенный Stop, принудительный обрыв, ошибка посреди
  потока, ошибка без единого шага; в каждом одно списание и освобождение слота.
- **Stop после последней части, но до закрытия потока, теперь идёт путём Stop.** v7 проверяет
  `aborted` раньше `done` (`:2165-2173`), v6 наоборот. Окно в несколько тиков; ход сохраняется как
  прерванный. Сумма та же, когда шлюз прислал стоимость; без неё путь Stop оценивает все шаги, а
  обычный только последний.
- **Обрыв клиента не отменяет модель.** Обычный режим делит поток, ветку дочитывает
  `consumeStream` (`:3985-3987`). `experimental_streamTextLowMemory` включать нельзя: один читатель.
- **Невалидный вызов инструмента** хранит сырое значение в `input` (v6: `undefined` и `rawInput`),
  состояние `output-error` в обеих версиях. `components/message.tsx` читает `part.input?.prompt` /
  `?.title`; при реализации проверить, что для `output-error` значение не рендерится как объект.
- **Повторы потока.** `streamRetries` не задан, значит повторов и буферизации частей инструментов
  нет (`:2960-2961`); `maxRetries: 0` действует. Включать `streamRetries` без пересмотра таймера и
  списания при Stop нельзя.
- **Момент запуска инструментов.** Условие то же (`stop` или `tool-calls`), инструменты стартуют
  после конца вызова модели; в v7 преобразование их ждёт, порядок частей тот же. `[tool-call-not-run]`
  работает.
- **Системные сообщения в `messages` отклоняются.** Схема запроса принимает только `role: "user"`,
  в базе только `user` и `assistant`; системный текст идёт отдельной опцией.
- **Переопределения `prepareStep` переходят на следующие шаги.** Приложение переопределяет
  `messages` и `activeTools: []` только на последнем разрешённом шаге; `activeTools: []` по-прежнему
  значит «без инструментов» (`filter-active-tools.ts`).
- **`step.response.messages` только за свой шаг; тела запроса и ответа не хранятся.** Приложение
  их не читает (grep по `_lib/` и `lib/ai/`).
- **`reasoningEffort` в `text-chat.ts`** не опция SDK и не доходит до модели в обеих версиях
  (`prepareLanguageModelCallOptions` берёт только известные поля); рассуждения задаются через
  `providerOptions`.
- **`generateImage` складывает стоимость шлюза по вызовам.** Приложение не задаёт `n`, вызов один.
- **Ошибки инструментов в UI.** `redactToolErrors: true` уже стоит в `TEXT_UI_STREAM_OPTIONS`.
- **`createUIMessageStream`:** `onFinish` остаётся псевдонимом `onEnd`; новая отмена слитых потоков
  при уходе клиента не останавливает модель, её дочитывает `consumeStream`.
- **`convertToModelMessages` строит `new URL(part.url)`.** Вложения проходят `z.string().url()` и
  `isAllowedAttachmentUrl`.
- **Клиент.** `Chat`, `DefaultChatTransport`, возобновление, 204, аргументы `onFinish`, `stop()`
  совпадают. `experimental_throttle` стал псевдонимом `throttle`. Схемы data-частей и метаданных
  приложение в `useChat` не передаёт, новая проверка не срабатывает. Отличия: рендер через
  `useState` и эффект вместо `useSyncExternalStore`, статус `submitted` при `regenerate` ставится
  синхронно; проверяет Playwright.
- **Типы и тесты.** `SharedV2ProviderOptions`, `GoogleGenerativeAIProviderOptions` (псевдоним),
  `MockLanguageModelV3`, `APICallError`, `RetryError`, `GatewayError`, `GatewayRateLimitError`,
  `GatewayTimeoutError`, `isToolUIPart`, `customProvider`, `wrapLanguageModel`,
  `extractReasoningMiddleware` на месте. Модели V3 в тестах v7 оборачивает сам.

### C. Проверяется только на настоящем шлюзе

Gateway 4.0.163 объявляет спецификацию v4 и шлёт `ai-language-model-specification-version: 4`,
ответы сервера идут по другому протоколу. По исходникам клиента нельзя доказать, что не изменились:
`providerMetadata.gateway.cost` / `marketCost` на каждом шаге, ключ `vertex` для Google, подписи
мыслей Gemini (GIPITI-82), рассуждения в тегах `<think>`, тип `image` без подтипа у части-картинки
с URL (в v6 был `image/*`), вид данных сгенерированного файла (строка, байты или URL, см. A4b),
приходят ли `citations` и `reasoning-file`. Всё это в ручных сценариях ниже, со сравнением с
замером на 6.0.343.

## Файлы

- `package.json`, `pnpm-lock.yaml`.
- `app/(chat)/api/chat/_lib/handlers/text-chat.ts`: A1, A7, имена v7 (`instructions`, `onEnd`,
  `onStepEnd`, `isStepCount`, `telemetry`, `toUIMessageStream({ stream, tools })`).
- `app/(chat)/api/chat/_lib/usage.ts`, `lib/usage.ts`: A2.
- `app/(chat)/api/chat/_lib/turn-lifecycle.ts`: A3.
- `app/(chat)/api/chat/_lib/image/providers.ts`, `lib/ai/tools/generate-image.ts`: A4, A4b, A5,
  `fullStream` → `stream`, `system` → `instructions`.
- Новый помощник рядом с `server/modules/chat/to-ui-messages.ts` и его вызовы перед
  `convertToModelMessages`: A10.
- `app/(chat)/api/chat/_lib/legacy-ui-chunks.ts`: A6.
- `app/(chat)/api/chat/route.ts`, `lib/ai/generate-chat-title.ts`, `scripts/measure-stream-heap.ts`:
  только имена v7.
- `components/composer/voice/voice-stream.ts`, `server/integrations/gateway-stt/mint-token.ts`,
  `tests/architecture/rules.ts`, `tests/architecture/boundaries.test.ts`, `CLAUDE.md`: A8.
- `components/__tests__/chat-replay-after-cut.test.ts`, `hooks/use-chat-stop.ts` (комментарий),
  `components/chat.tsx` (`throttle`): A9.
- Тесты: новые `_lib/__tests__/text-chat-charge.test.ts`, `usage-tokenlens.test.ts` (настоящий
  TokenLens), `image-providers-stream.test.ts` (настоящий `streamText`); дополнения в
  `turn-lifecycle.test.ts`, `turn-watchdog.test.ts`, `legacy-ui-chunks.test.ts`,
  `text-chat-stream-options.test.ts`; фабрики `vi.mock("ai")` в шести тестах получают новые имена
  экспортов.
- `tests/characterization/` не трогается.

## Порядок работы

Код пишет подагент на Sonnet, по одному шагу; я проверяю каждый шаг; итоговый diff смотрит агент
`review` на Opus, замечания уходят тому же исполнителю. После каждого коммита `pnpm check:fast`
зелёный.

1. Перенести сохранённый хуком план в `docs/plans/` этого worktree, исправить `branch:`.
   `pnpm install` (в worktree сейчас устаревший `node_modules`). Замер на 6.0.343: куча
   (`scripts/measure-stream-heap.ts`) и три хода на localhost (текст, инструмент, картинка) с
   суммами `Transaction` и `lastContext`.
2. `test(chat): …` Закрепляющие тесты A1 и A2 на 6.0.343, зелёные до обновления.
3. `chore(deps): …` Версии, удаление `ai-v7` (A8), имена v7, правки A1, A2, A4, A4b, без которых
   тесты шага 2 и сборка не проходят. Тесты шага 2 не меняются.
4. `fix(chat): …` A3 и A5 с тестами.
5. `fix(chat): …` A6, A9 и A10 с тестами.
6. `feat(chat): …` A7 с тестом.
7. Вариант теста A1 на `MockLanguageModelV4` (путь без обёртки V3 → V4) с теми же ожиданиями.
8. Проверка (ниже), ревью, PR, план в `status: done`, заметка в общую папку сессий.

## Риски

- **Протокол шлюза v4** (раздел C): если стоимость шага не придёт или изменится, списание уйдёт на
  запасную цену TokenLens. Это стоп-условие: без совпадения с замером на 6.0.343 PR не открывается
  как готовый.
- **ESM-only:** `next build`, Vitest и скрипты под `tsx` (`server/db/migrate`,
  `scripts/measure-stream-heap.ts`, `scripts/*.ts`, импортирующие `ai` через `server/db/utils.ts`)
  запускаются по одному разу. Vercel должен собирать на Node ≥ 22; видно по сборке превью.
- **Мок-модели Playwright** могут использовать экспорты `ai/test`, изменившиеся в v7.
- **Тайминг рендера `useChat` 4** может задеть e2e на перезагрузку и обрыв.
- **Предупреждения об устаревшем** печатаются раз на код; после переименований остаётся часть
  `image` в двух местах (переход на `file` меняет то, что уходит провайдеру, и вынесен отдельно).

## Проверка

- `pnpm check` и `pnpm check:characterization-diff`.
- `pnpm why ai @ai-sdk/gateway @ai-sdk/provider @ai-sdk/provider-utils @ai-sdk/react`: по одной
  версии; в lock-файле нет `ai@6` и `ai-v7`.
- `pnpm exec playwright test --workers=2` локально, затем CI на PR.
- `pnpm test:integration` на `gipiti_test`.
- Куча: `node --expose-gc --import tsx scripts/measure-stream-heap.ts`, не хуже замера шага 1
  (на 6.0.343 было 21–22 МБ).
- Ручные сценарии на localhost с настоящим шлюзом (`docker start gipiti-db-local`,
  `pnpm db:migrate`, тестовый пользователь), после каждого одна новая строка `Transaction`:
  текстовый ход; ход с инструментом (веб-поиск, два шага); рассуждения у модели с родным
  reasoning и у модели с `<think>`; Gemini с инструментом в два хода подряд (GIPITI-82); Stop
  посреди ответа; Stop во время инструмента; перезагрузка посреди ответа; обрыв соединения;
  генерация картинки и правка существующей (мультимодальная и выделенная модель); `generateImage`
  внутри чата, включая правку; генерация видео; диктовка (после удаления `ai-v7`). Суммы и
  наличие `gateway.cost` сравниваются с замером шага 1.
- PR против `main`: версии, список A/B/C, результаты замеров. Не мержить.

## Отступления от плана и результаты

Отступления:

- **A3, сверх плана.** Ревью нашло ещё одно окно: Stop после последней части `finish`, но до
  закрытия потока, шёл путём Stop и оценивал шаг, которого не было. `turn-lifecycle.ts` запоминает
  `finish` (`isTurnFinishSeen`, до фильтра типов) и считает такой Stop границей шага. Тест есть.
- **A5.** Кроме теста мультимодального пути добавлен тест инструмента
  (`lib/ai/tools/__tests__/generate-image.test.ts`) через `globalThis.AI_SDK_DEFAULT_PROVIDER`.
- **A6.** У `tool-approval-request` дополнительно срезаются `reason` и `isAutomatic` (строгая схема
  вкладок 6.0.73). `reset-step`, `steering-message` и `tool-approval-response` не обрабатываются:
  потоки приложения их не шлют.
- **A7.** Один общий экземпляр `LegacyOpenTelemetry` на модуль (состояние вызова освобождается на
  конце, Stop и ошибке), а не новый на каждый вызов.
- **A9.** Тест идёт на настоящем классе `Chat` и транспорте; один случай запускает настоящий
  `useChat` под `renderToString`. Инфраструктуры для рендера хуков в репозитории нет, и ради одного
  теста она не заводилась.
- **A10.** `ImageGenInput` получил необязательный `chatId`, чтобы предупреждение в логе называло чат.
- **Изменённое ожидание теста (одно).** `turn-lifecycle.test.ts`, обрыв со строковой причиной:
  последняя часть потока теперь `abort`, а не ошибка `throw:user-stop` (v7 превращает любую причину
  обрыва в часть `abort`). Списание и освобождение слота в тесте те же.
- **Скрипт замера кучи** меряет на каждой сотой `text-delta`, в `onStepEnd` и `onEnd`, и прогоняет
  ход дважды: без принудительной сборки (`peakGrowthMb`) и с ней (`peakLiveGrowthMb`).
- **Не проверено вживую:** Stop во время работы инструмента (закрыт unit-тестами на настоящем
  `streamText`) и диктовка с микрофона (в панели браузера микрофона нет; выдача токена через
  `import("ai")` 7.1.1 и `finish` проверены запросами).

Раздел B, дополнения: автоматическое возобновление при возврате на вкладку работает только с
`resume: true` (приложение его не передаёт); очередь сообщений `Chat` включается только с
`experimental_queue`.

Раздел C, настоящий шлюз (localhost, 7.1.1, fx 90, наценка 2). Во всех сценариях одна строка
`Transaction` на ход; `gateway.cost` приходит на каждом шаге.

| Сценарий | 6.0.343 | 7.1.1 |
|---|---|---|
| текст, `gemini-3.5-flash-lite` | 0.0012343 USD, -23 | 0.0012273 USD, -23 |
| калькулятор, два шага | 0.00152876 USD, -28 | 0.00155832 USD, -29 |
| картинка, `gemini-3.1-flash-lite-image` | 0.0340175 USD, -613 | 0.034016 USD, -613 |

Разница в ходе с инструментом объясняется числом токенов (другой ответ модели), а не способом
счёта: `lastContext` по-прежнему держит последний шаг, цена равна сумме стоимости шлюза по шагам.
Остальные сценарии (рассуждения с `<think>` и без, второй ход Gemini с инструментом, Stop,
перезагрузка, обрыв соединения, правка картинки, выделенная модель картинок, `generateImage` и его
правка внутри чата, видео) прошли, каждый с одной строкой `Transaction`. Ключ `vertex` и
`thoughtSignature` на месте; шлюз v4 кладёт те же метаданные Google ещё и под ключ `googleVertex`
(в сохранённых частях он есть только у ходов на 7.1.1), приложение читает `vertex`.

Куча. Скрипт на 7.1.1: `peakGrowthMb` 29–33, `peakLiveGrowthMb` 3.6–3.7, порог 200. Замер шага 1
(21.4 МБ) снят старым скриптом и напрямую не сравним, поэтому обе версии прогнаны одним кодом:
живая куча после принудительной сборки 4.1 МБ (6.0.343) против 4.7 МБ (7.1.1); пик без сборки под
`tsx` 29 против 33 МБ, под чистым `node` 21.8 против 22.0 МБ. Пик без сборки состоит из ещё не
собранного мусора и зависит от момента сборки.

Проверки: `pnpm check` и `pnpm check:characterization-diff` зелёные; в lock-файле по одной копии
каждого пакета. Playwright (`--workers=2`): 146 прошли, 4 упали
(`tests/e2e/chat-errors.test.ts:119`, три случая, и `tests/e2e/chat-reconnect.test.ts:415`). Те же
четыре падают в CI на `main` начиная с PR #355: повторная отправка сразу после ошибки попадает в
500 мс паузы после Stop (`components/composer/send-grace.ts`). Обновление их не чинит и не ломает;
вынесено отдельной задачей. `pnpm test:integration`: три падения в проверках плана запроса
(`list-transactions`, `list-card-payments`), те же на `main` с той же локальной базой.

## Замечено по дороге (не в этой задаче)

- Запасная цена TokenLens считает только последний шаг многошагового хода (так и на v6).
- `reasoningEffort` в `text-chat.ts` никогда не доходил до модели; в v7 есть опция `reasoning`.
- В v7 есть `timeout.firstChunkMs`, `onStepError`, `streamRetries`,
  `experimental_streamTextLowMemory`: кандидаты на замену части своего кода.
- Трекер шага мог бы учитывать `tool-error` и `finish-step` из `onChunk`; это смена поведения Stop.
- Экран для `reasoning-file`; переход с части `image` на `file`.
