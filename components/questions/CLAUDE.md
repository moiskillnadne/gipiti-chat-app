# Question cards

The `askUser` tool ends the turn with questions (schema, answer text and "what still waits" are in
`lib/chat/ask-user.ts`). While they wait, `QuestionCard` stands in the composer's place; the
composer is hidden, not unmounted. The answers are one ordinary user message, and the card never
touches the composer's draft.

- `use-pending-questions.ts` (in `chat.tsx`) decides whether the card is open. A draft, at the
  moment the questions start to wait or later, closes it for that message until «Ответить»:
  clearing or sending the draft must not bring it up. Sending the answers closes it too, so that a
  failed send does not come back under the card. The status "error" counts as ready.
- A closed card keeps its answers and current question in memory, by message.
- The composer keeps the card away while it dictates, uploads, shows a menu or has not read its
  draft yet, and reports that back; «Ответить» is disabled during a dictation or an upload.
- The rows get their state through `QuestionsContext`, because messages are memoised: its value
  must not change on a tick of a stream.
- Several `askUser` calls of one answer make one card (at most 8 questions) and one row.
- The answers are a user message, whose links the server trusts (`lib/ai/outbound-url-policy.ts`),
  so `buildAnswersText` removes `http(s)://` from what the model wrote.
- A question with no options is an open one: a text field only.
