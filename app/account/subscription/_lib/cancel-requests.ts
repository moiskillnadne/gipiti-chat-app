import { parseCancelOutcome } from "@/app/account/subscription/_lib/cancel-texts";
import type { CancelOutcome } from "@/server/modules/subscription/cancel-subscription";

/**
 * Cancel the subscription. Resolves only when the cancel went through; the
 * outcome is null when the answer does not say what happened.
 */
export const requestCancel = async (): Promise<CancelOutcome | null> => {
  const response = await fetch("/api/subscription", { method: "DELETE" });
  if (!response.ok) {
    throw new Error(`Cancel request failed with status ${response.status}`);
  }
  // The cancel went through: an unreadable body must not read as a failure.
  const body: unknown = await response.json().catch(() => null);

  return parseCancelOutcome(body);
};

/** Send the survey answer, if there is one. Best-effort: never rejects. */
export const sendCancellationFeedback = async (
  reason: string | null,
  otherText: string
): Promise<void> => {
  const additionalFeedback = otherText.trim();
  if (!reason && additionalFeedback.length === 0) {
    return;
  }

  try {
    await fetch("/api/subscription/cancellation-feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(reason ? { reason } : {}),
        ...(additionalFeedback ? { additionalFeedback } : {}),
      }),
    });
  } catch {
    // The survey never blocks the flow.
  }
};
