# The GIPITI API for a mobile app

Start here if you have never worked with this server. This page gives the order of calls and the
rules that are easy to get wrong. The exact shapes are elsewhere:

- `GET /api/v1/openapi.json`: every endpoint except the three of a chat turn, with its errors;
- [the chat turn](api-v1-chat-turn.md): send, follow the stream, resume, stop;
- [chats and messages](api-v1-chat-messages.md): what a stored message holds and how to show it.

The base URL is the site's address plus `/api/v1` (`https://gipiti.ru/api/v1`).

## Every request

- `X-Client-Platform: ios|android` and `X-Client-Version: 1.4.0`. An app older than the minimum
  gets 426 `client_too_old`: show the update screen, a repeat cannot succeed.
- `Authorization: Bearer <access token>` once signed in.
- An error is `{ defined, code, status, message, data? }`. Branch on `status` and `data.reason`;
  `message` is in English and not for the user.
- Send the `X-Request-Id` of an answer with a bug report.
- Every set of values may grow: decode them as strings and ignore what you do not know.

## Order of calls

1. `GET /config`, no sign-in: minimum versions, which ways of signing in are on, file limits, the
   links to the offer and the privacy policy, the read front (see "Files").
2. Sign in: `POST /auth/login`, or `POST /auth/register`. Yandex ID and VK ID go through the
   phone's browser and `POST /auth/external/exchange`; offer them only when
   `features.signInServices` of `/config` names them. It is filled by the `X-Client-Platform`
   header of that request (without it, or with an unknown value, it is empty). The address the
   browser returns to (`app_redirect`) is `https://gipiti.ru/app/sign-in` for Android and
   `gipiti://sign-in` for iOS; no other value is taken. An Android app gets its address through an
   `intent://` link to its package (a page with a button; straight from the service, Chrome is redirected), never by
   a request to it, so it must handle that deep link however it arrives. When `features.referralCodes` is true, the
   sign-up form may offer a field for an invitation code (see "Invitation code").
3. A new account, whichever way it was made, gets its welcome money when the email is confirmed.
   If `emailVerified` of `GET /me` is false, offer it: `POST /auth/email-verification/send`, then
   `/verify`. With `signupBonuses: "withheld"` no bonus will come, so promise nothing.
4. `GET /me` (profile and balance), `GET /models` (what can be picked and what each model
   accepts), `GET /chats`.
5. In a chat: `GET /chats/{chatId}/messages`, then `POST /chats/{chatId}/turns`. You make the
   `chatId`; the first turn creates the chat.

## Invitation code

A friend's invite link is `/i/<code>` on the site. The app sends that code as `referralCode` of
`POST /auth/register`; it can be given at sign-up only.

- When the person pastes a whole link, the app takes its last part itself. Send at most 64
  characters. Spaces around the code and letter case are ignored.
- Leave the field out when the person typed nothing: an empty string is refused like a wrong code.
- 400 `referral_code_invalid`: the code does not invite (unknown, mistyped, or its owner cannot
  invite now). No account was created. With such a code a taken email gets this answer too; with a
  good code it is 409 `email_taken`. Keep what was typed and let the person correct the code or
  remove it, then send the request again. Every such attempt counts towards the sign-up limit (429).
- The Yandex ID and VK ID sign-up takes no code from the app.

## Tokens

- The access token lives 15 minutes, the refresh token works once. Keep it in the device's secure
  storage.
- **One refresh at a time.** Requests that get 401 meanwhile wait for its answer. Save the new
  refresh token before you use the new pair.
- If the answer of a refresh is lost, repeat it at once with the same token: that works within 30
  seconds, at most twice. Later the token counts as copied and the session ends.
- A network error or a 5xx on a refresh is no reason to sign out. A 401 from it is: sign in again
  (the reasons are in the OpenAPI document) and keep what the user has typed.
- Refresh only after a 401 on a request that was sent WITH an access token, and repeat that request
  once. A turn refused with 401 did not run, so repeat it with the same `turnId`.

## Not paying twice

A turn costs money, and a phone network repeats and loses requests. The full rules are in
[the chat turn](api-v1-chat-turn.md); never break these:

- One `turnId` per user action. A request whose outcome you do not know is repeated with the same
  `turnId`, never a new one.
- A lost connection is not a free or a failed turn: it may still be running. Read `stream` before
  anything else.
- Never send or `regenerate` on your own after an error. Offer a button, and block a double tap.
- After a 409 read `stream` and the messages.

## Balance

- 402 on a turn: the balance is over. The message is stored, so after a top-up use `regenerate`.
- `data-balanceNotice`, in the stream or in a stored message: show your own text.
- Never show the `content` or `error` of a tool result: it is written for the model. See the chat
  turn page.

## Files

A photo or a document goes to the file store, not through the API:

1. `POST /uploads` with `purpose` (required, `chat_attachment` for a message), the file name, its
   size and type;
2. `PUT` the bytes to `upload.url` with `upload.headers`. When the answer has `upload.fallbackUrl`,
   a failed `PUT` may be sent there for the last attempt;
3. `POST /uploads/{uploadId}/complete`. The message's file part takes `name`, `mediaType` and `url`
   from this answer, not from what you sent.

`attachments` of `/config` lists the sizes and types; convert a HEIC photo to JPEG before step 1.
When `media.readFront` of `/config` is not null, read files through it, as its description says:
some mobile networks in Russia cannot reach the store.

## Connecting a service

Gmail, Linear and the others (`GET /me/integrations`). All calls take the access token.

1. `GET /me/integrations`. `access.state` says whether the account may connect; `connectMethod`
   says how. With `token`, show a field and call `POST /me/integrations/{provider}/token`. With
   `consent`, go on.
2. `POST /me/integrations/{provider}/authorization` with
   `{ "appRedirect": "gipiti://integration" }`.
3. Open `authorizationUrl` in the system's sign-in browser window (`ASWebAuthenticationSession`,
   Custom Tabs), with `gipiti://integration` as the return address.
4. The return carries `code` or `error`. `error=unavailable`: say that connecting failed and offer
   to start again.
5. `POST /me/integration-authorizations/completion` with `{ "code": ... }`. The service is
   connected only now. 200 is the service as `GET /me/integrations` lists it.

Complete only what a browser window the app opened itself has returned, and ignore any other
`gipiti://integration` link (the server refuses such a `code` anyway).

The start answers 403 `app_return_unavailable` while connecting from the app is not switched on for
the account: show the same text as in the table below. A service with `connectMethod: token` is not
affected.

The same account must start and complete, within 10 minutes, once. If the person closes the window,
nothing happened.

| Answer of the completion | What the screen says |
| --- | --- |
| 400 `declined` | Access was not given. |
| 400 `missing_permissions` | Not every permission was ticked: start again and tick all. |
| 400 `expired` | It took too long: start again. |
| 400 `invalid_return` | This attempt cannot be used: start again. |
| 403 `app_return_unavailable` | Connecting in the app is not available yet: the service can be connected on the website. |
| Any other 403 | The account cannot connect services (`data.reason`, as at the start). |
| 502 | The service does not answer: start again later. |

If the answer of the completion is lost, read `GET /me/integrations` first: it may have worked. A
repeat answers `invalid_return`. After a 502 or a 400 the `code` is of no use: start anew.

## Deleting an account

The app stores require it. Show it only while `features.accountDeletion` of `GET /me` is true
(absent: treat as false). While it is off for an account, both endpoints below answer 403
`account_deletion_unavailable`. The field does not say which proof is needed: `hasPassword` of
`GET /me/sign-in-methods` does.

1. `GET /me/billing/balance`. **The whole remainder is forfeited and not returned**: show
   `balance.total` and have the person confirm it.
2. Proof: the password, or for an account without one a `code` from `POST /me/deletion/code`, which
   emails it (409 `password_required` there means: ask for the password).
3. `POST /me/deletion` with `password` or `code`. Send `balance.total.amountMinor` as
   `expectedForfeitMinor` when it is above zero; otherwise (zero, a debt, `balance: null`) leave
   the field out. 204: the account is gone and every session has ended, so drop the tokens.

409 `balance_changed` carries the new amount in `data.balance`: show it and ask again. Nothing was
deleted then. The other refusals are in the OpenAPI document; some of them may come after the
renewal of a subscription was already cancelled.

## Also there

Rename, move and delete a chat (`PATCH`, `DELETE /chats/{chatId}`), edit a message (delete from it
with `DELETE /chats/{chatId}/messages?fromMessageId=`, then `submit`), votes, projects, memory,
voice dictation, and a report on an answer
(`POST /chats/{chatId}/messages/{messageId}/report`), which the app stores require.
