import { sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { SEARCH_STATEMENT_TIMEOUT_MS } from "@/server/modules/chat-search/limits";

/** Runs reads in one transaction whose statements may not run for long. */
export const runWithTimeout = async <Result>(
  read: (tx: DatabaseExecutor) => Promise<Result>
): Promise<Result> =>
  await db.transaction(async (tx) => {
    // `SET` takes no parameters; the value is our constant.
    await tx.execute(
      sql.raw(`SET LOCAL statement_timeout = ${SEARCH_STATEMENT_TIMEOUT_MS}`)
    );

    return await read(tx);
  });
