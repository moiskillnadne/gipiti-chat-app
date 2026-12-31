import type { IntegrationConnection } from "@/server/db/schema";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { revokeAccess } from "@/server/modules/integrations/disconnect-integration";

/** For all the services together. */
export const REVOKE_DEADLINE_MS = 10_000;

/**
 * Ends the app's access at the services of a deleted account, with the
 * credentials read before the rows went. Never throws and never takes longer
 * than the deadline; a failure is logged.
 */
export const revokeIntegrations = async (
  userId: string,
  connections: IntegrationConnection[]
): Promise<void> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("deadline")), REVOKE_DEADLINE_MS);
  });

  try {
    // `revokeAccess` logs its own failures.
    await Promise.race([Promise.all(connections.map(revokeAccess)), deadline]);
  } catch (error) {
    console.error("[account-deletion] integrations not revoked", {
      userId,
      ...describeErrorSafely(error),
    });
  } finally {
    clearTimeout(timer);
  }
};
