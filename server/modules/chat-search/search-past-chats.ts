import { type SQL, sql } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { chat, message } from "@/server/db/schema";
import {
  MAX_FOUND_CHATS,
  MAX_INDEXED_CHARS,
  MAX_SNIPPETS_PER_CHAT,
  SNIPPET_CHARS,
  SNIPPET_LEAD_CHARS,
} from "@/server/modules/chat-search/limits";
import {
  textPiecesOfParts,
  toIsoUtc,
} from "@/server/modules/chat-search/message-sql";
import { runWithTimeout } from "@/server/modules/chat-search/run-with-timeout";
import { isReadableChat } from "@/server/modules/chat-search/scope-sql";
import {
  type SearchTerm,
  toSearchTerms,
} from "@/server/modules/chat-search/search-terms";
import type {
  ChatSearchTarget,
  FoundChat,
} from "@/server/modules/chat-search/types";

type FoundRow = {
  id: string;
  title: string;
  last_message_at: string | null;
  snippets: string[] | null;
};

const toFoundChat = (row: FoundRow): FoundChat => ({
  id: row.id,
  title: row.title,
  lastMessageAt: row.last_message_at,
  snippets: row.snippets ?? [],
});

const lastMessageAtOf = (chatId: SQL): SQL =>
  sql`(SELECT max(${message.createdAt}) FROM ${message} WHERE ${message.chatId} = ${chatId})`;

/** The latest chats, with the ends of their last messages. */
const latestChats = async (
  target: ChatSearchTarget,
  tx: DatabaseExecutor
): Promise<FoundChat[]> => {
  const rows = await tx.execute<FoundRow>(sql`
    WITH latest AS (
      SELECT ${chat.id} AS id, ${chat.title} AS title,
        ${lastMessageAtOf(sql`${chat.id}`)} AS last_at
      FROM ${chat}
      WHERE ${isReadableChat(target)}
      ORDER BY last_at DESC NULLS LAST, ${chat.id}
      LIMIT ${MAX_FOUND_CHATS}
    )
    SELECT latest.id, latest.title, ${toIsoUtc(sql`latest.last_at`)} AS last_message_at,
      (
        SELECT json_agg(tail.snippet ORDER BY tail.at, tail.position)
        FROM (
          SELECT left(piece.body, ${SNIPPET_CHARS}::int) AS snippet,
            ${message.createdAt} AS at, piece.position
          FROM ${message}
          CROSS JOIN LATERAL (${textPiecesOfParts(message.parts)}) AS piece
          WHERE ${message.chatId} = latest.id
            AND ${message.role} IN ('user', 'assistant')
            AND NOT piece.is_file AND btrim(piece.body) <> ''
          ORDER BY ${message.createdAt} DESC, piece.position DESC
          LIMIT ${MAX_SNIPPETS_PER_CHAT}
        ) AS tail
      ) AS snippets
    FROM latest
    WHERE latest.last_at IS NOT NULL
    ORDER BY latest.last_at DESC, latest.id`);

  return rows.map(toFoundChat);
};

/**
 * Chats that hold words of the query in the title, in the text of a message or
 * in the name of an attached file. A word is matched as a Russian (or English)
 * word form, or as a piece of the text, for codes and numbers. A chat with at
 * least half as many of the words as the best one is kept.
 */
const matchingChats = async (
  target: ChatSearchTarget,
  terms: SearchTerm[],
  tx: DatabaseExecutor
): Promise<FoundChat[]> => {
  const words = sql.join(
    terms.map(
      ({ word, pattern }, index) =>
        sql`(${index}::int, ${word}::text, ${pattern}::text)`
    ),
    sql`, `
  );

  const rows = await tx.execute<FoundRow>(sql`
    WITH words AS (
      SELECT word.ordinal, word.term, word.pattern,
        plainto_tsquery('russian', word.term) AS query
      FROM (VALUES ${words}) AS word(ordinal, term, pattern)
    ),
    searched AS (
      -- Words like "the" or "что" are skipped, unless there is nothing else.
      SELECT * FROM words
      WHERE numnode(words.query) > 0
        OR NOT EXISTS (SELECT 1 FROM words AS other WHERE numnode(other.query) > 0)
    ),
    readable AS (
      SELECT ${chat.id} AS id, ${chat.title} AS title
      FROM ${chat}
      WHERE ${isReadableChat(target)}
    ),
    pieces AS (
      SELECT readable.id AS chat_id, readable.title AS body,
        NULL::timestamp AS at, TRUE AS is_title
      FROM readable
      UNION ALL
      SELECT ${message.chatId}, piece.body, ${message.createdAt}, FALSE
      FROM readable
      JOIN ${message} ON ${message.chatId} = readable.id
        AND ${message.role} IN ('user', 'assistant')
      CROSS JOIN LATERAL (${textPiecesOfParts(message.parts)}) AS piece
      WHERE piece.body <> ''
    ),
    hits AS (
      SELECT indexed.chat_id, indexed.body, indexed.at, indexed.is_title,
        searched.ordinal, searched.term
      FROM (
        -- OFFSET 0: the vector of a text is built once, not once per word.
        SELECT pieces.*,
          to_tsvector('russian', left(pieces.body, ${MAX_INDEXED_CHARS}::int)) AS vector
        FROM pieces
        OFFSET 0
      ) AS indexed
      JOIN searched ON indexed.vector @@ searched.query
        OR indexed.body ILIKE searched.pattern
    ),
    counted AS (
      SELECT chat_id, count(DISTINCT ordinal) AS matched,
        bool_or(is_title) AS is_in_title
      FROM hits
      GROUP BY chat_id
    ),
    ranked AS (
      SELECT counted.chat_id, counted.matched, counted.is_in_title,
        ${lastMessageAtOf(sql`counted.chat_id`)} AS last_at
      FROM counted
      WHERE counted.matched * 2 >= (SELECT max(matched) FROM counted)
      ORDER BY matched DESC, is_in_title DESC, last_at DESC NULLS LAST, chat_id
      LIMIT ${MAX_FOUND_CHATS}
    ),
    best_pieces AS (
      SELECT hits.chat_id, hits.body, hits.at,
        min(hits.term) AS term,
        row_number() OVER (
          PARTITION BY hits.chat_id
          ORDER BY count(DISTINCT hits.ordinal) DESC, hits.at DESC, hits.body
        ) AS place
      FROM hits
      JOIN ranked ON ranked.chat_id = hits.chat_id
      WHERE NOT hits.is_title
      GROUP BY hits.chat_id, hits.body, hits.at
    )
    SELECT readable.id, readable.title,
      ${toIsoUtc(sql`ranked.last_at`)} AS last_message_at,
      (
        SELECT json_agg(
          substr(
            best_pieces.body,
            greatest(1, coalesce(
              -- The word as written, else its beginning (another word form).
              nullif(strpos(lower(best_pieces.body), best_pieces.term), 0),
              nullif(strpos(
                lower(best_pieces.body),
                left(best_pieces.term, greatest(4, length(best_pieces.term) - 3))
              ), 0),
              1
            ) - ${SNIPPET_LEAD_CHARS}::int),
            ${SNIPPET_CHARS}::int
          )
          ORDER BY best_pieces.place
        )
        FROM best_pieces
        WHERE best_pieces.chat_id = ranked.chat_id
          AND best_pieces.place <= ${MAX_SNIPPETS_PER_CHAT}
      ) AS snippets
    FROM ranked
    JOIN readable ON readable.id = ranked.chat_id
    ORDER BY ranked.matched DESC, ranked.is_in_title DESC,
      ranked.last_at DESC NULLS LAST, ranked.chat_id`);

  return rows.map(toFoundChat);
};

/**
 * Up to eight past chats for a query, best first; with an empty query the
 * latest ones. Throws when the database fails or the search takes too long.
 */
export const searchPastChats = async (
  target: ChatSearchTarget,
  query: string
): Promise<FoundChat[]> => {
  const terms = toSearchTerms(query);

  return await runWithTimeout((tx) =>
    terms.length === 0
      ? latestChats(target, tx)
      : matchingChats(target, terms, tx)
  );
};
