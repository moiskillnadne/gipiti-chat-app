import { type SQL, sql } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { chat, message } from "@/server/db/schema";
import {
  MAX_FOUND_CHATS,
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

const WORD_START = String.raw`\m`;
const NOT_AFTER_WORD = "(?<![[:alnum:]])";
const NOT_BEFORE_WORD = "(?![[:alnum:]])";

const TITLE_BONUS = 0.1;

/** Stems this long that differ by one letter are one word («ресторан»). */
const MIN_LONG_STEM = 5;

/**
 * Stems of words that speak of a talk, not of what was talked about:
 * «обсуждали», «обсудили», «говорили», «разговаривали», «разговор», «беседа»,
 * «чат», «переписка», «помнишь», «напомни», «вспомни», «прошлый», «раньше»,
 * «решили», «найди», «вчера», «недавно», «давно», «покажи», «поищи»,
 * «посмотри», «подскажи», «пожалуйста», «спрашивал», «по поводу», «насчёт»,
 * «касательно», «делать», «нужно», «называть», «придумывать».
 */
const TALK_LEXEMES = [
  "обсужда",
  "обсуд",
  "говор",
  "разговарива",
  "разговор",
  "бесед",
  "чат",
  "переписк",
  "помн",
  "напомн",
  "вспомн",
  "прошл",
  "раньш",
  "реш",
  "найд",
  "вчер",
  "недавн",
  "давн",
  "покаж",
  "поищ",
  "посмотр",
  "подскаж",
  "пожалуйст",
  "спрашива",
  "повод",
  "насчет",
  "касательн",
  "дела",
  "нужн",
  "нуж",
  "называ",
  "придумыва",
];

/** Lower case with «ё» as «е»; as long as the text, so positions hold. */
const foldedText = (text: SQL): SQL => sql`translate(lower(${text}), 'ё', 'е')`;

/** «списо»к and «списк»а: the stem without the vowel that comes and goes. */
const withoutFleetingVowel = (lexeme: SQL): SQL =>
  sql`regexp_replace(${lexeme}, '[ое]([^аеиоуыэюя])$', ${String.raw`\1`})`;

/** Whether a word of a text (`begun`, its stem `told`) is the one searched. */
const isSameWord = sql`told.lexeme IN (searched.lexeme, searched.term, searched.base)
  OR begun.word = searched.lexeme
  OR ${withoutFleetingVowel(sql`told.lexeme`)} = searched.lexeme
  OR (
    least(length(told.lexeme), length(searched.lexeme)) >= ${MIN_LONG_STEM}::int
    AND abs(length(told.lexeme) - length(searched.lexeme)) = 1
    AND (
      starts_with(told.lexeme, searched.lexeme)
      OR starts_with(searched.lexeme, told.lexeme)
    )
  )`;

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
 * in the name of an attached file; «ё» and «е» are one letter.
 *
 * A text holds a word when it matches the word as written (`search-terms.ts`),
 * or when the stemmer ties one of its words to it: the two have one stem, or
 * the stem of one is the other word («кредит», «кредита»), or their stems
 * differ by a fleeting vowel («список», «списка») or by one letter of a long
 * stem. Only words that begin like the query word are given to the stemmer,
 * and only for a stem of three letters or more: a shorter one says too little.
 * A shared beginning alone is never a match («деньги» is not «день»).
 *
 * A word weighs the more, the fewer of the readable chats hold it, so a rare
 * code or name counts for more than a year or a common word. A chat's score is
 * the sum over the words it holds, a little more for one in its title. Words
 * that say nothing of the topic (dropped by the stemmer, or used to speak of a
 * talk) are summed apart and only order chats the topic words leave equal.
 * Nothing is cut off but by the limit of chats.
 */
const matchingChats = async (
  target: ChatSearchTarget,
  terms: SearchTerm[],
  tx: DatabaseExecutor
): Promise<FoundChat[]> => {
  const words = sql.join(
    terms.map(
      ({ word, needle, pattern, isLetters }, index) =>
        sql`(${index}::int, ${word}::text, ${needle}::text, ${pattern}::text, ${isLetters}::boolean)`
    ),
    sql`, `
  );

  const rows = await tx.execute<FoundRow>(sql`
    WITH words AS (
      SELECT word.ordinal, word.term, word.needle, word.pattern, word.is_letters,
        (tsvector_to_array(to_tsvector('russian', word.term)))[1] AS lexeme
      FROM (VALUES ${words}) AS word(ordinal, term, needle, pattern, is_letters)
    ),
    searched AS (
      SELECT words.*,
        -- What the words to be judged begin with: short of a fleeting vowel
        -- and of a letter more.
        CASE WHEN words.is_letters AND length(words.lexeme) >= 3
          THEN left(words.lexeme, greatest(3, length(words.lexeme) - 2))
        END AS stem,
        ${withoutFleetingVowel(sql`words.lexeme`)} AS base,
        -- The stemmer drops words like "the" or "что".
        words.lexeme IS NULL
          OR words.lexeme = ANY(
            string_to_array(${TALK_LEXEMES.join(" ")}, ' ')
          ) AS is_filler
      FROM words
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
        indexed.is_title, searched.ordinal, found.pattern
      FROM (
        -- OFFSET 0: each text is lowered only once.
        SELECT pieces.*, ${foldedText(sql`pieces.body`)} AS lowered
        FROM pieces
        OFFSET 0
      ) AS indexed
      CROSS JOIN searched
      CROSS JOIN LATERAL (
        -- The regex of what was found in this text, null for nothing.
        SELECT CASE
          WHEN strpos(indexed.lowered, searched.needle) > 0
            AND indexed.lowered ~ searched.pattern
          THEN searched.pattern
          WHEN strpos(indexed.lowered, searched.stem) > 0
          THEN (
            SELECT ${NOT_AFTER_WORD}::text || begun.word || ${NOT_BEFORE_WORD}::text
            FROM (
              SELECT DISTINCT matched[1] AS word
              FROM regexp_matches(
                indexed.lowered,
                ${WORD_START}::text || searched.stem || '[[:alpha:]]*',
                'g'
              ) AS matched
            ) AS begun
            CROSS JOIN LATERAL (
              SELECT (tsvector_to_array(to_tsvector('russian', begun.word)))[1]
                AS lexeme
              OFFSET 0
            ) AS told
            WHERE ${isSameWord}
            LIMIT 1
          )
        END AS pattern
        OFFSET 0
      ) AS found
      WHERE found.pattern IS NOT NULL
    ),
    weights AS (
      SELECT searched.ordinal, searched.is_filler,
        -- Squared, as in classic text search: one rare word must outweigh
        -- a couple of fairly common ones.
        power(ln(
          1 + (SELECT count(*) FROM readable)::float8 / count(DISTINCT hits.chat_id)
        ), 2) AS weight
      FROM hits
      JOIN searched ON searched.ordinal = hits.ordinal
      GROUP BY searched.ordinal, searched.is_filler
    ),
    held AS (
      SELECT chat_id, ordinal, bool_or(is_title) AS is_in_title
      FROM hits
      GROUP BY chat_id, ordinal
    ),
    scored AS (
      SELECT held.chat_id,
        coalesce(sum(weights.weight * CASE WHEN held.is_in_title
          THEN 1 + ${TITLE_BONUS}::float8 ELSE 1 END)
          FILTER (WHERE NOT weights.is_filler), 0) AS score,
        coalesce(sum(weights.weight)
          FILTER (WHERE weights.is_filler), 0) AS filler_score
      FROM held
      JOIN weights ON weights.ordinal = held.ordinal
      GROUP BY held.chat_id
    ),
    ranked AS (
      SELECT scored.chat_id, scored.score, scored.filler_score,
        ${lastMessageAtOf(sql`scored.chat_id`)} AS last_at
      FROM scored
      ORDER BY score DESC, filler_score DESC, last_at DESC NULLS LAST, chat_id
      LIMIT ${MAX_FOUND_CHATS}
    ),
    best_pieces AS (
      SELECT hits.chat_id, hits.message_id, hits.position,
        -- Of the rarest topic word in the text, which the snippet shows.
        (array_agg(hits.pattern
          ORDER BY weights.is_filler, weights.weight DESC, hits.ordinal))[1]
          AS pattern,
        row_number() OVER (
          PARTITION BY hits.chat_id
          ORDER BY
            coalesce(sum(weights.weight) FILTER (WHERE NOT weights.is_filler), 0) DESC,
            sum(weights.weight) DESC, hits.at DESC, hits.position
        ) AS place
      FROM hits
      JOIN ranked ON ranked.chat_id = hits.chat_id
      JOIN weights ON weights.ordinal = hits.ordinal
      WHERE NOT hits.is_title
      GROUP BY hits.chat_id, hits.message_id, hits.position, hits.at
    )
    SELECT readable.id, readable.title,
      ${toIsoUtc(sql`ranked.last_at`)} AS last_message_at,
      (
        SELECT json_agg(
          substr(
            piece.body,
            greatest(1, coalesce(nullif(strpos(
              regexp_replace(${foldedText(sql`piece.body`)}, best_pieces.pattern, chr(1)),
              chr(1)
            ), 0), 1) - ${SNIPPET_LEAD_CHARS}::int),
            ${SNIPPET_CHARS}::int
          )
          ORDER BY best_pieces.place
        )
        FROM best_pieces
        JOIN ${message} ON ${message.id} = best_pieces.message_id
        CROSS JOIN LATERAL (${textPiecesOfParts(message.parts)}) AS piece
        WHERE best_pieces.chat_id = ranked.chat_id
          AND best_pieces.place <= ${MAX_SNIPPETS_PER_CHAT}
          AND piece.position = best_pieces.position
      ) AS snippets
    FROM ranked
    JOIN readable ON readable.id = ranked.chat_id
    ORDER BY ranked.score DESC, ranked.filler_score DESC,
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
