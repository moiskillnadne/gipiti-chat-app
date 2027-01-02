/** SQL pieces for reading stored message parts inside the database. */
import { type SQL, type SQLWrapper, sql } from "drizzle-orm";

/**
 * Escapes that `json` stores but its operators fail on: `\u0000` and a lone
 * half of a surrogate pair (`JSON.stringify` writes only lone ones as `\u`).
 * After an even number of backslashes only, so that a written-out "\\u0000"
 * stays text.
 */
const UNREADABLE_ESCAPE_PATTERN = String.raw`(?<!\\)((?:\\\\)*)\\u(0000|[dD][89a-fA-F][0-9a-fA-F]{2})`;

/**
 * The parts of a message as `json` that every operator can read. One message
 * with such an escape must not break the search over all of a user's chats.
 */
export const readableParts = (parts: SQLWrapper): SQL =>
  sql`CASE WHEN strpos(${parts}::text, ${String.raw`\u`}) > 0 THEN regexp_replace(${parts}::text, ${UNREADABLE_ESCAPE_PATTERN}, ${String.raw`\1`}, 'g')::json ELSE ${parts} END`;

/**
 * The text and the file names of one message, as rows `(body, position,
 * is_file)`. Reasoning, tool calls and data parts are never read.
 */
export const textPiecesOfParts = (parts: SQLWrapper): SQL => sql`
  SELECT
    CASE WHEN item.part->>'type' = 'text'
      THEN item.part->>'text'
      ELSE coalesce(item.part->>'filename', item.part->>'name')
    END AS body,
    item.position,
    item.part->>'type' = 'file' AS is_file
  FROM json_array_elements(${readableParts(parts)})
    WITH ORDINALITY AS item(part, position)
  WHERE item.part->>'type' IN ('text', 'file')`;

/** An ISO 8601 text of a UTC timestamp without time zone. */
export const toIsoUtc = (value: SQLWrapper): SQL =>
  sql`to_char(${value}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
