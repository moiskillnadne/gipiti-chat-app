import {
  API_DEBT_LIMIT_MAJOR_UNITS,
  API_USAGE_MARKUP,
} from "@/lib/billing/constants";
import { isRolledBackByServer } from "@/server/db/server-rejected-error";
import { isUniqueViolationOf } from "@/server/db/unique-violation";
import type { GatewayHttpClient } from "@/server/integrations/ai-gateway/gateway-http";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { chargeUsage } from "@/server/modules/billing/balance";
import { GENERATION_REFERENCE_TYPE } from "@/server/modules/billing/usage-debit-kind";
import type { RequestHolds } from "@/server/modules/public-api/request-holds";
import { mayTakeApiDebt } from "@/server/modules/subscription/may-take-api-debt";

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

/** The widest reference id the `Transaction` column holds. */
export const MAX_REFERENCE_ID_LENGTH = 128;
/** The unique index that stops a second charge of one generation. */
export const GENERATION_REFERENCE_INDEX =
  "transaction_generation_reference_unique_idx";
/** How long to wait before the one retry of a charge that threw. */
export const CHARGE_RETRY_DELAY_MS = 500;

/** Why the reserved budget was charged instead of a real cost. */
export type EstimateReason = "cost_not_found" | "timeout" | "stream_overflow";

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
  /** Why no cost is known, for the log when the estimate is charged. */
  estimateReason?: EstimateReason;
  /** What the request held, minor units: a real cost above it is logged. */
  heldMinor?: number;
  /** The catalog prices the model above zero: a cost of 0 is then suspect. */
  isModelPriced?: boolean;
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

type ChargeOutcome = Awaited<ReturnType<typeof chargeUsage>>;

/** The reference of a charge, or none when the id would not fit its column. */
const buildReference = ({
  generationId,
  apiKeyId,
  userId,
  modelId,
}: {
  generationId: string | null;
  apiKeyId: string;
  userId: string;
  modelId: string;
}): { type: string; id: string } | undefined => {
  if (!generationId) {
    return;
  }
  if (generationId.length > MAX_REFERENCE_ID_LENGTH) {
    // The money matters more than the join: charge without the reference.
    console.error("[public-api] generation id too long for a reference", {
      apiKeyId,
      userId,
      modelId,
      length: generationId.length,
    });

    return;
  }

  return { type: GENERATION_REFERENCE_TYPE, id: generationId };
};

/**
 * Whether this settlement may take the account into debt, read once before
 * the charge (and so the same for its retry). A failed read charges without
 * debt: the floor is the safe side, and the settlement must not break.
 */
const readDebtPermission = async ({
  userId,
  apiKeyId,
  modelId,
}: {
  userId: string;
  apiKeyId: string;
  modelId: string;
}): Promise<boolean> => {
  try {
    return await mayTakeApiDebt(userId);
  } catch (error) {
    console.error("[public-api] could not read the debt permission", {
      apiKeyId,
      userId,
      modelId,
      error: describeError(error),
    });

    return false;
  }
};

const describeError = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : "unknown error";

/**
 * Writes the charge. A unique violation of the generation index means an
 * earlier attempt already charged this generation: that is success. Any other
 * failure is retried once after `CHARGE_RETRY_DELAY_MS`, but only when a
 * second debit is impossible: the charge carries a reference (the index stops
 * a second debit if the first attempt did commit), or the Postgres server
 * itself rejected the attempt (`isRolledBackByServer`: a deadlock, a lock
 * timeout, so nothing was committed). Without a reference, a failure with no
 * SQLSTATE (a lost connection, a driver timeout) is ambiguous and could
 * debit twice, so it goes straight to the caller, which logs the loss.
 */
const chargeWithRetry = async ({
  charge,
  canRetry,
  sleep,
  log,
}: {
  charge: () => Promise<ChargeOutcome>;
  canRetry: boolean;
  sleep: (ms: number) => Promise<void>;
  log: Record<string, unknown>;
}): Promise<{ outcome: ChargeOutcome; isAlreadyCharged: boolean }> => {
  const attempt = async (): Promise<
    { outcome: ChargeOutcome; isAlreadyCharged: boolean } | { error: unknown }
  > => {
    try {
      return { outcome: await charge(), isAlreadyCharged: false };
    } catch (error) {
      if (isUniqueViolationOf(error, GENERATION_REFERENCE_INDEX)) {
        console.info("[public-api] generation already charged", log);

        return { outcome: null, isAlreadyCharged: true };
      }

      return { error };
    }
  };

  const first = await attempt();
  if (!("error" in first)) {
    return first;
  }
  if (!canRetry && !isRolledBackByServer(first.error)) {
    throw first.error;
  }
  console.error("[public-api] charge failed, retrying once", {
    ...log,
    error: describeError(first.error),
  });
  await sleep(CHARGE_RETRY_DELAY_MS);
  const second = await attempt();
  if ("error" in second) {
    throw second.error;
  }

  return second;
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
  estimateReason = "cost_not_found",
  isModelPriced = false,
  heldMinor,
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
        reason: estimateReason,
      });
    }

    if (usdToCharge <= 0) {
      if (isModelPriced) {
        // A free answer from a model that costs money: charged nothing, but
        // someone should look at it.
        console.warn("[public-api] zero cost for a priced model", {
          apiKeyId,
          userId,
          modelId,
          generationId,
        });
        scheduleOpsAlert({
          key: "api-zero-cost",
          dedupeId: modelId,
          title: "Публичный API: платная модель отработала за $0",
          message:
            "Шлюз сообщил нулевую стоимость, с пользователя ничего не списано, а нам модель могла стоить денег. Сверьте запрос с отчётом Vercel AI Gateway.",
          details: { apiKeyId, userId, modelId, generationId },
        });
      }

      return { usdCharged: 0, chargedMinor: null, isEstimateCharged };
    }

    const usdCost = usdToCharge;
    const reference = buildReference({
      generationId,
      apiKeyId,
      userId,
      modelId,
    });
    // Decided once, outside the retried closure: a retry must not change it.
    const isDebtAllowed = await readDebtPermission({
      userId,
      apiKeyId,
      modelId,
    });
    const { outcome, isAlreadyCharged } = await chargeWithRetry({
      charge: () =>
        chargeUsage({
          userId,
          usdCost,
          modelId,
          apiKeyId,
          markup: API_USAGE_MARKUP,
          reference,
          ...(isDebtAllowed
            ? { debtLimitMajorUnits: API_DEBT_LIMIT_MAJOR_UNITS }
            : {}),
        }),
      canRetry: reference !== undefined,
      sleep,
      log: { apiKeyId, userId, modelId, generationId },
    });
    if (
      outcome &&
      !isAlreadyCharged &&
      // A budget charge can land a kopeck above the hold on a newer rate;
      // that noise would hide a model that ignored the cap.
      !isEstimateCharged &&
      heldMinor !== undefined &&
      outcome.amount > heldMinor
    ) {
      // Which models ignore the output cap shows up here.
      console.warn("[public-api] cost above the hold", {
        apiKeyId,
        userId,
        modelId,
        heldMinor,
        costMinor: outcome.amount,
      });
    }

    return {
      usdCharged: usdToCharge,
      chargedMinor: outcome && !isAlreadyCharged ? outcome.amount : null,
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
    scheduleOpsAlert({
      key: "api-charge-failed",
      dedupeId: generationId ?? `${apiKeyId}:${usdToCharge}`,
      title: "Публичный API: не списались деньги за запрос",
      message:
        "Ответ отдан, а списание не записано. Проверьте в таблице Transaction, нет ли строки с этим generationId, и только потом списывайте вручную или простите.",
      details: {
        apiKeyId,
        userId,
        modelId,
        generationId,
        usdCost: usdToCharge,
        isEstimate: isEstimateCharged,
        ...describeErrorSafely(error),
      },
    });

    return { usdCharged: 0, chargedMinor: null, isEstimateCharged };
  } finally {
    await holds.release();
  }
};
