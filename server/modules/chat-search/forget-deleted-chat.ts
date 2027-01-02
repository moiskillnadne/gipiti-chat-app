import { sql } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { chat, message } from "@/server/db/schema";
import { readableParts } from "@/server/modules/chat-search/message-sql";

/**
 * Takes the text of a chat out of what the user's other chats stored from it:
 * a read becomes "deleted", a search loses that chat. The model's own answers
 * stay. Run it in the transaction that deletes the chat, with the chat row
 * locked and before its messages are deleted. The rows are rewritten inside the
 * database; none is loaded.
 */
export const forgetDeletedChat = async (
  { userId, chatId }: { userId: string; chatId: string },
  tx: DatabaseExecutor
): Promise<void> => {
  // One such cleanup per user at a time: two chats that quote each other,
  // deleted at once, would otherwise wait for each other's messages.
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`chat-search-sources:${userId}`}, 0))`
  );
  const deletedId = sql`${chatId.toLowerCase()}::text`;

  await tx.execute(sql`
    UPDATE ${message}
    SET parts = (
      SELECT json_agg(
        CASE
          WHEN item.part->>'type' = 'tool-readChat'
            AND item.part->'output'->>'chatId' = ${deletedId}
          THEN jsonb_set(
            item.part::jsonb,
            '{output}',
            jsonb_build_object(
              'scope', item.part->'output'->'scope',
              'chatId', ${deletedId},
              'lastMessageAt', item.part->'output'->'lastMessageAt',
              'isDeleted', TRUE
            )
          )::json
          WHEN item.part->>'type' = 'tool-searchChats'
            AND json_typeof(item.part->'output'->'chats') = 'array'
          THEN jsonb_set(
            item.part::jsonb,
            '{output,chats}',
            (
              SELECT coalesce(jsonb_agg(found.value::jsonb ORDER BY found.position), '[]'::jsonb)
              FROM json_array_elements(item.part->'output'->'chats')
                WITH ORDINALITY AS found(value, position)
              WHERE found.value->>'id' IS DISTINCT FROM ${deletedId}
            )
          )::json
          ELSE item.part
        END
        ORDER BY item.position
      )
      FROM json_array_elements(${readableParts(message.parts)})
        WITH ORDINALITY AS item(part, position)
    )
    FROM ${chat}
    WHERE ${chat.id} = ${message.chatId}
      AND ${chat.userId} = ${userId}
      AND ${chat.id} <> ${chatId}
      AND ${message.role} = 'assistant'
      AND strpos(${message.parts}::text, ${deletedId}) > 0
      AND (
        strpos(${message.parts}::text, 'tool-readChat') > 0
        OR strpos(${message.parts}::text, 'tool-searchChats') > 0
      )`);
};
