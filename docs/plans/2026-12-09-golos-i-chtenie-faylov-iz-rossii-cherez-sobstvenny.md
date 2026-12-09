---
date: 2026-12-09
status: accepted
branch: main
session: aa3730c9-c1de-44df-9b4d-bb60f7edd2a5
---

# Голос и чтение файлов из России через собственный фронт

## Контекст

С 8 декабря загрузки файлов из РФ идут через nginx-прокси (`/_blob-upload/`, PR #381), и с тех пор в логах
нет ни одной ошибки загрузки (22 PUT через фронт, все 200). Остались два пути, на которых браузер ходит в
Vercel напрямую и которые российские мобильные сети режут или замедляют:

- **Голос.** `components/composer/voice/voice-stream.ts` вызывает `createGateway({ apiKey, webSocket })` без
  `baseURL`; SDK (`@ai-sdk/gateway` 4.0.163, `toGatewayTranscriptionUrl`) открывает
  `wss://ai-gateway.vercel.sh/v4/ai/transcription-model?ai-model-id=<model>`, токен идёт в
  `Sec-WebSocket-Protocol`. На МТС `ai-gateway.vercel.sh` отдаёт заголовки и обрывает тело.
- **Чтение файлов.** Превью вложений в композере, сгенерированные картинки и видео, лайтбокс, документы,
  скачивания и файлы проектов читаются с `<store>.public.blob.vercel-storage.com`. На МегаФоне 3 МБ шли 41 с
  (через nginx 12 с); на МТС не измерено. Картинки сообщений через `next/image` уже идут через
  `/_next/image` на `gipiti.ru`, то есть через nginx, и их не трогаем.

Цель: посетитель, пришедший через прокси, говорит и читает файлы через `gipiti.ru`, как уже загружает.
Остальные посетители не замечают никакой разницы. Схема та же, что у загрузок: сервер узнаёт прокси по
`isFromTrustedProxy` (`server/http/client-ip.ts:148`) и только тогда выдаёт адрес фронта, если задана
переменная; иначе ответ байт в байт прежний. Выключение: удалить переменную и сделать redeploy.

## Порядок работы (три PR от `main`, по очереди)

### PR 1. Смоук-тест загрузок (уже сделано в рабочей копии)

`tests/ru-smoke/media-upload.test.ts` считает PUT и на `blob.vercel-storage.com`, и на
`<site>/_blob-upload/` (`blobPuts` с `target: "store" | "front"`), `docs/ru-mobile-proxy-smoke.md` обновлён.
Перенести на ветку, `pnpm check`, PR.

### PR 2. Голос через фронт

1. Общий разбор адреса фронта: вынести проверку из `getUploadFrontUrl`
   (`server/integrations/blob/blob-config.ts:45`: https, без query, hash и логина, без слеша в конце,
   предупреждение один раз) в `server/http/front-url.ts#readFrontUrl(name)`; `getUploadFrontUrl` его зовёт.
2. `server/integrations/gateway-stt/voice-front.ts#getVoiceGatewayFrontUrl()` читает `VOICE_GATEWAY_FRONT_URL`
   (прод: `https://gipiti.ru/_ai-gateway`).
3. `mintSttToken` уже получает `minted.url` от SDK. Из него сервер строит базовый адрес для клиента:
   `front + pathname без /transcription-model` → `https://gipiti.ru/_ai-gateway/v4/ai`. Версия пути
   (`v4`) берётся из SDK сервера (URL строится локально в `getToken`); в пределах одного деплоя это тот
   же бандл, что у клиента. Вкладка, открытая до деплоя со сменой версии пути, получит путь новой версии;
   regex nginx принимает любое `v[0-9]+`. Чистая функция
   `toFrontGatewayBaseUrl(mintedUrl, front)` с unit-тестом.
4. `startVoiceSession` получает `isBehindProxy` (как `initiateUpload` получает `isBehindUploadFront`);
   `server/api/v1/voice-sessions/router.ts` передаёт `isFromTrustedProxy(context.request.headers)`.
5. Контракт: необязательное поле `gatewayBaseUrl` в `startVoiceSessionOutputSchema`
   (`server/api/v1/_schemas/voice-session.ts`); есть только для запроса через прокси при заданной переменной.
   Добавление необязательного поля ответа не ломает API; `pnpm api:spec`.
6. Клиент: `VoiceStreamSession` получает `gatewayBaseUrl?`, `voice-stream.ts` передаёт его в
   `createGateway({ baseURL })`; проверить, что executor (`voice-run-executor.ts`) пробрасывает поле.
7. Лог `[voice] start` получает `via: "front" | "direct"` (без адреса и токена).
8. nginx на прокси (новый location в основном `server`, бэкап в `/root/backup-<дата>-voice/`):
   ```nginx
   location ~ ^/_ai-gateway/(?<gw_path>v[0-9]+/ai/transcription-model)$ {
       limit_except GET { deny all; }
       set $gw_host "ai-gateway.vercel.sh";
       proxy_pass https://$gw_host/$gw_path$is_args$args;
       proxy_http_version 1.1;
       proxy_ssl_server_name on;  proxy_ssl_name $gw_host;
       proxy_ssl_verify on;  proxy_ssl_verify_depth 3;
       proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;
       # Свой список заголовков: серверные (секрет прокси, адрес посетителя) не наследуются.
       proxy_set_header Host $gw_host;
       proxy_set_header Upgrade $http_upgrade;
       proxy_set_header Connection "upgrade";
       proxy_set_header Cookie "";
       proxy_set_header Referer "";
       proxy_buffering off;
       proxy_read_timeout 300s;  proxy_send_timeout 300s;   # запись до 180 с
   }
   ```
   `Sec-WebSocket-Protocol` (токен) и `Origin` уходят как есть, как при прямом подключении. Описать в
   `docs/ops/ru-front-voice.md` по образцу `docs/ops/ru-front-upload.md`.
9. Vercel Production: `VOICE_GATEWAY_FRONT_URL=https://gipiti.ru/_ai-gateway`. Сначала nginx и проверка
   `curl` через `--resolve`, потом переменная, потом merge (merge включает путь).

### PR 3. Чтение файлов через фронт

1. `BLOB_READ_FRONT_URL` (прод: `https://gipiti.ru/_blob-read`), разбор через `readFrontUrl`.
2. Сервер: `app/(chat)/layout.tsx` (уже динамический: `auth()`, `cookies()`) вычисляет
   `blobReadFront = isFromTrustedProxy(await headers()) && front ? { storeHost: resolveOwnBlobHost(), frontUrl } : null`
   и передаёт в новый `BlobReadProvider` (по образцу `ProjectProvider initialProjectId`). Хост стора на
   клиент сейчас не попадает вообще, `NEXT_PUBLIC_*` не нужен.
3. Чистая функция `lib/blob/blob-read-url.ts#toBlobReadUrl(url, front)`: если хост URL равен `storeHost`,
   вернуть `${frontUrl}${pathname}${search}`, иначе URL как есть (data:, blob:, чужие хосты, null-фронт).
   Хук `useBlobReadUrl()` отдаёт её, привязанную к контексту. Unit-тесты на функцию.
4. Применять **только в src/href/fetch при показе**, никогда к хранимому значению: адрес вложения
   уходит обратно в чат-turn, а `app/(chat)/api/chat/schema.ts:33` принимает только хост стора; сервер
   сам читает файлы по исходным адресам. Места:
   - `components/composer/attachment-item.tsx:97,114` (`<Image unoptimized>`);
   - `components/elements/media-preview.tsx:379,387` (сгенерированные `<img>` и `<video>`);
   - `components/elements/media-lightbox.tsx:130,136` и загрузка в `media-lightbox-provider.tsx`;
   - `components/message-attachments.tsx:83,94` (скачивание и `a download`); `ImageAttachment` через
     `next/image` оставить: он уже идёт через `/_next/image`;
   - `components/elements/document-preview.tsx` (`href` документов) и `hooks/use-media-download.ts`;
   - `components/styles-projects/editor-v1.tsx:480` (файлы проекта; страница проекта под тем же layout);
   - `components/elements/response.tsx:103` (картинки в markdown: переписываются только адреса нашего стора).
5. nginx (без кэша: файлы пользователей не лежат на диске VPS; кэш можно добавить позже отдельным решением):
   ```nginx
   location ^~ /_blob-read/ {
       limit_except GET { deny all; }          # GET разрешает и HEAD
       set $blob_read_host "<storeid>.public.blob.vercel-storage.com";
       rewrite ^/_blob-read/(.*)$ /$1 break;
       proxy_pass https://$blob_read_host;
       proxy_ssl_server_name on;  proxy_ssl_name $blob_read_host;
       proxy_ssl_verify on;  proxy_ssl_verify_depth 3;
       proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;
       proxy_set_header Host $blob_read_host;
       proxy_set_header Connection "";
       proxy_set_header Cookie "";
       proxy_set_header Referer "";
       proxy_set_header Range $http_range;     # видео и докачка
       proxy_cache off;
       proxy_read_timeout 300s;
   }
   ```
   Примечание: выкатываемый блок отличается от этого: путь берётся из `$request_uri` (стор получает его ровно в кодировке браузера), `proxy_hide_header Set-Cookie`, заголовки `X-Content-Type-Options: nosniff` и `Content-Security-Policy: script-src 'none'; object-src 'none'; base-uri 'none'` (файлы теперь отдаются с gipiti.ru рядом с cookie сессии, SVG/HTML не должны исполняться), `proxy_buffering off`; точный блок в `docs/ops/ru-front-read.md`.
Хост привязан к нашему стору: фронт не читает чужие сторы. Описать в `docs/ops/ru-front-read.md`.
6. Vercel Production: `BLOB_READ_FRONT_URL=https://gipiti.ru/_blob-read`, тот же порядок, что у голоса.

### Смоук-тесты (в PR 2 и PR 3)

- `voice-input.test.ts`: считать сокет и на `<site>/_ai-gateway/`, писать в `voice.json`, каким путём он шёл.
- `media-upload.test.ts`: читать файл обратно и напрямую, и через `/_blob-read/`, писать оба замера.

## Риски

- Около 1 из 8 посетителей из РФ резолвит `gipiti.ru` прямо в Vercel и останется на прямых путях
  (как с загрузками). Следующий шаг для них, если понадобится: отдельный хост, всегда ведущий на прокси.
- Трафик голоса и файлов идёт через VPS (2 CPU, канал провайдера). Чтение без кэша не занимает диск, но
  нагружает канал; смотреть `logs_stats` по `/_blob-read/` первую неделю. Лимиты nginx (20 r/s, burst 100,
  100 соединений на адрес) распространяются и на эти пути; галерея из десятков картинок в них укладывается.
- Шлюз видит адрес VPS, а не посетителя. На прямом пути он тоже не знает ничего, кроме токена; проверить,
  что шлюз не отказывает этому адресу, первым же `curl` с VPS.
- Голос остаётся за флагом `isVoiceInputEnabled` (по умолчанию выключен). Включение для пользователей —
  решение владельца, план его не меняет.
- Изменения на сервере: два новых location в `/etc/nginx/sites-enabled/gipiti.ru`, `nginx -t`, reload,
  бэкап каждого шага. Утверждение этого плана — согласие на эти изменения и на две переменные в Vercel.

## Проверка

- `pnpm check` на каждом PR; unit-тесты: `readFrontUrl`, `toFrontGatewayBaseUrl`, `toBlobReadUrl`,
  выбор адреса в `startVoiceSession` (через прокси / нет / без переменной), роутер `voice-sessions`
  (`gatewayBaseUrl` есть только при прокси), `pnpm api:spec` без лишних изменений.
- nginx: `curl --resolve gipiti.ru:443:193.233.231.180` — WebSocket-апгрейд на `/_ai-gateway/v4/ai/transcription-model`
  без токена отвечает отказом шлюза (не 404 nginx); `POST` → 403; `GET /_blob-read/<существующий файл>` → 200
  с тем же размером, `Range` → 206, `PUT` → 403, чужой путь — 404 стора.
- Прод после merge: в логах `[voice] start` с `via: "front"`, в access-логе nginx `/_ai-gateway/` 101 и
  `/_blob-read/` 200/206; нет новых ошибок `Voice dictation failed` с `failureStage: connect`.
- `pnpm test:ru-smoke` через мобильный прокси. Для голоса нужны авторизация прокси по IP (Chromium не
  проходит логин/пароль для WebSocket) и флаг голоса у смоук-аккаунта; без них голосовой тест пропускается,
  и тогда голос проверяется вручную с телефона на МТС.
