import { db } from "@/server/db/connection";

/**
 * The plan of a query when only one index of `"Transaction"` can serve it.
 *
 * Which index the planner prefers depends on statistics (row counts, the
 * distribution of `user_id`, whether autovacuum has analyzed the table), and
 * those outlive the truncate between tests, so a test that asks "which index
 * would it pick" is only as stable as the statistics. This asks something
 * that does not depend on them: can the query use `keptIndex` at all (for a
 * partial index, is its predicate implied by the query's conditions), and does
 * it then use it rather than scan the table.
 *
 * On one reserved connection, inside an explicit transaction that is always
 * rolled back (`begin()` of postgres.js commits when its callback resolves, so
 * it is not used): sequential and bitmap scans are switched off for the
 * transaction, every other index that is not the key of a constraint is
 * dropped, and the query is explained. Competing indexes of the table, each of
 * which could serve some of these queries:
 * - `transaction_user_id_idx (user_id)` and `transaction_user_created_idx
 *   (user_id, created_at)` both match `user_id = ?`, the second also the order;
 * - `transaction_user_api_created_idx (user_id, created_at) WHERE api_key_id IS
 *   NOT NULL` is the same columns over the API rows only;
 * - `transaction_api_key_created_idx (api_key_id, created_at) WHERE api_key_id
 *   IS NOT NULL` can serve a filter on `api_key_id`, and with a bitmap scan
 *   could be combined with another index (`BitmapAnd`);
 * - `transaction_type_idx`, `transaction_type_created_idx` and
 *   `transaction_reference_idx` (and the unique generation reference index)
 *   can serve `type` or reference conditions.
 * The list is read from `pg_indexes`, so a new index is dropped here too and
 * cannot compete. Nothing is committed, so the indexes are back for the next
 * test; the files of this suite run one after another
 * (`fileParallelism: false`), so the exclusive lock the drops take is harmless.
 */
export const explainWithOnlyIndex = async (
  keptIndex: string,
  queryText: string,
  params: unknown[]
): Promise<string> => {
  const connection = await db.$client.reserve();
  try {
    await connection.unsafe("BEGIN");
    try {
      await connection.unsafe("SET LOCAL enable_seqscan = off");
      await connection.unsafe("SET LOCAL enable_bitmapscan = off");
      const competitors = await connection.unsafe(
        `SELECT i.indexname FROM pg_indexes i
         WHERE i.schemaname = current_schema()
           AND i.tablename = 'Transaction'
           AND i.indexname <> $1
           AND NOT EXISTS (
             SELECT 1 FROM pg_constraint c
             JOIN pg_class index_class ON index_class.oid = c.conindid
             WHERE index_class.relname = i.indexname
           )`,
        [keptIndex]
      );
      for (const { indexname } of competitors) {
        await connection.unsafe(`DROP INDEX "${String(indexname)}"`);
      }
      const rows = await connection.unsafe(
        `EXPLAIN ${queryText}`,
        params as string[]
      );

      return rows.map((row) => String(row["QUERY PLAN"])).join("\n");
    } finally {
      await connection.unsafe("ROLLBACK");
    }
  } finally {
    connection.release();
  }
};
