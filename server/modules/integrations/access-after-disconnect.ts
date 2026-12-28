import {
  getIntegrationProvider,
  type IntegrationProviderId,
} from "@/server/modules/integrations/catalog";

/**
 * What becomes of the access at the service once we delete our copy of the
 * tokens: it ends, it stays for the user to revoke there, or it ends when the
 * other service of the same vendor is disconnected too.
 */
export type AccessAfterDisconnect =
  | "ended"
  | "kept"
  | "kept_until_other_disconnected";

/**
 * Google ends the access of the whole app when one of its tokens is revoked,
 * so while the other Google service stays connected nothing is revoked. Both
 * the disconnect and what the user is told before it follow this.
 */
export const readAccessAfterDisconnect = (
  providerId: IntegrationProviderId,
  connectedProviderIds: readonly IntegrationProviderId[]
): AccessAfterDisconnect => {
  const { auth } = getIntegrationProvider(providerId);
  switch (auth.kind) {
    case "google": {
      const isOtherConnected = connectedProviderIds.some(
        (otherId) =>
          otherId !== providerId &&
          getIntegrationProvider(otherId).auth.kind === "google"
      );

      return isOtherConnected ? "kept_until_other_disconnected" : "ended";
    }
    case "discovered":
      return auth.hasRevocation ? "ended" : "kept";
    case "token":
      return "kept";
    default: {
      const unhandled: never = auth;
      throw new Error(`Unhandled auth: ${JSON.stringify(unhandled)}`);
    }
  }
};
