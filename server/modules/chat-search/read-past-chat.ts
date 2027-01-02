import { and, eq, sql } from "drizzle-orm";

import { chat, message } from "@/server/db/schema";
import { CHAT_PAGE_CHARS } from "@/server/modules/chat-search/limits";
import {
  textPiecesOfParts,
  toIsoUtc,
} from "@/server/modules/chat-search/message-sql";
import { runWithTimeout } from "@/server/modules/chat-search/run-with-timeout";
import { isReadableChat } from "@/server/modules/chat-search/scope-sql";
import type {
  ChatPage,
  ChatSearchTarget,
} from "@/server/modules/chat-search/types";

export type ReadPastChatResult =
  | { status: "ok"; page: ChatPage }
  /** Missing, another user's, behind the project wall, current or malformed. */
  | { status: "chat_not_found" }
  | { status: "page_out_of_range"; pageCount: number };

/** A larger page number is no `int`, and out of range all the same. */
const MAX_INT = 2_147_483_647;

const UUID_PATTERN =
  /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

type PageRow = {
  page: number;
  page_count: number;
  body: string | null;
  last_message_at: string | null;
};

/**
 * One page of the chat's text: what the user and the assistant wrote, and the
 * names of attached files. The database builds the whole text and gives back
 * one page of it. Pages are counted from the end, so the last one, which is the
 * default, is always full.
 */
export const readPastChat = async (
  target: ChatSearchTarget,
  { chatId, page }: { chatId: string; page?: number }
): Promise<ReadPastChatResult> => {
  if (!UUID_PATTERN.test(chatId)) {
    return { status: "chat_not_found" };
  }

  return await runWithTimeout(async (tx): Promise<ReadPastChatResult> => {
    const [found] = await tx
      .select({ id: chat.id, title: chat.title })
      .from(chat)
      .where(and(eq(chat.id, chatId), isReadableChat(target)))
      .limit(1);
    if (!found) {
      return { status: "chat_not_found" };
    }

    const requested =
      page === undefined
        ? sql`NULL::int`
        : sql`${Math.min(page, MAX_INT)}::int`;
    const [row] = await tx.execute<PageRow>(sql`
      WITH lines AS (
        SELECT ${message.id} AS id, ${message.role} AS role,
          ${message.createdAt} AS at,
          string_agg(
            CASE WHEN piece.is_file
              THEN '(attached file: ' || piece.body || ')'
              ELSE piece.body
            END,
            E'\n' ORDER BY piece.position
          ) AS body
        FROM ${message}
        CROSS JOIN LATERAL (${textPiecesOfParts(message.parts)}) AS piece
        WHERE ${message.chatId} = ${found.id}
          AND ${message.role} IN ('user', 'assistant')
          AND btrim(piece.body) <> ''
        GROUP BY ${message.id}
      ),
      transcript AS (
        SELECT coalesce(string_agg(
          '[' || CASE lines.role WHEN 'user' THEN 'User' ELSE 'Assistant' END
            || ', '
            || to_char(lines.at AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD')
            || E']\n' || lines.body,
          E'\n\n'
          ORDER BY lines.at, CASE lines.role WHEN 'user' THEN 0 ELSE 1 END, lines.id
        ), '') AS body,
        max(lines.at) AS last_at
        FROM lines
      ),
      sized AS (
        SELECT transcript.body, transcript.last_at,
          length(transcript.body) AS total,
          greatest(1, ceil(length(transcript.body)::numeric / ${CHAT_PAGE_CHARS}::int))::int AS page_count
        FROM transcript
      ),
      asked AS (
        SELECT sized.*, coalesce(${requested}, sized.page_count) AS page
        FROM sized
      )
      SELECT asked.page, asked.page_count,
        ${toIsoUtc(sql`asked.last_at`)} AS last_message_at,
        CASE WHEN asked.page <= asked.page_count THEN substr(
          asked.body,
          greatest(1, asked.total - (asked.page_count - asked.page + 1) * ${CHAT_PAGE_CHARS}::int + 1),
          CASE WHEN asked.page = 1
            THEN asked.total - (asked.page_count - 1) * ${CHAT_PAGE_CHARS}::int
            ELSE ${CHAT_PAGE_CHARS}::int
          END
        ) END AS body
      FROM asked`);

    if (row.body === null) {
      return { status: "page_out_of_range", pageCount: row.page_count };
    }

    return {
      status: "ok",
      page: {
        chatId: found.id,
        title: found.title,
        lastMessageAt: row.last_message_at,
        page: row.page,
        pageCount: row.page_count,
        text: row.body,
      },
    };
  });
};
