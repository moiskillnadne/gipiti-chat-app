# Reading chats and messages (API v1)

For the author of the mobile app. The exact shapes are in `GET /api/v1/openapi.json`; this page
says what they mean. Every request needs `Authorization: Bearer <access token>`.

## Messages of a chat

`GET /api/v1/chats/{chatId}/messages?limit&cursor`

- `limit` 1 to 100, default 20. The answer is `{ items, nextCursor }`.
- **Newest first.** Reverse a page to show it in order; pass `nextCursor` as `cursor` to load older
  messages; `null` means there are none. A question never comes after its own answer.
- 404: no such chat, or another account's. 400 `data.reason: invalid_cursor`: a cursor this API
  did not give.
- A message: `id`, `role` (`user` | `assistant` | `system`), `createdAt` (ISO 8601, UTC),
  `modelId` (or `null`), `parts`.
- Every set of values below may grow. Decode `role`, `type`, `state`, `status`, `reason` as plain
  strings and ignore what you do not know.

## Parts

A part is one flat object. `type` says which other fields are set. The names are those of AI SDK
UI message parts, so stored parts can be handed to `useChat` next to parts that came by stream.
They are trimmed to what the website shows: never provider metadata, full tool results, or the
text of an error.

| `type` | Fields | How to show it |
| --- | --- | --- |
| `text` | `text` (Markdown) | The message itself |
| `reasoning` | `text` | A collapsed "thoughts" block |
| `file` | `url`, `mediaType`, `filename?`, `name?`, `size?` | A file the user attached (user messages only). A turn that sends it again needs `name` |
| `source-url` | `sourceId`, `url`, `title?` | A list of sources under the answer |
| `tool-*` | `toolCallId`, `state`, `input`, `output?`, `errorText?` | See below |
| `data-mediaGeneration` | `id`, `data` | A picture or video card: `data.mediaType`, `data.status` (`done`, `error`, `stopped`, `generating`), `data.url?`, `data.prompt?`, `data.modelId?`, `data.aspectRatio?`, `data.durationSeconds?`, `data.errorMessage?` (safe to show), `data.generationId?` (send as `previousGenerationId` to edit the picture) |
| `data-imageGenerationFinish`, `data-videoGenerationFinish` | `data` | Cards of older messages: `data.imageUrl` or `data.videoUrl`, `data.userPrompt?` |
| `data-balanceNotice` | `data.kind` (`empty`: the balance is over; `cut`: it cut the answer short), `data.isEmailBonusOffered` | Your own text and screen. An `empty` notice is a whole message with only this part |
| `data-interrupted` | `data.reason` (`user`, `time_limit`, `stalled`) | "The answer was stopped" |
| `unknown` | `originalType` | A part this API cannot describe: show nothing, or "open the chat on the site" |

A picture or video stored as a card is not repeated as a `file` part.

### Tools

`state` is `input-streaming`, `input-available`, `output-available` or `output-error`. A stored
call without a result (the answer was cut off) stays `input-available`.

In a finished call, `output.error` (`failed`) means it did not work, and `output.refusalReason`
(`balance`, `disabled`, `limit`) means it was not run. Then there is nothing else in `output`,
but `isEmailBonusOffered` on a refused picture and `scope` of `tool-searchChats` and `tool-readChat`. The text a model writes after such a refusal is its
own and may mention topping up.

| `type` | `input` | `output` |
| --- | --- | --- |
| `tool-webSearch` | `query` | `results[]`: `url`, `title` |
| `tool-extractUrl` | `urls[]` | `results[]`: `url`, `title?`, `success?`. `success: false`: this page was not read, do not list it; if no page was read, the step failed |
| `tool-readProjectFile` | `file` (name or number) | `fileName` |
| `tool-searchChats` | `query?` | `scope` (`account`: chats outside projects; `project`: chats of this chat's project), `chats[]`: `id`, `title?`, `lastMessageAt?`. An empty list: nothing was found. A deleted chat leaves the list |
| `tool-readChat` | `page?` | `scope`, `chatId`, `title?`, `lastMessageAt?`. After the chat was deleted: `scope`, `chatId`, `lastMessageAt?`, `isDeleted: true` |
| `tool-calculator` | `expression` | `result`, `formatted` (both strings) |
| `tool-findIntegrationTools`, `tool-callIntegrationTool` | `service`, `tool` | Empty; for a change, `status`: `pending` (waits for the user), `running`, `succeeded`, `failed`, `denied`, `expired`, `unknown` (sent, nobody knows how it ended) or `gone` (no longer kept). `actionId` comes only with `pending`, see "A change that waits for the user". A part that came by stream says `awaiting_confirmation` and may be old: read its state by `actionId` |
| `tool-askUser` | `title?`, `questions[]`: `question`, `options[]` (`label`, `description?`), `isMultiple?` | `status: shown`. The user's answers are the next user message. Only the last message's questions are still open, and not when it has `data-interrupted`. A call that never showed its questions is left out |
| `tool-generateImage` | `prompt` | `imageUrl` |
| `tool-generatePdf`, `...Docx`, `...Markdown`, `...Txt`, `...Csv`, `...Pptx` | `title` (the file's name, without extension) | `pdfUrl`, `docxUrl`, `markdownUrl`, `txtUrl`, `csvUrl` or `pptxUrl` |

The extension of a made file follows from the type: `pdf`, `docx`, `md`, `txt`, `csv`, `pptx`.

### A change that waits for the user

The model never changes anything in a connected service by itself. For `output.status: pending`:

1. `GET /api/v1/me/integration-actions/{actionId}`. Show buttons only when `state` is `pending`.
2. Show what will be done: `serviceName`, `toolName`, `arguments` (with `targetLabels` for the
   names behind ids), and `servicePrompt` when there is one.
3. `POST /api/v1/me/integration-actions/{actionId}/decision` with `decision`: `approve` or `deny`.
   With a `servicePrompt`, approve with `choice` (the `value` of one of `servicePrompt.choices`)
   and `promptId` (`servicePrompt.id`).
4. Show the `state` of the answer. It is still `pending` when the service asks its own question:
   show the new `servicePrompt`. While it is `running`, read the action again every few seconds.

An approval makes the change inside the request and can take over 30 s. After a timeout or a lost
answer, read the action before you show anything. A 403 `purchase_required` or
`integrations_unavailable` on `approve` means the change cannot be approved now; it can still be
declined.

An app that ignores `actionId` keeps working.

## A chat

`GET /chats`, `GET /chats/{chatId}`, `PATCH /chats/{chatId}` and `GET /projects/{projectId}/chats`
carry `modelId`: the model the chat is bound to, so the next turn runs on it. `null` means the
next turn takes the model it names.

## Rename or move

`PATCH /api/v1/chats/{chatId}` takes `title` (1 to 200 characters after trimming), `projectId`
(`null` takes the chat out of its project), or both. Both are changed together or not at all.
The title of a new chat is written by the server a few seconds after its first message. It never
replaces a title set meanwhile.
