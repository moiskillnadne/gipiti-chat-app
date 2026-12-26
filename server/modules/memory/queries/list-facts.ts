import { asc, eq, sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { memoryFact } from "@/server/db/schema";
import type { MemoryFact } from "@/server/modules/memory/memory-fact";

/** What happened to the message a fact came from. */
export type LostSource = "gone" | "rewritten";

export type StoredFact = MemoryFact & {
  sourceMessageId: string | null;
  /** Only ever set for a `chat` fact of the chat being read. */
  lostSource: LostSource | null;
};

/*
 * "rewritten": written anew under the same id (an edit resends it), which
 * makes it newer than the fact. Facts of other chats, and of a deleted chat,
 * are not judged: they stay (plan, decision 3).
 */
const lostSourceIn = (chatId: string) => sql<LostSource | null>`CASE
  WHEN "MemoryFact"."origin" = 'chat'
    AND "MemoryFact"."source_chat_id" = ${chatId}
  THEN CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM "Message_v2"
      WHERE "Message_v2"."id" = "MemoryFact"."source_message_id"
        AND "Message_v2"."chatId" = "MemoryFact"."source_chat_id"
    ) THEN 'gone'
    WHEN NOT EXISTS (
      SELECT 1 FROM "Message_v2"
      WHERE "Message_v2"."id" = "MemoryFact"."source_message_id"
        AND "Message_v2"."chatId" = "MemoryFact"."source_chat_id"
        AND "Message_v2"."createdAt" <= "MemoryFact"."updated_at"
    ) THEN 'rewritten'
  END
END`;

/** The facts of a memory in their fixed order, as seen from one chat. */
export const listFacts = (
  memoryId: string,
  chatId: string,
  executor: DatabaseExecutor = db
): Promise<StoredFact[]> =>
  executor
    .select({
      id: memoryFact.id,
      text: memoryFact.text,
      kind: memoryFact.kind,
      origin: memoryFact.origin,
      sourceMessageId: memoryFact.sourceMessageId,
      lostSource: lostSourceIn(chatId),
    })
    .from(memoryFact)
    .where(eq(memoryFact.memoryId, memoryId))
    .orderBy(asc(memoryFact.createdAt), asc(memoryFact.id));
