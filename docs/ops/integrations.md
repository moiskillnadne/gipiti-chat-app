# Интеграции: как включить Gmail, Google Calendar и Linear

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

## 4. Флаг

Создать `isIntegrationsEnabled` в Vercel Flags (boolean, по умолчанию off) и включить для своего `user.id`.

## 5. Проверка

1. `/account/integrations` → подключить Linear, спросить в новом чате «какие задачи на мне?».
2. Подключить Gmail, спросить «есть ли новые письма?», затем «ответь на последнее».
3. Письмо не уходит до кнопки «Разрешить» и уходит один раз. Google может после «Разрешить» задать свой вопрос (письмо другому человеку, удаление, событие с участниками): карточка показывает его с вариантами Google, и действие выполняется только после выбора.
4. Обычное сообщение другого пользователя стоит столько же, сколько раньше (`[chat-cache]`).

В логах: `[integrations]`; у `call failed` есть числа `rpcCode` и `statusCode`. Токены, аргументы и ответы сервисов туда не пишутся.
