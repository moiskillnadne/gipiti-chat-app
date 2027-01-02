# Search across past chats

The model finds and reads the user's other chats with `searchChats` and `readChat` (`lib/ai/tools/`), behind the flag `isChatSearchEnabled`. Plan: `docs/plans/2027-01-02-poisk-po-proshlym-chatam.md`.

- **Scope** comes from the stored chat, never from the model: a chat outside projects reads chats with no project, a chat of a project only that project's; always the owner's, never the current chat (`scope-sql.ts`). Every chat that may not be read gives one and the same error.
- **Read** are the text parts of user and assistant messages and the names of attached files; no reasoning, tool or data parts. Both queries run inside the database with a 3 s statement limit; no message is loaded whole. A message with `\u0000` or a lone surrogate would break the `json` operators, so read parts through `readableParts` (`message-sql.ts`).
- **Matching** (`search-past-chats.ts`, `search-terms.ts`): `strpos` on the lowered text with «ё» as «е» (texts and words alike, snippets keep the original); `to_tsvector` only for a text with a stem but not the word; a stem of up to three letters is matched as the beginning of a word instead, or the 3 s limit comes close. A chat with a word that has a digit, as written, ranks first.
- **Stored outputs** (`types.ts`) keep the text of other chats in this chat's messages. Deleting a chat takes it out again (`forget-deleted-chat.ts`, from `deleteChatRows`; deleting all chats leaves nothing to clean), and saving an answer checks its sources under a row lock (`lock-source-chats.ts`). A new way to delete one chat, or to store an answer, goes through them.
- **Cache**: the tools are in the set of every text turn with the flag on, also when the user switched the search off (then they refuse). No `toModelOutput`: the stored output replays as it was sent.
- **Privacy**: such a turn records no telemetry texts, and once past chats were read only addresses the user typed are fetched (`hasPastChatData`, `lib/ai/outbound-url-policy.ts`).
- The user's switch is `Memory.is_chat_search_enabled` of the account row (`server/modules/memory/chat-search-setting.ts`); it does not touch anything remembered. Unreadable at a turn counts as off.
- Never log a query, a title or a text.
