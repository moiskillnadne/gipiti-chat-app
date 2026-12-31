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
   `features.signInServices` of `/config` names them.
3. An account made with a password gets its welcome money when the email is confirmed:
   `POST /auth/email-verification/send`, then `/verify`.
4. `GET /me` (profile and balance), `GET /models` (what can be picked and what each model
   accepts), `GET /chats`.
5. In a chat: `GET /chats/{chatId}/messages`, then `POST /chats/{chatId}/turns`. You make the
   `chatId`; the first turn creates the chat.

## Tokens

- The access token lives 15 minutes, the refresh token works once. Keep it in the device's secure
  storage.
- **One refresh at a time.** Requests that get 401 meanwhile wait for its answer. A refresh token
  used again later than 30 seconds counts as copied and ends the session.
- 401 from `POST /auth/refresh` means sign in again; the reasons are in the OpenAPI document. Keep
  what the user has typed.
- After a 401 on any other request, refresh and repeat it. A turn refused with 401 did not run, so send
  it again with the same `turnId`.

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

1. `POST /uploads` with the name, size and type;
2. `PUT` the bytes to the address it gives, with its headers;
3. `POST /uploads/{uploadId}/complete`, which gives the `url` to put into the message's file part.

`attachments` of `/config` lists the sizes and types; convert a HEIC photo to JPEG before step 1.
When `media.readFront` of `/config` is not null, read files through it, as its description says:
some mobile networks in Russia cannot reach the store.

## Also there

Rename, move and delete a chat (`PATCH`, `DELETE /chats/{chatId}`), edit a message (delete from it
with `DELETE /chats/{chatId}/messages?fromMessageId=`, then `submit`), votes, projects, memory,
voice dictation, and a report on an answer
(`POST /chats/{chatId}/messages/{messageId}/report`), which the app stores require.
