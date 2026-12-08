import { API_USAGE_MARKUP } from "@/lib/billing/constants";
import type { GatewayHttpClient } from "@/server/integrations/ai-gateway/gateway-http";
import { chargeUsage } from "@/server/modules/billing/balance";
import type { RequestHolds } from "@/server/modules/public-api/request-holds";

/**
 * When to ask the generation lookup for a cost the answer did not carry. The
 * spike saw it appear 7.7 to 15.7 seconds after the run.
 */
export type LookupSchedule = {
  firstDelayMs: number;
  intervalMs: number;
  /** No try is made later than this after the start. */
  giveUpAfterMs: number;
};

export const DEFAULT_LOOKUP_SCHEDULE: LookupSchedule = {
  firstDelayMs: 8000,
  intervalMs: 4000,
  giveUpAfterMs: 40_000,
};

export type SettleInput = {
  userId: string;
  apiKeyId: string;
  /** The app's short model id, as written on the `Transaction` row. */
  modelId: string;
  /** The cost the answer carried; null when it carried none. */
  costUsd: number | null;
  generationId: string | null;
  /** Charged when no real cost can be found: the request's reserved budget. */
  fallbackUsd: number;
  gateway: Pick<GatewayHttpClient, "lookupGeneration">;
  /** Released in `finally`, after the charge attempt. */
  holds: RequestHolds;
  schedule?: LookupSchedule;
  sleep?: (ms: number) => Promise<void>;
  nowMs?: () => number;
};

export type SettleResult = {
  /** What was charged to the account, provider USD before markup. */
  usdCharged: number;
  /** Minor units taken from the balance; null when nothing was charged. */
  chargedMinor: number | null;
  isEstimateCharged: boolean;
};

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Polls the lookup on the schedule; null when it never answers in time. */
const pollGenerationCost = async ({
  generationId,
  gateway,
  schedule,
  sleep,
  nowMs,
}: {
  generationId: string;
  gateway: SettleInput["gateway"];
  schedule: LookupSchedule;
  sleep: (ms: number) => Promise<void>;
  nowMs: () => number;
}): Promise<number | null> => {
  const startedAtMs = nowMs();
  let delayMs = schedule.firstDelayMs;
  for (;;) {
    if (nowMs() - startedAtMs + delayMs > schedule.giveUpAfterMs) {
      return null;
    }
    await sleep(delayMs);
    delayMs = schedule.intervalMs;
    try {
      const found = await gateway.lookupGeneration(generationId);
      if (found) {
        return found.costUsd;
      }
    } catch {
      // A failed try is the same as "not recorded yet".
    }
  }
};

/**
 * Decides what a finished request costs and charges it. The sources, in
 * order: the cost the answer carried; the generation lookup (the stream was
 * cut before its cost chunk, the answer had none); the reserved budget, the
 * worst case, logged loudly so it can be corrected. A cost of 0 charges
 * nothing. It never throws, and it always releases the holds (budget, then
 * slot) after the charge attempt, so the money is never both held and not yet
 * charged.
 */
export const settleApiRequest = async ({
  userId,
  apiKeyId,
  modelId,
  costUsd,
  generationId,
  fallbackUsd,
  gateway,
  holds,
  schedule = DEFAULT_LOOKUP_SCHEDULE,
  sleep = defaultSleep,
  nowMs = Date.now,
}: SettleInput): Promise<SettleResult> => {
  let usdToCharge = costUsd;
  let isEstimateCharged = false;

  try {
    if (usdToCharge === null && generationId) {
      usdToCharge = await pollGenerationCost({
        generationId,
        gateway,
        schedule,
        sleep,
        nowMs,
      });
    }
    if (usdToCharge === null) {
      usdToCharge = fallbackUsd;
      isEstimateCharged = true;
      console.error("[public-api] charged the estimate", {
        apiKeyId,
        userId,
        modelId,
        generationId,
        fallbackUsd,
      });
    }

    if (usdToCharge <= 0) {
      return { usdCharged: 0, chargedMinor: null, isEstimateCharged };
    }

    const result = await chargeUsage({
      userId,
      usdCost: usdToCharge,
      modelId,
      apiKeyId,
      markup: API_USAGE_MARKUP,
      reference: generationId
        ? { type: "gateway_generation", id: generationId }
        : undefined,
    });

    return {
      usdCharged: usdToCharge,
      chargedMinor: result ? result.amount : null,
      isEstimateCharged,
    };
  } catch (error) {
    console.error("[public-api] charge failed", {
      apiKeyId,
      userId,
      modelId,
      generationId,
      usdCost: usdToCharge,
      error:
        error instanceof Error
          ? `${error.name}: ${error.message}`
          : "unknown error",
    });

    return { usdCharged: 0, chargedMinor: null, isEstimateCharged };
  } finally {
    await holds.release();
  }
};
