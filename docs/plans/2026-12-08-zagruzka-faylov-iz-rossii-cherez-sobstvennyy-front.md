---
date: 2026-12-08
status: accepted
branch: claude/ru-uploads-fix-85c111
session: f8c79e33-93d7-45f6-8905-9361b8c4339b
---

# Загрузка файлов из России через собственный фронт gipiti.ru

## Контекст

С 2026-11-30 веб отправляет байты файла из браузера прямо в Vercel Blob
(`PUT https://blob.vercel-storage.com/<pathname>`). За 2026-11-30..12-07 у пользователей из РФ
27 из 71 завершённых попыток кончились `409 upload_not_found` (38%), у остальных стран 20 из 20
успешны. Цель: загрузка вложений чата и файлов проектов (до 25 МБ) работает у пользователей из
РФ так же надёжно, как остальной сайт, без ослабления гарантий стора (одна запись в pathname,
токен на один pathname/тип/размер) и без изменения контракта v1.

## Причина

Доказано логами (2026-12-07):

1. Все 27 сбоев: `fetch` PUT в стор падает на уровне сети (`put.kind: 'network_error'`), после
   чего `complete` не находит blob. Это не ответ стора и не отказ API.
2. `gipiti.ru` у российских резолверов ведёт на наш nginx-фронт `193.233.231.180` (35 из 40 проб
   Globalping в РФ). PUT идёт на `blob.vercel-storage.com`, то есть прямо на IP Vercel, мимо
   фронта: это единственный запрос загрузки, который не идёт на российский адрес.
3. За 12-06..07 все 14 сбоев из клиентских логов совпали один к одному с `409` на `complete` в
   access-логе фронта; там же 11 успешных.
4. Не CORS и не код: preflight к стору отвечает 200, тот же код успешен в 64 случаях.

Доказано smoke-тестом владельца через мобильный прокси (2026-12-08, Петербург, сессия
«Тестирование GPT с мобильным прокси»):

| Проверка | МТС (AS8359) | МегаФон (AS31213) |
| --- | --- | --- |
| Сайт, вход, чат, файл 3 МБ с `gipiti.ru` (через nginx) | работает, 12,6 с на 3 МБ | работает, 12,4 с |
| `POST` 64 КБ на `gipiti.ru` | доходит за 1 с | — |
| Загрузка в чат 4 КБ / 3 МБ / 9,5 МБ | все три падают | 3,2 с / 13,7 с / 33 с |
| `curl` на `blob.vercel-storage.com` | TLS за 0,6 с, заголовки ответа приходят, тело из 95 байт не доходит, обрыв через 20–22 с; PUT 4 КБ без ответа | ответ за 0,8 с |
| `curl` на `ai-gateway.vercel.sh` (голос) | 200, тела 0 байт, обрыв через 22–40 с | 600 КБ за 4 с |
| `vercel.com` | 600 КБ за 2 с | TLS рвётся |
| Чтение из `*.public.blob.vercel-storage.com` | не измерено (загрузка не прошла) | 3 МБ за 41 с (0,6 Мбит/с против 2 через nginx), 9,5 МБ не уложились в 2 минуты |

Выводы из теста:

- МТС режет соединение по имени хоста после установки TLS, размер тела не важен. `vercel.com`
  на тех же адресах, что `ai-gateway.vercel.sh`, работает: это фильтр по SNI, а не по IP.
- Операторы режут разные хосты Vercel. Надёжен только путь через наш фронт: он работает на
  обоих.
- Чтение из Blob на МегаФоне не падает, но в 3 раза медленнее, чем через nginx. Это отдельная
  задача (см. «После»).
- Голосовой ввод на МТС почти наверняка не работает (тот же обрыв на `ai-gateway.vercel.sh`);
  в браузере не проверено. Отдельная задача.

Проверено с самого фронта (2026-12-08, `ssh gipiti-proxy`, только чтение и два пробных запроса
без токена): VPS достаёт Blob API за 0,3 с, PUT 3 МБ без токена получает отказ стора за 1,7 с.
Участок «фронт → Blob» работает.

Не измерено: Билайн, Т2, домашние провайдеры; чтение из Blob на МТС.

## Рассмотренные варианты

| Вариант | Чинит РФ | Лимит 4,5 МБ | Безопасность | Контракт v1 | Работа |
| --- | --- | --- | --- | --- | --- |
| **A. PUT через наш nginx-фронт (выбран)** | да: путь, который работает и на МТС, и на МегаФоне | не касается, Functions не участвуют | токен и проверки стора без изменений, фиксированный upstream, только подписанные pathname | не меняется (`upload.url` непрозрачен) | location в nginx + ~60 строк сервера |
| B. Rewrite на Vercel | да, но РФ всё равно идёт через наш nginx | лимит тела для внешних rewrite не документирован; таймаут 120 с | фиксированный destination | не меняется | медленный мобильный аплоад 25 МБ упрётся в 120 с |
| C. Прямой PUT, при ошибке повтор через свой домен | да | как у A | повтор безопасен | новое поле или второй `start` | на МТС каждый раз 20 с ожидания обрыва |
| D. Чанки через функцию | — | часть multipart ≥ 5 МБ, функция принимает 4,5 МБ | — | — | несовместимо |
| E. Свой домен для Blob API | — | — | — | — | Vercel Blob не даёт custom domain |
| F. S3-хранилище в РФ | да, и чтение | нет | write-once и лимиты строить заново | URL сменят хост | дни–недели, миграция |
| G. Сжатие картинок на клиенте | нет (на МТС падает и 4 КБ) | — | — | — | отдельная задача |

## Решение

1. nginx на фронте получает location `/_blob-upload/u/<user>/<upload>/<name>`, который пересылает
   `PUT` (и `OPTIONS`) в `https://blob.vercel-storage.com/u/…` потоком. Тот же origin, что у
   страницы: без CORS, без нового DNS и сертификата.
2. Сервер узнаёт запрос через фронт по адресу соединения: он уже есть в коде после GIPITI-279
   (`TRUSTED_PROXY_IPS` в `server/http/client-ip.ts`; адрес пишет Vercel по TCP-соединению, его
   нельзя подделать). Новый заголовок в nginx не нужен (в первой версии плана был
   `X-Gipiti-Front`).
3. `POST /api/v1/uploads` для такого запроса при заданной `BLOB_UPLOAD_FRONT_URL`
   (`https://gipiti.ru/_blob-upload`) возвращает `upload.url = <front>/<pathname>`; иначе, как
   сейчас, прямой адрес стора. Токен, заголовки, pathname, `complete`, cron не меняются.
4. Переключатель один: переменная в Vercel. Без неё путь исполнения совпадает с нынешним.

## Файлы

Приложение (один PR от свежего `main`, ветка `claude/ru-uploads-fix-85c111`):

- `server/http/client-ip.ts`: экспорт `isFromTrustedProxy(headers): boolean` (адрес платформы в
  `TRUSTED_PROXY_IPS`; секрет не нужен, он подтверждает только заголовок с адресом клиента);
  `getClientIp` использует тот же хелпер.
- `server/integrations/blob/blob-config.ts`: `getUploadFrontUrl(): string | null` читает
  `BLOB_UPLOAD_FRONT_URL` (только `https`, без хвостового `/`; мусор: один `console.warn` и
  `null`, загрузка идёт напрямую).
- `server/integrations/blob/client-upload.ts`: `signClientUpload` принимает необязательный
  `baseUrl`; подпись токена не меняется.
- `server/modules/uploads/initiate-upload.ts`: вход `isBehindUploadFront: boolean`, выбор базы.
- `server/api/v1/uploads/router.ts`: передаёт `isFromTrustedProxy(context.request.headers)`.
- `client/shared/api/upload-file.ts`: в запись лога о несостоявшемся PUT добавляется
  `target: "same_origin" | "store"` (куда шёл PUT; не URL). По нему после включения видно,
  остались ли сбои на прямом пути.
- Тесты: `server/http/__tests__/client-ip.test.ts`,
  `server/integrations/blob/__tests__/client-upload.test.ts`, новый
  `server/integrations/blob/__tests__/blob-config.test.ts` (если его нет),
  `server/modules/uploads/__tests__/initiate-upload.test.ts`,
  `server/api/v1/__tests__/uploads-http.test.ts` (адрес прокси + переменная → адрес фронта; без
  одного из двух → прямой адрес), тест `upload-file` на поле `target`.
- Документы: `CLAUDE.md` (Uploads, переменные окружения), `.env.example`, новый
  `docs/ops/ru-front-upload.md` (договор приложения с nginx, сниппет, проверки, откат), этот
  план в `docs/plans/` (если хук положит его в основной checkout, перенести в worktree и
  поправить `branch`).
- `pnpm api:spec` не должен дать diff.

Роли по принятому порядку: код пишет агент `coder`, критик `review`, я даю бриф, гоняю
`pnpm check`, читаю дифф последним и открываю PR против `main`.

VPS, `/etc/nginx/sites-enabled/gipiti.ru`, внутри `server { server_name gipiti.ru *.gipiti.ru; }`
(сверено с действующим файлом: `resolver` уже задан, `client_max_body_size 50m`, лимиты
`perip`/`connperip` наследуются):

```nginx
# File uploads of visitors behind this proxy: the browser PUTs the bytes here
# instead of blob.vercel-storage.com, which some Russian mobile networks cut.
# Only the pathnames the app signs (u/<user>/<upload>/<name>) are forwarded.
location ~ ^/_blob-upload/(?<blob_path>u/[A-Za-z0-9-]+/[A-Za-z0-9-]+/[A-Za-z0-9._-]+)$ {
    limit_except PUT OPTIONS { deny all; }
    client_max_body_size 26m;
    client_body_timeout 60s;
    # Without request buffering nginx offers an HTTP/2 client a receive
    # window of this size, so the default 16k caps an upload at 16k per
    # round trip (2 Mbit/s at 60 ms).
    client_body_buffer_size 1m;

    set $blob_api "blob.vercel-storage.com";
    proxy_pass https://$blob_api/$blob_path;
    proxy_ssl_server_name on;
    proxy_ssl_name $blob_api;
    # nginx does not check an upstream certificate unless told to.
    proxy_ssl_verify on;
    proxy_ssl_verify_depth 3;
    proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;

    # Its own header set, so the server-level ones (the proxy secret and the
    # visitor's address) are not inherited; cookies and Referer are dropped.
    proxy_set_header Host $blob_api;
    proxy_set_header Connection "";
    proxy_set_header Cookie "";
    proxy_set_header Referer "";

    proxy_request_buffering off;
    proxy_buffering off;
    proxy_next_upstream off;
    proxy_send_timeout 600s;
    proxy_read_timeout 600s;
}
```

Собственные `proxy_set_header` в location отменяют унаследованные, поэтому
`snippets/gipiti-proxy-identity.conf` (секрет прокси) в стор не уходит. Строка запроса не
пересылается. Повтор PUT nginx не делает (стор пишет pathname один раз).

## Порядок работ

Утверждение этого плана я считаю разрешением на шаги 2 и 5 (сервер и переменная в Vercel).
Мерж PR остаётся за владельцем.

1. Ветку перевести на свежий `origin/main` (на нём GIPITI-279), перенести план в worktree.
2. nginx: копия файла в `/root/backup-20261208-blob-upload/`, добавить location, `nginx -t`,
   `systemctl reload nginx`. Поведение сайта не меняется: приложение этот адрес ещё не выдаёт.
3. Проверка фронта (см. «Проверка», пункты 1–2).
4. Код через `coder`, `pnpm check`, ревью через `review`, правки, коммит, PR.
5. Vercel: `BLOB_UPLOAD_FRONT_URL=https://gipiti.ru/_blob-upload` в Production. До деплоя с
   новым кодом переменную никто не читает.
6. Владелец мержит PR: деплой включает новый путь для запросов через фронт.
7. Проверка после включения и наблюдение 48 часов.

## Проверка

До включения:

1. `curl --resolve gipiti.ru:443:193.233.231.180` на `/_blob-upload/u/a/b/x.png`: `PUT` без
   токена → JSON-отказ стора (сквозной проход); `GET` → 403 от nginx; `/_blob-upload/other` и
   `/_blob-upload/u/a/b/normalized/x.png` → не этот location (404 приложения); заголовка
   `x-gipiti-proxy-secret` в запросе к стору нет (видно по конфигу, `nginx -T` не печатать).
2. Полный сценарий с настоящим токеном, без прода: локальный `pnpm dev` из worktree с
   `BLOB_UPLOAD_FRONT_URL`, локальный тестовый пользователь, `POST /api/v1/uploads` с
   `x-forwarded-for: 193.233.231.180` (локально его никто не перезаписывает) → в ответе адрес
   фронта → `curl --resolve … -X PUT` на фронт → `complete` → 200 и тот же размер. Случаи: `.txt`
   в Windows-1251 4 КБ, картинка 10 МБ, PDF 25 МБ (`project_file`), повторный PUT в тот же
   pathname (отказ стора), без `x-forwarded-for` → прямой адрес. Тестовые файлы остаются в
   сторе, на который смотрит локальный токен.
3. `pnpm check`; `pnpm api:spec` без diff.

После включения:

4. Smoke-набор владельца через мобильный прокси МТС: три загрузки (4 КБ, 3 МБ, 9,5 МБ) должны
   пройти, PUT виден на `gipiti.ru/_blob-upload/…`. В наборе надо поправить одну проверку:
   `tests/ru-smoke/media-upload.test.ts` считает PUT только на хост `blob.vercel-storage.com`
   (`BLOB_API_HOST`), после фикса он должен считать и PUT на `/_blob-upload/`. Набор лежит
   незакоммиченным в worktree другой сессии, я его не трогаю.
5. Без прокси: Chrome с `--host-resolver-rules="MAP gipiti.ru 193.233.231.180"` грузит файл
   через фронт; без флага PUT по-прежнему идёт на `blob.vercel-storage.com`.

Измерение в логах (база: 14 из 25 `complete` через фронт за 12-06..07 кончились 409; на МТС 3
из 3 загрузок падают):

- nginx (`vps-logs`): `/_blob-upload/` по статусам и `request_time` (PUT раньше был не виден
  вообще); доля 409 на `/complete`. Цель: 409 через фронт ниже 3%.
- Vercel: записи `Upload failed: the store did not take the file` с новым полем `target`.
  `same_origin` показывает сбои через фронт, `store` показывает пользователей из РФ, чей
  резолвер отдаёт IP Vercel (5 из 40 проб).

## Ход работ (2026-12-08)

Сделано:

- nginx: location добавлен, `nginx -t` прошёл, reload. Копии: `/root/backup-20261208-blob-upload/`
  (`gipiti.ru` — файл до изменений, `gipiti.ru.with-location-v1` и `-v2` — промежуточные
  версии location).
- Проверка 1 прошла: `PUT` без токена через фронт получает тот же JSON-отказ стора, что и
  напрямую; `GET`, `DELETE`, `POST` → 403 от nginx; `/_blob-upload/other`, `normalized/` и
  `..%2f` → 404 приложения; `/ping` → 200.
- Проверка 2 прошла (локальный сервер из worktree подписал загрузку, байты ушли через фронт,
  `complete` → 200, файл прочитан из стора с тем же размером): `.txt` в Windows-1251 4 КБ
  (перекодирован в UTF-8), PNG 9,5 МБ, PDF 24,5 МБ как `project_file`. Повторный PUT в тот же
  pathname стор отклонил (400 «This blob already exists»). Без адреса прокси сервер выдал прямой
  адрес стора. Тестовые файлы и строки удалены.

Отступление от плана: в location добавлен `client_body_buffer_size 1m`. Первая версия без него
давала 2 Мбит/с на канале 14 Мбит/с (9,5 МБ за 39 с, 24,5 МБ за 111 с): при
`proxy_request_buffering off` nginx даёт клиенту HTTP/2 окно приёма размером с этот буфер, по
умолчанию 16 КБ. С `1m`: 9,5 МБ за 6 с, 24,5 МБ за 12 с.

По замечанию ревью в location включена проверка сертификата стора (`proxy_ssl_verify on`,
системный набор CA): по этому соединению идут токен загрузки и байты файла. После правки PUT
через фронт по-прежнему получает ответ стора. Основной location сайта сертификат Vercel не
проверяет, как и раньше; это отдельное решение владельца.

Два замечания ревью не взяты. Привязка location к id нашего стора (по префиксу токена) сломала
бы все загрузки из РФ при смене стора или формата токена, а закрывает только чужой PUT на
фиксированный хост под общими лимитами. Запасной rewrite `/_blob-upload/*` на Vercel упирается
в недокументированный лимит тела внешних rewrite.

Переменная `BLOB_UPLOAD_FRONT_URL` заведена в Vercel Production (шаг 5, через CLI: токену MCP
на это прав не хватило). До деплоя с новым кодом её никто не читает.

Осталось: мерж PR владельцем (шаг 6, деплой включает новый путь), проверки 4–5 и наблюдение.

## Откат

- Убрать `BLOB_UPLOAD_FRONT_URL` в Vercel и передеплоить, либо Instant Rollback на предыдущий
  деплой. Сервер снова выдаёт прямой адрес стора. Код откатывать не нужно.
- Location в nginx может остаться: без переменной его никто не вызывает. Удаление: вернуть файл
  из `/root/backup-20261208-blob-upload/`, `nginx -t`, reload.

## Риски

- VPS становится точкой отказа и для загрузок из РФ (для самого сайта он ею уже является).
- Крупные тела (больше 64 КБ) от мобильного абонента до фронта не измерены: в smoke-тесте через
  nginx шли скачивание 3 МБ и `POST` 64 КБ. Закрывается пунктом 4 проверки.
- Токен загрузки и байты файла проходят через VPS в открытом виде после TLS; так же уже идут
  cookie сессии и тексты чатов. В access-лог попадает pathname (id пользователя и загрузки),
  токен в лог не попадает.
- Пользователи из РФ, чей резолвер отдаёт IP Vercel, остаются на прямом пути. Если поле
  `target: "store"` покажет их сбои, следующий шаг: отдельный хост `upload.gipiti.ru`, всегда
  ведущий на фронт, и выбор по стране.
- Лимит nginx 20 запросов в секунду и 100 соединений на адрес действует и на загрузки; три
  параллельные загрузки клиента в него укладываются.

## После (отдельные задачи, не в этом PR)

- Чтение из Blob через фронт: на МегаФоне оно в 3 раза медленнее, чем через nginx. Нужен
  кэширующий `GET`-location на публичный хост стора и подмена адресов для запросов через фронт
  (чип вложения, картинки и видео, лайтбокс, скачивание). Перед этим измерить чтение на МТС.
- Голосовой ввод: на МТС `ai-gateway.vercel.sh` не отдаёт тело. Проверить в браузере (нужны
  авторизация прокси по IP и флаг голоса у тестового аккаунта) и, если подтвердится, пустить
  WebSocket через фронт.
- Билайн, Т2 и домашний провайдер тем же smoke-набором.
- Уменьшение картинок на клиенте перед загрузкой (скорость на мобильной сети).
- За сутки 14 ответов `415` на `POST /api/v1/uploads` (Opera: 10 за секунду, Edge: 4).

## Источники

- https://vercel.com/docs/limits (Proxied request timeout: 120 с)
- https://vercel.com/docs/functions/limitations (4,5 МБ: тело запроса к Functions)
- https://vercel.com/docs/vercel-blob/client-upload , https://vercel.com/docs/vercel-blob/using-blob-sdk
- https://community.vercel.com/t/regional-access-to-vercel-app-varies-by-ingress-ip-from-russia/49777
- https://community.vercel.com/t/custom-domain-response-bodies-stall-in-russia-while-vercel-app-works-on-the-same-ips/49387
