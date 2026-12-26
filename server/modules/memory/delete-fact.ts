import { and, eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { memoryFact } from "@/server/db/schema";
import { findMemoryOfFact } from "@/server/modules/memory/queries/user-facts";
import {
  lockFactWritesOfUser,
  lockScopes,
  markMemoriesEdited,
} from "@/server/modules/memory/queries/user-writes";

export type DeleteFactResult =
  | { status: "deleted" }
  /** Unknown, another user's or already deleted. */
  | { status: "fact_not_found" };

export const deleteFact = ({
  userId,
  factId,
}: {
  userId: string;
  factId: string;
}): Promise<DeleteFactResult> =>
  db.transaction(async (tx): Promise<DeleteFactResult> => {
    await lockFactWritesOfUser(userId, tx);
    const source = await findMemoryOfFact({ userId, factId }, tx);
    if (
      !(
        source &&
        (await lockScopes([{ userId, projectId: source.projectId }], tx))
      )
    ) {
      return { status: "fact_not_found" };
    }
    const deleted = await tx
      .delete(memoryFact)
      .where(
        and(eq(memoryFact.id, factId), eq(memoryFact.memoryId, source.memoryId))
      )
      .returning({ id: memoryFact.id });
    if (deleted.length === 0) {
      return { status: "fact_not_found" };
    }
    await markMemoriesEdited([source.memoryId], tx);

    return { status: "deleted" };
  });
