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

/** Around a short stem: a word that begins with it, plus at most 3 letters. */
const WORD_START = String.raw`\m`;
const SHORT_ENDING = String.raw`[[:alpha:]]{0,3}\M`;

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
 * in the name of an attached file. A word is matched as a piece of the text, for
 * codes and numbers, or as a Russian (or English) word form; «ё» and «е» are
 * one letter. Chats that hold a code of the query as written come first; of the
 * others, those with at least half as many of the words as the best one stay.
 *
 * `strpos` on a text lowered once is far cheaper than `to_tsvector`, so the
 * vector is built only for a text that holds the stem of a word and not the
 * word itself. A stem of up to three letters sits in far too many texts for
 * that («год», «кот»): its word forms are words that begin with it and are at
 * most three letters longer, and no vector is built.
 */
const matchingChats = async (
  target: ChatSearchTarget,
  terms: SearchTerm[],
  tx: DatabaseExecutor
): Promise<FoundChat[]> => {
  const words = sql.join(
    terms.map(
      ({ word, piece, isCode }, index) =>
        sql`(${index}::int, ${word}::text, ${piece}::text, ${isCode}::boolean)`
    ),
    sql`, `
  );

  const rows = await tx.execute<FoundRow>(sql`
    WITH words AS (
      SELECT word.ordinal, word.term, word.piece, word.is_code,
        plainto_tsquery('russian', word.term) AS query,
        (tsvector_to_array(to_tsvector('russian', word.term)))[1] AS lexeme
      FROM (VALUES ${words}) AS word(ordinal, term, piece, is_code)
    ),
    searched AS (
      -- Words like "the" or "что" are skipped, unless there is nothing else.
      SELECT words.*,
        -- A stem may differ from its word in the last letter.
        left(words.lexeme, greatest(3, length(words.lexeme) - 1)) AS stem,
        -- Only letters, so nothing in it means anything to the regex.
        CASE WHEN words.lexeme ~ '^[[:alpha:]]{1,3}$'
          THEN ${WORD_START}::text || words.lexeme || ${SHORT_ENDING}::text
        END AS short_form
      FROM words
      WHERE words.lexeme IS NOT NULL
        OR NOT EXISTS (SELECT 1 FROM words AS other WHERE other.lexeme IS NOT NULL)
    ),
    readable AS (
      SELECT ${chat.id} AS id, ${chat.title} AS title
      FROM ${chat}
      WHERE ${isReadableChat(target)}
    ),
    pieces AS (
      SELECT readable.id AS chat_id, readable.title AS body,
        NULL::uuid AS message_id, NULL::bigint AS position,
        NULL::timestamp AS at, TRUE AS is_title
      FROM readable
      UNION ALL
      SELECT ${message.chatId}, piece.body, ${message.id}, piece.position,
        ${message.createdAt}, FALSE
      FROM readable
      JOIN ${message} ON ${message.chatId} = readable.id
        AND ${message.role} IN ('user', 'assistant')
      CROSS JOIN LATERAL (${textPiecesOfParts(message.parts)}) AS piece
      WHERE piece.body <> ''
    ),
    hits AS (
      SELECT indexed.chat_id, indexed.message_id, indexed.position, indexed.at,
        indexed.is_title, searched.ordinal,
        searched.is_code AND strpos(indexed.lowered, searched.piece) > 0
          AS is_code_hit,
        CASE WHEN NOT indexed.is_title THEN substr(
          indexed.body,
          greatest(1, coalesce(
            -- The word as written, else its beginning (another word form).
            nullif(strpos(indexed.lowered, searched.term), 0),
            nullif(strpos(indexed.lowered, searched.stem), 0),
            1
          ) - ${SNIPPET_LEAD_CHARS}::int),
          ${SNIPPET_CHARS}::int
        ) END AS snippet
      FROM (
        -- OFFSET 0: each text is lowered, and its vector built, only once.
        SELECT lowered.*,
          CASE WHEN EXISTS (
            SELECT 1 FROM searched
            WHERE searched.short_form IS NULL
              AND strpos(lowered.lowered, searched.stem) > 0
              AND coalesce(strpos(lowered.lowered, searched.piece), 0) = 0
          ) THEN to_tsvector(
            'russian',
            translate(left(lowered.body, ${MAX_INDEXED_CHARS}::int), 'ёЁ', 'еЕ')
          )
          END AS vector
        FROM (
          -- The same length as the body, so a position found here holds there.
          SELECT pieces.*, translate(lower(pieces.body), 'ё', 'е') AS lowered
          FROM pieces
          OFFSET 0
        ) AS lowered
        OFFSET 0
      ) AS indexed
      JOIN searched ON strpos(indexed.lowered, searched.piece) > 0
        OR CASE WHEN searched.short_form IS NULL
          THEN indexed.vector @@ searched.query
          ELSE strpos(indexed.lowered, searched.stem) > 0
            AND indexed.lowered ~ searched.short_form
        END
    ),
    counted AS (
      SELECT chat_id, count(DISTINCT ordinal) AS matched,
        count(DISTINCT ordinal) FILTER (WHERE is_code_hit) AS codes,
        bool_or(is_title) AS is_in_title
      FROM hits
      GROUP BY chat_id
    ),
    ranked AS (
      SELECT counted.chat_id, counted.codes, counted.matched,
        counted.is_in_title,
        ${lastMessageAtOf(sql`counted.chat_id`)} AS last_at
      FROM counted
      WHERE counted.codes > 0
        OR counted.matched * 2 >= (SELECT max(matched) FROM counted)
      ORDER BY codes DESC, matched DESC, is_in_title DESC,
        last_at DESC NULLS LAST, chat_id
      LIMIT ${MAX_FOUND_CHATS}
    ),
    best_pieces AS (
      SELECT hits.chat_id, min(hits.snippet) AS snippet,
        row_number() OVER (
          PARTITION BY hits.chat_id
          ORDER BY bool_or(hits.is_code_hit) DESC,
            count(DISTINCT hits.ordinal) DESC, hits.at DESC, hits.position
        ) AS place
      FROM hits
      JOIN ranked ON ranked.chat_id = hits.chat_id
      WHERE NOT hits.is_title
      GROUP BY hits.chat_id, hits.message_id, hits.position, hits.at
    )
    SELECT readable.id, readable.title,
      ${toIsoUtc(sql`ranked.last_at`)} AS last_message_at,
      (
        SELECT json_agg(best_pieces.snippet ORDER BY best_pieces.place)
        FROM best_pieces
        WHERE best_pieces.chat_id = ranked.chat_id
          AND best_pieces.place <= ${MAX_SNIPPETS_PER_CHAT}
      ) AS snippets
    FROM ranked
    JOIN readable ON readable.id = ranked.chat_id
    ORDER BY ranked.codes DESC, ranked.matched DESC, ranked.is_in_title DESC,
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
