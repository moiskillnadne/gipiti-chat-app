import "server-only";

import { db } from "@/server/db/connection";
import { integrationRequest } from "@/server/db/schema";

/** Stores the request once: the same name again, in any case, adds nothing. */
export const addIntegrationRequest = async (
  userId: string,
  serviceName: string
): Promise<void> => {
  // No target: the unique index is on an expression, `lower(service_name)`.
  await db
    .insert(integrationRequest)
    .values({ userId, serviceName })
    .onConflictDoNothing();
};
