---
date: 2026-12-28
status: accepted
branch: feat/integration-flags
session: 35015e01-b2c6-4228-b974-561156a8fb97
---

# Отдельный переключатель для каждой интеграции

## Context

Сейчас Gmail, Google Calendar и Linear включаются одним флагом `isIntegrationsEnabled`. Linear готов для всех, а Google нельзя открыть без верификации (для Gmail ещё и аудит CASA). Поэтому нельзя открыть Linear, не показав всем нерабочие кнопки Google.

Цель: одна интеграция – один флаг в Vercel. Их можно включать независимо, для всех или для отдельных пользователей, без деплоя. Код нужен только для добавления нового сервиса.

## Как будет работать

| Флаг в Vercel | Сервис | На старте |
|---|---|---|
| `isGmailIntegrationEnabled` | Gmail | только владелец |
| `isGoogleCalendarIntegrationEnabled` | Google Calendar | только владелец |
| `isLinearIntegrationEnabled` | Linear | только владелец; для всех включает владелец |

- Общий флаг `isIntegrationsEnabled` убираем. Раздел «Интеграции» виден, если пользователю включён хотя бы один сервис.
- Выключенного сервиса нет нигде: ни в списке, ни у модели в чате. Подключить его и подтвердить ожидающее действие нельзя.
- Подключение при выключении не удаляется: включили снова, и оно работает. Отключить сервис через API можно и при выключенном флаге, как сейчас.
- Флаг не прочитался – этот сервис считается выключенным, остальные работают.
- Правило «только для платящих» не меняется.

## Что меняется в коде

1. **`server/flags.ts`**: три флага вместо одного (общие настройки в маленьком помощнике) и карта `INTEGRATION_FLAGS satisfies Record<IntegrationProviderId, …>`. Новый сервис без флага не пройдёт проверку типов. Из `catalog.ts` берётся только тип: `flags.ts` импортирует `proxy.ts`.
2. **`server/http/is-integrations-enabled.ts` → `read-enabled-integrations.ts`**: `readEnabledIntegrations(userId)` возвращает набор включённых сервисов. Каждый флаг читается отдельно через `.run({ identify })`, ошибка пишется в лог с именем сервиса.
3. **`app/account/integrations/_lib/check-integrations-flag.ts`**: «включён хотя бы один» по той же карте. `page.tsx`, `layout.tsx` и `load-integrations-row.ts` не меняются.
4. **`server/api/v1/me/integrations/router.ts`**:
   - `list` отдаёт только включённые сервисы; если их нет, `disabled`, как сейчас;
   - `authorize`: не включено ничего – 403 `integrations_unavailable`; выключен именно этот сервис – 404 (в контракте уже есть «not offered here»);
   - `decide` с `approve`: сначала читает действие (`getActionOfUser`), затем проверяет флаг его сервиса; выключен – 403. Отклонить можно всегда.
5. **`server/modules/integrations/`**: `list-integrations.ts`, `turn-integrations.ts` и `finish-connection.ts` получают набор включённых сервисов параметром, сами флаги не читают. `finishConnection` проверяет сервис до обмена кода: выключили во время подключения – `service_unavailable`.
6. **Вызовы**: `prepare-chat-turn.ts` и `app/api/integrations/callback/route.ts`.
7. **`server/analytics-flags.ts` и `app/.well-known/vercel/flags/route.ts`** берут флаги из `INTEGRATION_FLAGS`, чтобы новый сервис не вписывать вручную.
8. **Документы**: `docs/ops/integrations.md` (таблица флагов, как включить, как добавить сервис), `server/modules/integrations/CLAUDE.md`, `app/account/CLAUDE.md`, `.env.example`, описание `list` в контракте и `pnpm api:spec`.

Миграций нет, форма ответов API не меняется.

## Тесты

- **Новые модульные**: `readEnabledIntegrations` (разные флаги, ошибка одного); роутер (список, 403 и 404 в `authorize`, подтверждение и отклонение при выключенном сервисе); `listTurnIntegrations` (подключённый, но выключенный сервис не попадает в чат).
- **Обновить**: `analytics-flags.test.ts`, `callback/route.test.ts`, моки в трёх тестах подготовки чата и `chat-model-route.test.ts`, интеграционный тест.
- **e2e**: `setFlags` в `account-integrations.test.ts` и `account-switch.test.ts` переходит на три флага. Новый сценарий: включён только Linear – строк Google нет, подключённый Gmail не считается.

## Порядок

1. Создать три флага в Vercel (`vercel flags create … --scope riabkov-team`), в production включить только для `user.id` владельца. До слияния, чтобы доступ владельца не пропал.
2. Ветка `feat/integration-flags` от свежего `origin/main`: код пишет `coder` в отдельном worktree, план коммитится вместе с кодом.
3. Критика агентом `review`, исправления, моя финальная проверка diff.
4. PR в `main`. Сливаю только после «да» владельца.
5. После деплоя проверка на проде, затем архивация `isIntegrationsEnabled`.
6. Linear для всех включает владелец (или я по его слову).

## Риски

- **Пропадёт доступ владельца**, если код выйдет раньше флагов. Поэтому флаги создаются первыми.
- **Откат на старый деплой** после архивации общего флага скроет интеграции. Архивируем только после проверки.
- **Набор инструментов в чате** меняется при переключении флага, и кэш промпта у подключивших сервис один раз сбросится.
- **Политика конфиденциальности** не упоминает интеграции. Дополнить её стоит до открытия Linear всем; в этот PR не входит.

## Проверка

- `pnpm check`; `pnpm test:integration` для интеграций; e2e `account-integrations` и `account-switch`.
- `git grep isIntegrationsEnabled` не находит кода, только старые планы.
- На проде в сессии владельца: в разделе три сервиса, Linear отвечает в чате. Затем выключить себе Gmail: строка исчезает, Linear и Calendar на месте; вернуть обратно.
