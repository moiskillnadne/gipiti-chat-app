# Интеграции: как включить сервисы

Без этих шагов страница `/account/integrations` скрыта, а чат работает как раньше.

## 1. Ключ шифрования

`openssl rand -base64 32` → переменная `INTEGRATIONS_ENCRYPTION_KEY` в Vercel (Production и Preview, разные значения). Смена ключа отключает сервисы у всех.

## 2. Google Cloud (Gmail и Calendar)

1. Создать отдельный проект и включить четыре API:
   `gcloud services enable gmail.googleapis.com gmailmcp.googleapis.com calendar-json.googleapis.com calendarmcp.googleapis.com`
2. Экран согласия OAuth: тип External, статус Testing. Добавить свой адрес в Test users.
3. Scopes: `openid`, `email`, `gmail.readonly`, `gmail.compose`, `calendar.calendarlist.readonly`, `calendar.events.freebusy`, `calendar.events`.
4. Клиент OAuth: тип Web application, отметить «Use this client for an AI-powered agent». Redirect URI:
   - `https://gipiti.ru/api/integrations/callback` (адрес из `NEXT_PUBLIC_APP_URL`)
   - `http://localhost:3000/api/integrations/callback`
5. Client ID и secret → `GOOGLE_MCP_CLIENT_ID`, `GOOGLE_MCP_CLIENT_SECRET`.

Пока проект в статусе Testing: не больше 100 тестовых пользователей, и доступ каждого заканчивается через 7 дней (в интерфейсе «Доступ закончился», нужно подключить снова). Для всех пользователей нужна верификация Google. Чтение Gmail относится к restricted scopes, поэтому нужна ещё проверка безопасности CASA, каждый год.

## 3. Linear

Ничего настраивать не нужно: приложение само регистрируется на сервере Linear.

## YouGile, Kaiten и Планфикс

Настраивать нечего: приложение само регистрируется на сервере сервиса, как у Linear. Переменные окружения не нужны.

- YouGile: компания пользователя может ограничить, кто подключает AI-ассистентов.
- Планфикс: приложение с саморегистрацией одобряет только администратор аккаунта, тариф нужен платный ([справка](https://planfix.com/ru/help/MCP)). Права на удаление и настройки системы не запрашиваются.

Настоящие списки инструментов этих сервисов ещё не проверены (для этого нужен вход), поэтому карточка подтверждения показывает id вместо названий, и ни один инструмент не скрыт. После первого подключения проверить список и при необходимости добавить `describeTargets` и `isToolHidden`. Там же проверить, что инструменты отмечены `readOnlyHint` и ни одно чтение не считается изменением и наоборот: без этой отметки имя с приставкой, например `kaiten_get_card`, считается изменением.

## Битрикс24

Переменные окружения не нужны, приложение регистрируется само. Что нужно на стороне пользователя ([справка](https://helpdesk.bitrix24.ru/open/26952788/)):

- администратор портала включает «Разрешить внешним AI-системам выполнять действия в Битрикс24» в Настройки → MCP;
- в зоне .ru нужна подписка «BitrixGPT + Маркетплейс».

Отличия от Linear:

- Сервер принимает только `client_secret_post`, поэтому при регистрации мы получаем секрет клиента. Хранится он зашифрованным вместе с токенами.
- Ресурс токена (RFC 8707) у него `https://mcp.bitrix24.tech`, а не адрес MCP-сервера (`resource` в каталоге).
- Адреса отзыва токена нет: «Отключить» удаляет только нашу копию, сам доступ прекращают в Битрикс24.

Настоящий список инструментов ещё не проверен, поэтому, как у сервисов выше, карточка подтверждения показывает id вместо названий и ни один инструмент не скрыт.

В CRM лежат персональные данные клиентов: до открытия сервиса всем это должен посмотреть юрист владельца.

## 4. Флаги

У каждого сервиса свой флаг в Vercel Flags (boolean, по умолчанию off):

| Флаг | Сервис |
|---|---|
| `isGmailIntegrationEnabled` | Gmail |
| `isGoogleCalendarIntegrationEnabled` | Google Calendar |
| `isLinearIntegrationEnabled` | Linear |
| `isYougileIntegrationEnabled` | YouGile |
| `isKaitenIntegrationEnabled` | Kaiten |
| `isPlanfixIntegrationEnabled` | Планфикс |
| `isBitrix24IntegrationEnabled` | Битрикс24 |

Переключается в Vercel Dashboard → Flags, без деплоя:

- для всех: в нужном окружении отдавать значение `true` по умолчанию;
- для одного пользователя: значение по умолчанию `false` и правило (targeting) `user.id` равен его id → `true`.

Gmail и Calendar остаются только у владельца, пока Google не проверит приложение (раздел 2).

Что значит «выключено»: сервиса нет в списке и у модели в чате, подключить его и подтвердить действие нельзя (отклонить можно). Подключение не удаляется: включили снова, и оно работает. Отключить сервис через API можно и при выключенном флаге. Если выключено всё, раздела «Интеграции» нет. Флаг, который не прочитался, считается выключенным, остальные работают. Правило «только для платящих» от флагов не зависит.

### Как добавить новый сервис

1. `server/modules/integrations/catalog.ts`: id и описание сервиса (адрес MCP-сервера, OAuth, scopes).
2. `server/flags.ts`: флаг в `INTEGRATION_FLAGS` (без него не пройдёт проверка типов).
3. Остальные места:
   - `KNOWN_INTEGRATION_PROVIDERS` в `server/api/v1/_schemas/integration.ts`, затем `pnpm api:spec` (пропуск ловит тест);
   - текст сервиса в `integrations.services` в `messages/ru.json` (пропуск ловит тест);
   - `DESCRIPTION_KEYS` в `app/account/integrations/_components/integration-row.tsx`: без него строка останется без описания (пропуск ловит тест);
   - `ICONS` в `components/integrations/integration-icon.tsx`: без него будет общий значок (пропуск ловит тест);
   - `SERVICE_NAMES` в `components/tool-run-renderer.tsx`: без него в ходе ответа вместо названия виден id (пропуск ловит тест);
   - переменные окружения в `server/modules/integrations/integration-config.ts` (и `.env.example`), если сервису они нужны.

   Описание и значок проверить глазами на `/account/integrations`.
4. Создать флаг в Vercel.

## Каких сервисов не хватает

В разделе «Интеграции» пользователь может написать, какого сервиса ему не хватает (`POST /me/integration-requests`, не больше 10 раз в сутки). Ответы лежат в таблице `IntegrationRequest`: одна строка на пользователя и название без учёта регистра, удаляются вместе с аккаунтом. В аналитику и логи название не попадает.

```sql
SELECT lower(service_name) AS service,
       count(DISTINCT user_id) AS people,
       max(created_at)::date AS last_asked
FROM "IntegrationRequest"
GROUP BY lower(service_name)
ORDER BY people DESC, last_asked DESC;
```

Разные написания («amoCRM» и «амо срм») считаются разными сервисами.

## 5. Проверка

1. `/account/integrations` → подключить Linear, спросить в новом чате «какие задачи на мне?».
2. Подключить Gmail, спросить «есть ли новые письма?», затем «ответь на последнее».
3. Письмо не уходит до кнопки «Разрешить» и уходит один раз. Google может после «Разрешить» задать свой вопрос (письмо другому человеку, удаление, событие с участниками): карточка показывает его с вариантами Google, и действие выполняется только после выбора.
4. Обычное сообщение другого пользователя стоит столько же, сколько раньше (`[chat-cache]`).

В логах: `[integrations]`; у `call failed` есть числа `rpcCode` и `statusCode`. Токены, аргументы и ответы сервисов туда не пишутся.
