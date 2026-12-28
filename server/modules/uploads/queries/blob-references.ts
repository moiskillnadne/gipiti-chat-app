import { and, eq, inArray, type SQL, sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import {
  chat,
  document,
  integrationAction,
  message,
  project,
  projectFile,
  upload,
} from "@/server/db/schema";

/** Who has a `Document` row for each of these URLs. */
export const getDocumentOwners = async (
  urls: string[]
): Promise<Map<string, string[]>> => {
  const rows = await db
    .select({ url: document.content, userId: document.userId })
    .from(document)
    .where(inArray(document.content, urls));
  const owners = new Map<string, string[]>();
  for (const { url, userId } of rows) {
    if (url) {
      owners.set(url, [...(owners.get(url) ?? []), userId]);
    }
  }

  return owners;
};

/**
 * Everything alive that can hold a link to a file, as one column of text.
 * With a `userId` only that user's rows; without, everybody's.
 */
const referringTexts = (userId: string | null): SQL => {
  const ownedBy = (column: SQL | typeof chat.userId): SQL =>
    userId ? sql`${column} = ${userId}` : sql`true`;

  return sql`
    SELECT ${message.parts}::text || ${message.attachments}::text AS body
      FROM ${chat} INNER JOIN ${message} ON ${message.chatId} = ${chat.id}
      WHERE ${ownedBy(chat.userId)}
    UNION ALL
    SELECT ${projectFile.blobUrl} || ' ' || ${projectFile.pathname} FROM ${projectFile}
    UNION ALL
    SELECT ${project.contextEntries}::text FROM ${project}
      WHERE ${ownedBy(sql`${project.userId}`)}
    UNION ALL
    SELECT ${integrationAction.toolArguments}::text FROM ${integrationAction}
      WHERE ${ownedBy(sql`${integrationAction.userId}`)}
  `;
};

/** The statement behind `findReferencedNeedles`, apart so a test can EXPLAIN it. */
export const buildReferencedNeedlesQuery = ({
  needles,
  userId,
}: {
  needles: string[];
  userId: string | null;
}): SQL => sql`
  SELECT DISTINCT needle.value AS needle
  FROM (${referringTexts(userId)}) AS source,
    unnest(ARRAY[${sql.join(
      needles.map((needle) => sql`${needle}`),
      sql`, `
    )}]::text[]) AS needle(value)
  WHERE strpos(source.body, needle.value) > 0
`;

/**
 * Which of these strings something alive still holds. One pass over the
 * sources for the whole list.
 */
export const findReferencedNeedles = async (input: {
  needles: string[];
  userId: string | null;
}): Promise<Set<string>> => {
  if (input.needles.length === 0) {
    return new Set();
  }
  const rows = await db.execute<{ needle: string }>(
    buildReferencedNeedlesQuery(input)
  );

  return new Set([...rows].map(({ needle }) => needle));
};

/** The rows that only described deleted files. */
export const deleteRowsOfDeletedBlobs = async (
  {
    userId,
    urls,
    pathnames,
  }: { userId: string; urls: string[]; pathnames: string[] },
  executor: DatabaseExecutor
): Promise<void> => {
  await executor
    .delete(upload)
    .where(and(eq(upload.userId, userId), inArray(upload.pathname, pathnames)));
  await executor
    .delete(document)
    .where(and(eq(document.userId, userId), inArray(document.content, urls)));
};
