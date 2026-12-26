import { and, asc, desc, eq, gt, gte, lte } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { message } from "@/server/db/schema";
import {
  CONTEXT_ROW_LIMIT,
  PASS_MESSAGE_LIMIT,
} from "@/server/modules/memory/memory-config";
import type { TranscriptMessage } from "@/server/modules/memory/select-transcript";

export type PassMessages = {
  messages: TranscriptMessage[];
  /** New messages beyond the ones loaded wait for the next pass. */
  hasMoreRows: boolean;
};

const columns = {
  id: message.id,
  role: message.role,
  parts: message.parts,
  createdAt: message.createdAt,
};

/** A cut may not split messages of one moment: the mark could not either. */
export const cutToLimit = (rows: TranscriptMessage[]): PassMessages => {
  const next = rows[PASS_MESSAGE_LIMIT];
  if (!next) {
    return { messages: rows, hasMoreRows: false };
  }
  const whole = rows.filter(
    (row) => row.createdAt.getTime() < next.createdAt.getTime()
  );
  return {
    messages: whole.length > 0 ? whole : rows.slice(0, PASS_MESSAGE_LIMIT),
    hasMoreRows: true,
  };
};

/** The new messages of a chat, and a few before the mark for context. */
export const loadPassMessages = async ({
  chatId,
  processedThrough,
  readFrom,
}: {
  chatId: string;
  processedThrough: Date | null;
  readFrom: Date | null;
}): Promise<PassMessages> => {
  const isReadable = and(
    eq(message.chatId, chatId),
    readFrom ? gte(message.createdAt, readFrom) : undefined
  );
  const [rows, context] = await Promise.all([
    db
      .select(columns)
      .from(message)
      .where(
        and(
          isReadable,
          processedThrough ? gt(message.createdAt, processedThrough) : undefined
        )
      )
      .orderBy(asc(message.createdAt), asc(message.id))
      .limit(PASS_MESSAGE_LIMIT + 1),
    processedThrough
      ? db
          .select(columns)
          .from(message)
          .where(and(isReadable, lte(message.createdAt, processedThrough)))
          .orderBy(desc(message.createdAt), desc(message.id))
          .limit(CONTEXT_ROW_LIMIT)
      : Promise.resolve([]),
  ]);
  const { messages, hasMoreRows } = cutToLimit(rows);

  return { messages: [...context, ...messages], hasMoreRows };
};
