import { eq } from "drizzle-orm";
import {
  VALID_REASON_CODES,
  validateReasonCodes,
} from "@/lib/subscription/cancellation-reasons";
import { db } from "@/server/db/connection";
import { subscription, type UserSubscription } from "@/server/db/schema";
import { auth } from "@/server/modules/auth/next-auth";
import {
  type CancelSubscriptionResult,
  cancelSubscription,
} from "@/server/modules/subscription/cancel-subscription";
import { saveCancellationFeedback } from "@/server/modules/subscription/queries/save-cancellation-feedback";

type CancellationFeedback = {
  reasons: string[];
  additionalFeedback?: string;
};

type CancelRequestBody = {
  feedback?: CancellationFeedback;
};

/** Same error code as `subscription/resume` returns for a provider failure. */
const PAYMENT_PROVIDER_ERROR = "payment_provider_error";

type CancelFailureKind = Exclude<CancelSubscriptionResult["kind"], "cancelled">;

const CANCEL_FAILURES: Record<
  CancelFailureKind,
  { status: number; error: string }
> = {
  not_found: { status: 404, error: "No active subscription found" },
  provider_refused: {
    status: 502,
    error: "CloudPayments cancellation failed",
  },
  provider_not_confirmed: {
    status: 502,
    error: "CloudPayments did not confirm cancellation",
  },
  provider_error: { status: 502, error: PAYMENT_PROVIDER_ERROR },
  failed: { status: 500, error: "Failed to cancel subscription" },
};

// There is deliberately no POST handler here. A subscription becomes active only
// through the CloudPayments `pay` webhook, after a payment (GIPITI-119).

/**
 * Calculate the number of days since a given date
 */
function calculateDaysSince(startDate: Date): number {
  const now = new Date();
  const diffTime = Math.abs(now.getTime() - startDate.getTime());
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

/** Save the feedback of a cancellation; a failure here never fails the cancel. */
async function saveFeedback(
  userId: string,
  cancelled: UserSubscription,
  feedback: CancellationFeedback
): Promise<void> {
  try {
    // Resolve catalog metadata (code + billing period) for feedback context.
    const [catalogEntry] = await db
      .select({
        code: subscription.code,
        billingPeriod: subscription.billingPeriod,
      })
      .from(subscription)
      .where(eq(subscription.id, cancelled.subscriptionId))
      .limit(1);

    await saveCancellationFeedback({
      userId,
      subscriptionId: cancelled.id,
      reasons: feedback.reasons,
      additionalFeedback: feedback.additionalFeedback,
      planName: catalogEntry?.code,
      billingPeriod: catalogEntry?.billingPeriod,
      subscriptionDurationDays: calculateDaysSince(cancelled.createdAt),
    });

    console.log("[Subscription:Cancel] feedback saved", {
      userId,
      reasons: feedback.reasons,
    });
  } catch (feedbackError) {
    console.error(
      "[Subscription:Cancel] failed to save cancellation feedback",
      { userId, error: feedbackError }
    );
  }
}

/**
 * Cancel subscription with optional feedback
 */
export async function DELETE(request: Request) {
  const session = await auth();
  if (!session?.user) {
    return new Response("Unauthorized", { status: 401 });
  }

  // Parse request body for feedback
  let feedback: CancellationFeedback | undefined;
  try {
    const body: CancelRequestBody = await request.json();
    // A body without a `reasons` array must not throw after the cancel succeeded.
    feedback = body.feedback && {
      ...body.feedback,
      reasons: Array.isArray(body.feedback.reasons)
        ? body.feedback.reasons
        : [],
    };

    // Validate reason codes if provided
    if (
      feedback &&
      feedback.reasons.length > 0 &&
      !validateReasonCodes(feedback.reasons)
    ) {
      console.warn(
        "Invalid cancellation reason codes received:",
        feedback.reasons,
        "Valid codes:",
        VALID_REASON_CODES
      );
      // Filter to only valid codes instead of rejecting
      feedback.reasons = feedback.reasons.filter((code) =>
        VALID_REASON_CODES.includes(code as (typeof VALID_REASON_CODES)[number])
      );
    }
  } catch {
    // No body or invalid JSON - continue without feedback
    feedback = undefined;
  }

  const result = await cancelSubscription({ userId: session.user.id });

  if (result.kind !== "cancelled") {
    const failure = CANCEL_FAILURES[result.kind];
    return Response.json({ error: failure.error }, { status: failure.status });
  }

  // Save cancellation feedback if provided
  if (
    feedback &&
    (feedback.reasons.length > 0 || feedback.additionalFeedback)
  ) {
    await saveFeedback(session.user.id, result.subscription, feedback);
  }

  return Response.json({
    success: true,
    outcome: result.outcome,
    message:
      result.outcome === "closed"
        ? "Subscription cancelled successfully."
        : "Subscription cancelled successfully. Access until period end.",
  });
}
