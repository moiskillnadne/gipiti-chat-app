# Alerts about money and crons

`server/modules/alerts/` tells the owner when something with money or a cron breaks, a connected
service or web search fails for many, or a user reports an answer of the model.

## Where it goes

Only the Vercel **production** deployment sends messages. Everywhere else there is just the log
line. Every alert writes `console.error("[ops-alert]", { key, ... })`, so the Vercel logs have all
of them, including the ones not sent.

A message goes to Telegram when both variables below are set. Otherwise, or when Telegram fails,
it is an e-mail to `emailConfig.forwardTo` (the support mailbox).

At most one message per problem and case in an hour (a refused or missing exchange rate, and a
refund that is asked for again because its payment is not recorded yet: in a day), and at most 10 per kind of problem (`key`) in an hour. The tenth says that the list may be
incomplete. The counters are in Redis; without Redis each server instance counts on its own.

A delivery that fails is tried once more after a second. If that fails too, the claim is given
back, so the next occurrence tries again, and the log gets `[ops-alert] not delivered` with the
key and details.

## What is sent

Besides the weekly heartbeat (below):

| `key` | When |
| --- | --- |
| `payment-webhook-failed` | CloudPayments `pay`, `recurrent` or `refund` was answered with a non-zero code or threw. Nothing was written; the provider repeats the notification. Includes a renewal of a plan with no price, and a refund under 47 hours old whose payment is not recorded yet |
| `payment-needs-reconciliation` | The notification was accepted but money needs a person: a charge of a replaced plan or of a deleted account (not credited, refund it), a test plan paid by a non-tester, amount mismatch, a top-up paid twice, a refund not applied (also one whose payment is still unknown after 47 hours: it was most likely never credited, so debit only if you see the credit), a refund of an older subscription payment (the newer pool is left alone), recurrent not cancelled |
| `cron-failed` | A route under `app/api/cron/` threw, or reported `failedCount` above zero |
| `fx-rate-jump` | A fetched rate differs by more than 20% from the last one (rejected, or taken when the last one is over 24 h old) |
| `fx-rate-missing` | The source's answer lacks an active currency |
| `fx-rate-stale` | The RUB rate is older than 6 hours (not sent by a run that refused the new rate) |
| `charge-without-fx-rate` | A charge was skipped because no rate is stored |
| `chat-charge-failed` | A chat, image, video, web search or page reading charge was lost |
| `chat-unpriced-turn` | A chat answer had tokens but no price |
| `chat-media-without-cost` | An image or video was delivered and the gateway gave no cost |
| `api-charge-failed` | A public API charge was lost |
| `api-zero-cost` | A priced model was reported as $0 on the public API |
| `api-budget-unavailable` | Redis fails, the public API refuses paid requests |
| `cloudpayments-write-unknown` | A change at CloudPayments (create, cancel) got no answer |
| `resume-recurrent-unknown` | A resumed subscription's recurrent may exist at CloudPayments without our record |
| `gateway-account-refused` | AI Gateway answered 401, 402 or 403 to a public API request |
| `integration-service-unavailable` | 5 failures of one connected service in 30 minutes: a timeout, HTTP 5xx, no usable answer, a refused Google client. One user's failures within a minute count once. Once in 6 hours per service |
| `integration-access-lost` | 3 different connections of one service in an hour ended their access or got a 403. Once in 6 hours per service |
| `search-account-refused` | AI Gateway refuses a web search or page reading with 401, 402 or 403, or says the balance or budget is used up, so they work for nobody. At the first failure; once in 6 hours per status |
| `message-report` | A user reported an answer of the model (`POST /api/v1/chats/{chatId}/messages/{messageId}/report`). No money involved. A new report or a changed reason, not a repeat, and at most one message per user in an hour, so look for their other reports in the table. Ids, the reason, the model and whether there is a comment; the comment itself is only in the `MessageReport` table |
| `search-unavailable` | 5 failures of web search or page reading in 30 minutes: the lookup's deadline, HTTP 400, 404, 408, 424, 429 or 5xx, a network failure, no usable answer, no tool call by the helper, a failed search tool (not a failed page read). One user's failures within a minute count once. Once in 6 hours |
| `lifecycle-emails-quota` | Resend refused a letter of GIPITI's for the daily or monthly quota: no letters until the next UTC day, and codes may not go out either. Once a day |
| `lifecycle-emails-account` | Resend refused a letter for the key, the domain or the account. The run stops |
| `lifecycle-emails-refused` | Resend refused 3 letters in a row as invalid (a key of a wrong shape looks like this). The run stops, the letters are tried again |
| `lifecycle-emails-prices` | A letter with prices was due and the prices in the letters are older than 90 days. At most once in 7 days |

An empty search result and a "page not found" are not counted, because an ordinary miss looks the
same.

Refused `check` notifications, `fail` notifications, invalid signatures and ordinary user errors
send nothing. A cron that Vercel kills for running too long, or never starts, sends nothing.

## Correcting a wrong exchange rate

The newest `FxRate` row of a currency is the one billing uses. To correct a rate that was accepted
wrongly, insert a row with the right value (quote-currency units per 1 USD) in the production
database:

```sql
INSERT INTO "FxRate" (base_currency, quote_currency, rate, source)
VALUES ('USD', 'RUB', 80.00, 'manual');
```

Charges use it at once. The next hourly run compares the source with it: a source value more than
20% away is refused, but only for 24 hours, after which it is accepted again (with an alert). If the
source is still wrong then, repeat the insert. Charges already taken at the wrong rate are not
recalculated; each `usage_debit` row of `Transaction` keeps its `fx_rate`.

## Switching to Telegram

1. Create a bot with `@BotFather` and copy its token.
2. Send the bot any message, then read the chat id from
   `https://api.telegram.org/bot<token>/getUpdates`.
3. In Vercel: project, Settings, Environment Variables, **Production** only:
   `OPS_ALERT_TELEGRAM_BOT_TOKEN` and `OPS_ALERT_TELEGRAM_CHAT_ID`.
4. Redeploy (variables reach only new deployments), then send a test.

## Testing and the weekly heartbeat

The cron `ops-heartbeat` (Mondays 06:00 UTC) sends «Оповещения работают» with the stored RUB rate
and its age, through the same channel as the alerts. It is not deduplicated or capped. A Monday
without that message means the channel is dead. To send it now:

```bash
vercel crons run /api/cron/ops-heartbeat
```

The answer's `outcome` is `telegram`, `email` or `logged_only` (not production). When nothing could
be delivered (tried twice) the run answers 500, so Vercel shows it as failed, and the logs have
`[ops-alert] delivery failed`. An answer of `email` while Telegram is set up means Telegram does
not work.
