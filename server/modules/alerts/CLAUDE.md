# Alerts to the owner

- Money or a cron that breaks is reported with `scheduleOpsAlert` (`send-ops-alert.ts`): it never blocks and never throws. `sendOpsAlert` is for a caller that needs the outcome. What is sent, when and by which `key`: `docs/ops/alerts.md`; a new `key` gets a row there.
- `details` holds internal ids, codes and numbers only: no e-mail, name, message text or error message (a failed query's message lists its bound values; use `describeErrorSafely`). A CloudPayments `AccountId` may be an e-mail.
- `dedupeId` decides what counts as the same case. A lost charge must be unique each time; a standing fault (a model, a currency) must not be.
- Only the production deployment sends. The Telegram URL holds the bot token, so that call stays out of both tracers.
