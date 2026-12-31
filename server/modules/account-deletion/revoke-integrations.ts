import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { disconnectIntegration } from "@/server/modules/integrations/disconnect-integration";
import { listConnectionsOfUser } from "@/server/modules/integrations/queries/connections";

/** For all the services together; what is left is deleted unrevoked. */
export const REVOKE_DEADLINE_MS = 10_000;

/** One after another: Google's access ends with its last connection. */
const disconnectAll = async (userId: string): Promise<void> => {
  for (const { provider } of await listConnectionsOfUser(userId)) {
    await disconnectIntegration(userId, provider);
  }
};

/**
 * Ends the app's access at the connected services. Never throws and never
 * takes longer than the deadline: a service that is down must not keep a
 * person's account alive.
 */
export const revokeIntegrations = async (userId: string): Promise<void> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("deadline")), REVOKE_DEADLINE_MS);
  });

  try {
    await Promise.race([disconnectAll(userId), deadline]);
  } catch (error) {
    console.error("[account-deletion] integrations not revoked", {
      userId,
      ...describeErrorSafely(error),
    });
  } finally {
    clearTimeout(timer);
  }
};
