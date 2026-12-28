import type { IntegrationConnection } from "@/server/db/schema";
import {
  type AccessEndCause,
  logAccessEnded,
} from "@/server/modules/integrations/failure-log";
import type { OAuthRequestError } from "@/server/modules/integrations/oauth-client";
import { markNeedsReauth } from "@/server/modules/integrations/queries/connections";
import { watchLostAccess } from "@/server/modules/integrations/watch-service-health";

/**
 * Marks the connection as needing the user again. True when this call is what
 * ended the access: only then is it logged and counted.
 */
export const endAccess = async (
  connection: IntegrationConnection,
  tokenVersion: number,
  cause: AccessEndCause,
  failure?: OAuthRequestError
): Promise<boolean> => {
  const hasEnded = await markNeedsReauth(connection.id, tokenVersion);
  if (hasEnded) {
    logAccessEnded(connection, cause, failure);
    watchLostAccess(connection.provider, connection.id, "needs_reauth");
  }

  return hasEnded;
};
