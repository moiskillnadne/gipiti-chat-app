import type { CancelOutcome } from "@/server/modules/subscription/cancel-subscription";

/** True for a past-due subscription whose paid period has ended: cancelling closes it at once. */
export const isPaidPeriodOver = ({
  state,
  periodEnd,
  now,
}: {
  /** `state` of `GET /me/subscription`, an open set on the wire. */
  state: string;
  periodEnd: Date;
  now: Date;
}): boolean => state === "past_due" && periodEnd.getTime() <= now.getTime();

/** The `outcome` of a successful cancel response; null when absent or unknown. */
export const parseCancelOutcome = (body: unknown): CancelOutcome | null => {
  const outcome =
    typeof body === "object" && body !== null && "outcome" in body
      ? body.outcome
      : null;

  return outcome === "closed" || outcome === "scheduled" ? outcome : null;
};

export type CancelDoneKeys = {
  bodyKey:
    | "doneBody"
    | "doneBodyNoTopup"
    | "doneBodyEnded"
    | "doneBodyEndedNoTopup"
    | "doneBodyScheduledLate"
    | "doneBodyOverdue"
    | "doneBodyOverdueNoTopup";
  fineKey: "doneFine" | "doneFineEnded" | "doneFineScheduledLate";
};

/**
 * Message keys of the "done" step. The server's outcome wins over what the page
 * knew when it was rendered; without one, `isPeriodOver` decides.
 */
export const pickCancelDoneKeys = ({
  outcome,
  isPeriodOver,
  isRenewalOverdue,
  hasTopup,
}: {
  outcome: CancelOutcome | null;
  isPeriodOver: boolean;
  isRenewalOverdue: boolean;
  hasTopup: boolean;
}): CancelDoneKeys => {
  // An `active` row past its period is only scheduled: neither access nor a
  // resume may be promised.
  if (isRenewalOverdue && outcome !== "closed") {
    return {
      bodyKey: hasTopup ? "doneBodyOverdue" : "doneBodyOverdueNoTopup",
      fineKey: "doneFineEnded",
    };
  }

  // A retry charge went through while the tab was open: the page's date is stale.
  if (outcome === "scheduled" && isPeriodOver) {
    return {
      bodyKey: "doneBodyScheduledLate",
      fineKey: "doneFineScheduledLate",
    };
  }

  if (outcome === "closed" || (outcome === null && isPeriodOver)) {
    return {
      bodyKey: hasTopup ? "doneBodyEnded" : "doneBodyEndedNoTopup",
      fineKey: "doneFineEnded",
    };
  }

  return {
    bodyKey: hasTopup ? "doneBody" : "doneBodyNoTopup",
    fineKey: "doneFine",
  };
};
