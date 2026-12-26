import type { IntegrationAction } from "@/server/db/schema";
import { ACTION_RUN_LIMIT_MS } from "@/server/modules/integrations/integration-config";

export type ActionState =
  | "pending"
  | "running"
  | "succeeded"
  | "failed"
  | "denied"
  | "expired"
  /** It was sent, and nobody knows how it ended: check in the service. */
  | "unknown";

/** The state to show: time alone can end a wait or cut a run off. */
export const resolveActionState = (
  { status, expiresAt, decidedAt }: IntegrationAction,
  now = new Date()
): ActionState => {
  if (status === "pending" && expiresAt <= now) {
    return "expired";
  }
  if (
    status === "running" &&
    decidedAt !== null &&
    now.getTime() - decidedAt.getTime() > ACTION_RUN_LIMIT_MS
  ) {
    return "unknown";
  }

  return status;
};
