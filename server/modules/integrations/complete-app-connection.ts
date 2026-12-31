import {
  attemptKindOf,
  openAppReturn,
} from "@/server/modules/integrations/app-return";
import type { IntegrationProviderId } from "@/server/modules/integrations/catalog";
import {
  type FinishConnectionFailure,
  finishConnection,
  logFailure,
} from "@/server/modules/integrations/finish-connection";
import { hashState } from "@/server/modules/integrations/oauth-client";
import { isOAuthStateExpired } from "@/server/modules/integrations/queries/oauth-states";

export type AppConnectionFailure =
  | Exclude<FinishConnectionFailure, "expired">
  /** The 10 minutes of the attempt are over. */
  | "expired"
  /**
   * Used already, started by another account, a website's attempt or not a
   * value of ours: one answer, so that nothing is told about other accounts.
   */
  | "invalid_return";

export type CompleteAppConnectionResult =
  | { kind: "connected"; provider: IntegrationProviderId }
  | { kind: "failed"; reason: AppConnectionFailure };

/**
 * The app hands in what its browser was returned with. `userId` is the user of
 * the access token, who must be the one that started.
 */
export const completeAppConnection = async (
  userId: string,
  sealedReturn: string,
  enabledProviders: ReadonlySet<IntegrationProviderId>
): Promise<CompleteAppConnectionResult> => {
  const params = openAppReturn(sealedReturn);
  if (!params) {
    logFailure("warn", {
      provider: null,
      reason: "expired",
      cause: "unreadable_return",
    });

    return { kind: "failed", reason: "invalid_return" };
  }
  const result = await finishConnection(
    userId,
    params,
    enabledProviders,
    "app"
  );
  if (result.kind === "connected") {
    return result;
  }
  if (result.reason !== "expired") {
    return { kind: "failed", reason: result.reason };
  }
  // No provider: no attempt was taken. Ours may still be there, timed out.
  const isTimedOut =
    result.provider === null &&
    params.state !== null &&
    attemptKindOf(params.state) === "app" &&
    (await isOAuthStateExpired(hashState(params.state), userId));

  return { kind: "failed", reason: isTimedOut ? "expired" : "invalid_return" };
};
