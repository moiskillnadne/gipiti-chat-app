import { and, eq, inArray, type SQL, sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import {
  chat,
  document,
  integrationAction,
  memory,
  memoryFact,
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
 * THE list of places that keep a file alive, each as `key` (a uuid, for
 * paging) and `body` (text that may hold a link). The cron and the orphan
 * script both read it: a new table or column with blob URLs is added here.
 * With a `userId` only that user's rows; `ProjectFile` is always everybody's.
 * `Document` and `Upload` rows are not listed: they only describe a file.
 */
export const buildReferenceSources = (userId: string | null): SQL[] => {
  const ownedBy = (column: unknown): SQL =>
    userId ? sql`${column} = ${userId}` : sql`true`;

  return [
    sql`SELECT ${message.id} AS key,
        ${message.parts}::text || ${message.attachments}::text AS body
      FROM ${chat} INNER JOIN ${message} ON ${message.chatId} = ${chat.id}
      WHERE ${ownedBy(chat.userId)}`,
    sql`SELECT ${projectFile.id} AS key, ${projectFile.blobUrl} AS body
      FROM ${projectFile}`,
    sql`SELECT ${project.id} AS key,
        concat_ws(' ', ${project.contextEntries}::text, ${project.description}) AS body
      FROM ${project} WHERE ${ownedBy(project.userId)}`,
    sql`SELECT ${integrationAction.id} AS key,
        concat_ws(' ', ${integrationAction.toolArguments}::text,
          ${integrationAction.resultSummary},
          ${integrationAction.targetLabels}::text,
          ${integrationAction.servicePrompt}::text) AS body
      FROM ${integrationAction} WHERE ${ownedBy(integrationAction.userId)}`,
    sql`SELECT ${memoryFact.id} AS key, ${memoryFact.text}::text AS body
      FROM ${memory}
      INNER JOIN ${memoryFact} ON ${memoryFact.memoryId} = ${memory.id}
      WHERE ${ownedBy(memory.userId)}`,
  ];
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
  FROM (${sql.join(buildReferenceSources(userId), sql` UNION ALL `)}) AS source,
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
