import { sql } from "drizzle-orm";

import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";

export type ChatModelFacts = {
  hasMessages: boolean;
  /** The model of the newest assistant message that recorded one. */
  lastAssistantModelId: string | null;
};

type ChatModelFactsRow = {
  hasMessages: boolean;
  lastAssistantModelId: string | null;
};

/**
 * What the messages of a chat say about its model, in one statement: whether
 * there are any, and which model answered last. Both subqueries are served by
 * `message_v2_chat_created_idx (chatId, createdAt)`. The chat's owner is not
 * checked here; the caller reads the facts only of a chat it has found to be
 * the caller's own.
 */
export async function getChatModelFacts({
  chatId,
}: {
  chatId: string;
}): Promise<ChatModelFacts> {
  try {
    const rows = await db.execute<ChatModelFactsRow>(sql`
      SELECT
        EXISTS (
          SELECT 1 FROM "Message_v2" WHERE "chatId" = ${chatId}::uuid
        ) AS "hasMessages",
        (
          SELECT "modelId" FROM "Message_v2"
          WHERE "chatId" = ${chatId}::uuid
            AND "role" = 'assistant'
            AND "modelId" IS NOT NULL
          ORDER BY "createdAt" DESC
          LIMIT 1
        ) AS "lastAssistantModelId"
    `);

    const [row] = rows;
    return {
      hasMessages: row?.hasMessages ?? false,
      lastAssistantModelId: row?.lastAssistantModelId ?? null,
    };
  } catch (_error) {
    throw new ChatSDKError(
      "bad_request:database",
      "Failed to get the model facts of a chat"
    );
  }
}
