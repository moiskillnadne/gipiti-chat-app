# API v1: the chat turn

For the author of a client that is not the website. Sending a message, following the answer,
stopping it. Messages, chats, models and uploads are in the OpenAPI document
(`GET /api/v1/openapi.json`); these three routes stream or are tied to a stream, so they are not in
it.

Sign in with `Authorization: Bearer <access token>` (`POST /api/v1/auth/login`). Every answer is
`Cache-Control: no-store` and carries `X-Request-Id` (send it with a bug report). Ids (`chatId`, `turnId`, `message.id`) are UUIDs that you make.

One rule for every retry: make a `turnId` per user action, and repeat a request whose outcome you do
not know with the SAME `turnId` (see "After a 500 or a lost answer").

A native app names itself on every request: `X-Client-Platform: ios|android` and
`X-Client-Version: 1.4.0` (see "An outdated app").

| Request | Answer |
| --- | --- |
| `POST /api/v1/chats/{chatId}/turns` | 200, the answer as a stream |
| `GET /api/v1/chats/{chatId}/stream?afterMessageId=` | 200 stream, or 204 |
| `POST /api/v1/chats/{chatId}/turns/{turnId}/stop` | 204 |

A turn can take up to 800 s. Set no shorter total timeout on the two streaming requests; the server
sends a keep-alive every 15 s while it is quiet.

## Sending a turn

```json
{
  "turnId": "uuid, new for every user action, kept when a request is repeated",
  "trigger": "submit",
  "message": {
    "id": "uuid",
    "role": "user",
    "parts": [{ "type": "text", "text": "Hello" }]
  },
  "modelId": "id from GET /models",
  "settings": {
    "thinking": { "type": "effort", "value": "high" },
    "image": { "aspectRatio": "1:1", "quality": "high" },
    "video": { "aspectRatio": "16:9", "duration": "5", "resolution": "720p", "mode": "std" }
  },
  "webSearch": true,
  "projectId": "uuid",
  "previousGenerationId": "string"
}
```

- `turnId`, `trigger`, `message` and `modelId` are required. A field the server does not know is
  ignored.
- The first turn with a new `chatId` creates the chat. There is no "create chat" call.
- `projectId` puts a chat being created into that project; it is ignored for an existing chat.
- A chat answers on one model. A later turn may name another model of the same kind: the chat keeps
  its own, and `data-modelId` says which answered. A model of another kind (text against image or
  video) is 409 `chat_mode_conflict`.
- `webSearch` is on unless you send `false`.
- A file part is `{ "type": "file", "mediaType", "name", "filename"?, "size"?, "url" }`. Only a URL
  that the v1 upload calls returned is accepted.
- A text part holds at most 50 000 characters.

`trigger`:

- `submit` sends a new message. The server stores it once: the same `message.id` again is 409.
- `regenerate` asks again for the chat's last question (the "retry" button, or a retry after a
  failure). It creates nothing: an unknown message is 404 `message_not_found`, one with a later
  question after it is 409 `message_not_last`. Send the message as it was. The new answer replaces
  the old one, except when the new turn fails (or ends empty or cut by the balance) and when the old
  answer has a confirmation card: then both stay. Reload the messages to see which are stored.

To edit a message: `DELETE /api/v1/chats/{chatId}/messages?fromMessageId={id}`, then `submit` with
a new `turnId`, as it is a new action (the same `message.id` is fine once it is deleted).

## The stream

Server-sent events in the AI SDK UI message stream format (`useChat` of `@ai-sdk/react` reads it):
`data: {json}` lines, ended by `data: [DONE]`.

The usual parts: `start` (holds the assistant `messageId`), `start-step`, `finish-step`,
`text-start|delta|end`, `reasoning-start|delta|end`, `finish`, `abort`, `error`.

Data parts to handle:

| Part | Meaning |
| --- | --- |
| `data-modelId` | The model that answers. Comes first |
| `data-turnId` (transient) | The running turn: what "stop" must name. Also in a resumed stream |
| `data-keepalive` (transient) | Nothing. Ignore it |
| `data-usage` | Token usage and cost of a text turn |
| `data-mediaGeneration` | The card of an image or video: `documentId`, `mediaType`, `status` (`generating`, `done`, `error`, `stopped`), `url`, `errorMessage`. A part with the same `id` replaces the earlier one |
| `data-balanceNotice` | The balance cut the answer short: `kind` is `cut`, `isEmailBonusOffered`. Show your own text; the amount of the bonus is in `GET /config` |
| `data-interrupted` | The answer was cut off: `reason` is `user`, `time_limit` or `stalled` |
| `data-resumeState` (transient) | Only from `GET .../stream`, see below |
| `data-appendMessage` (transient) | Only from `GET .../stream`: `data` is a JSON string of a whole stored assistant message. Put it in the list, replacing one with the same id |

`error` carries `errorText`, a code such as `chat_stream:failed`, `chat_stream:rate_limited`,
`chat_stream:unavailable`, `chat_stream:too_large`, `chat_stream:context_too_long`; show your own
text for it.

Tool parts (`tool-input-start`, `tool-input-available`, `tool-output-available`,
`tool-output-error`): `webSearch`, `extractUrl`, `readProjectFile`, `generateImage`,
`generatePdf`, `generateDocx`, `generatePptx`, `generateMarkdown`, `generateTxt`, `generateCsv`,
`calculator`, `askUser`, `findIntegrationTools`, `callIntegrationTool`, `searchChats`, `readChat`.
Expect new names: show an unknown one as a plain step.

The stream carries the whole result of a tool, unlike the stored messages, which
`api-v1-chat-messages.md` trims: of `searchChats` and `readChat` also snippets and the text of past
chats. They are the same user's chats; show no more of them than a stored message has.

- Never show the `content` or `error` of any tool result. Those are written for the model and may
  tell it to send the user to the website to top up. A refused call has a `refusalReason` in its
  output (`balance`, `disabled`, `limit`): show your own text for it, and your own text for any
  other failed step.
- `askUser` is a question card: show its questions and send the answers as an ordinary user message
  in the next turn.
- A change in a connected service waits for the user. Its `callIntegrationTool` result has
  `status: awaiting_confirmation` and `actionId`, in `tool-output-available` and in a message sent
  by `data-appendMessage`. The change may already be decided or expired, so read it with
  `GET /api/v1/me/integration-actions/{actionId}` before you show the buttons, then show what will
  be done and send the decision (see "A change that waits for the user" in
  `api-v1-chat-messages.md`). An app that ignores `actionId` keeps working.

## Following a turn again

After a dropped connection, a return from the background or a 409, call
`GET /api/v1/chats/{chatId}/stream?afterMessageId={id of the message you sent}` before anything
else. Send again only as "After a 500 or a lost answer" says.

Usually the turn keeps running without the connection. Not always: when the server cannot keep a
resumable stream for it, a lost connection stops the turn. A text turn is then charged for what it
made, and the stored answer carries `data-interrupted`. So never take a lost connection for a free
one.

A resumed stream that ends without `data: [DONE]` is a lost connection, not the end of the answer:
ask `stream` again.

The answer is either the live stream from its start (replace what you have of that answer), or
`data-resumeState`:

| `state` | Do |
| --- | --- |
| `finished` | Take the `data-appendMessage` parts that follow |
| `pending` | The turn may still be running. Ask again after a few seconds |
| `abandoned` | It is over without an answer. Offer "retry" (`regenerate`) |
| `not_stored` | The message is not saved. `submit` it again, same `message.id` and `turnId` |
| `outdated` | The chat moved on from another device. Reload its messages; never retry |

Without `afterMessageId` the route answers only a live stream, and 204 when there is nothing to
resume. A chat that does not exist is 404 without `afterMessageId` and `not_stored` with it.

## Stop

`POST /api/v1/chats/{chatId}/turns/{turnId}/stop`, no body, 204. It asks the server to stop; keep
reading the stream, which ends with `abort` and `data-interrupted`. What was generated is saved and
charged. A stopped image or video is free only when the stop lands before the model's provider has
returned it; after that it is saved and charged. A stop sent before the chat is saved is accepted.
Closing the connection is not a way to stop: the turn usually keeps running (see "Following a turn
again").

## Errors

```json
{ "defined": false, "code": "CONFLICT", "status": 409, "message": "...", "data": { "reason": "..." } }
```

| Status | `data.reason` | Do |
| --- | --- | --- |
| 400 | `invalid_request` | A bug in the client |
| 400 | `message_too_long` | Ask the user to shorten the text |
| 401 | `not_authenticated`, `invalid_token`, `unsupported_authorization` | Refresh the token, or sign in |
| 402 | `insufficient_balance` | See below. `data.isEmailBonusOffered: true` when confirming the email would add a bonus |
| 403 | `cross_site_request` | Cookie callers only |
| 404 | `chat_not_found` | The chat is deleted or is not this user's |
| 404 | `message_not_found` | `regenerate` of a message the chat does not hold. Reload its messages |
| 405 | `method_not_allowed` | A bug in the client |
| 409 | `turn_already_exists` | This `turnId` already runs or ran. Read `stream`, then messages |
| 409 | `message_already_sent` | This `message.id` is stored. Read `stream`, then messages |
| 409 | `message_not_last` | `regenerate` of an older question. Reload the messages |
| 409 | `chat_mode_conflict` | Use a model of the chat's kind, or a new chat |
| 426 | `client_too_old` | Ask the user to update the app; see "An outdated app" |
| 429 | `too_many_requests` | Wait and try again |
| 429 | `too_many_turns` | An earlier answer is still being written |
| 500 | none | See "After a 500 or a lost answer" below |
| 502, 504, or any body not in this envelope | | The server may still be working. See "After a 500 or a lost answer" |

A refusal (4xx) means no model was called and nothing was charged.

**After 402** the user's message is stored, with an assistant message under it that holds one part:
`{ "type": "data-balanceNotice", "data": { "kind": "empty", "isEmailBonusOffered": false } }`. So
`stream` answers `finished` and one `data-appendMessage`: recognise it by that part, and show your
own screen for an empty balance. After the top-up, send the message with `regenerate`; `submit`
would answer `message_already_sent`. `kind` may get new values.

**After 409** never send the same thing again on your own. Read `stream` with `afterMessageId`, then
the chat's messages. If `message_already_sent` is followed by `not_stored`, the id is taken in
another chat: send the message under a new `message.id`.

### An outdated app

All three routes, like the rest of the API except `GET /config` and `GET /openapi.json`, answer 426
`UPGRADE_REQUIRED` to a request that carries both `X-Client-Platform` and `X-Client-Version` below
`clients.{platform}.minSupportedVersion` of `GET /config`:

```json
{
  "defined": false,
  "code": "UPGRADE_REQUIRED",
  "status": 426,
  "message": "...",
  "data": { "reason": "client_too_old", "minSupportedVersion": "1.4.0", "updateUrl": null }
}
```

It comes before authentication, so nothing was stored, run or charged, and a repeat cannot succeed.
Show the update screen (`updateUrl` is the store page, or null).

### After a 500 or a lost answer

A lost answer is no status at all, a 502, a 504, or any body that is not the envelope above. A 500 in
the envelope is handled the same way.

1. Read `stream` with `afterMessageId`. A live stream or `finished`: follow it. For a lost
   `regenerate`, compare the id in `data-appendMessage` with the answer you had. The same id means
   the request did not arrive or has only just started: on the user's tap, repeat it with the same
   `turnId`. Another id is the new answer.
2. `not_stored`: `submit` with the same `message.id` and the same `turnId`.
3. Otherwise (`pending`, `abandoned`): on the user's tap, `regenerate` with the same `turnId`. Never
   on your own. After a 500, `pending` can last about 14 minutes although nothing runs, so do not
   make the user wait for it. (`outdated`: reload, never retry.)
4. 409 `turn_already_exists`: the turn runs or ran, so read `stream` again. Use a new `turnId` only
   after `abandoned`, or when the 409 stays while `stream` says `not_stored` (the server died before
   storing the message), or when the 409 stays for more than a minute while `finished` still shows
   the earlier answer's id. A retry of an answer you have received is a new action and takes a new
   `turnId`.

## What protects from a double charge

- A `submit` runs only when the server inserted the message. A repeat is refused before any model
  call, whatever its `turnId`.
- A `turnId` runs once: it is claimed (Redis, 24 h) and given back only when the turn ended without
  a model call.
- Two `regenerate` with different `turnId` are two paid answers. Block a double tap on "retry".
- Left open: while Redis fails, claims are kept per server instance, so the same `regenerate` sent
  twice to two instances could run twice (`submit` stays protected). A server that dies mid-turn
  keeps the `turnId` taken: see step 4 above.
