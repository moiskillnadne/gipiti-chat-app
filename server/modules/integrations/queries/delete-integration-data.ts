import { eq } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import {
  integrationAction,
  integrationConnection,
  integrationOAuthState,
  integrationRequest,
} from "@/server/db/schema";

/** Every row of the account's connected services. */
export const deleteIntegrationData = async (
  userId: string,
  executor: DatabaseExecutor
): Promise<void> => {
  await executor
    .delete(integrationAction)
    .where(eq(integrationAction.userId, userId));
  await executor
    .delete(integrationConnection)
    .where(eq(integrationConnection.userId, userId));
  await executor
    .delete(integrationOAuthState)
    .where(eq(integrationOAuthState.userId, userId));
  await executor
    .delete(integrationRequest)
    .where(eq(integrationRequest.userId, userId));
};
