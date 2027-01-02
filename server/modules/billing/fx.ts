import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { type DatabaseExecutor, db } from "@/server/db/connection";
import { currency, fxRate } from "@/server/db/schema";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { getMinorUnits } from "./currencies";
import {
  decideRate,
  STALE_RATE_AGE_MS,
  type StoredRate,
} from "./fx-rate-policy";

// Free, no-key USD-based rates API covering all our quote currencies.
const FX_API_URL = "https://open.er-api.com/v6/latest/USD";
const FX_SOURCE = "open.er-api.com";

/** Covers both the headers and the body of the rates answer. */
export const FX_TIMEOUT_MS = 10_000;

/** A refused or missing rate repeats every hour: one message a day is enough. */
const RATE_ALERT_DEDUPE_SECONDS = 24 * 60 * 60;

/** The currency balances are kept in: its rate is watched for going stale. */
const WATCHED_CURRENCY = "RUB";

const answerSchema = z.object({
  result: z.string(),
  rates: z.record(z.string(), z.unknown()).optional(),
});
const rateSchema = z.number().finite().positive();

/**
 * Latest cached USD→quote rate (quote-currency units per 1 USD). Returns null
 * when no rate is cached yet; USD resolves to 1 without a lookup. Inside a
 * transaction, pass it as `executor`.
 */
export async function getLatestFxRate(
  quoteCurrency: string,
  executor: DatabaseExecutor = db
): Promise<number | null> {
  if (quoteCurrency === "USD") {
    return 1;
  }

  const [row] = await executor
    .select({ rate: fxRate.rate })
    .from(fxRate)
    .where(eq(fxRate.quoteCurrency, quoteCurrency))
    .orderBy(desc(fxRate.fetchedAt))
    .limit(1);

  return row ? Number(row.rate) : null;
}

/** What converting a USD cost into a currency's minor units needs. */
export type CurrencyPricing = {
  minorUnits: number;
  /** Latest cached USD→currency rate, or null when none is cached yet. */
  fxRate: number | null;
};

/**
 * Minor-unit exponent and latest FX rate for a currency, as used to price a
 * usage charge (`chargeUsage`) and a turn's minimum balance. Inside a
 * transaction, pass it as `executor`: both lookups then run on the
 * transaction's connection instead of taking a second one from the pool.
 */
export async function getCurrencyPricing(
  currencyCode: string,
  executor: DatabaseExecutor = db
): Promise<CurrencyPricing> {
  const minorUnits = await getMinorUnits(currencyCode, executor);
  const rate = await getLatestFxRate(currencyCode, executor);
  return { minorUnits, fxRate: rate };
}

/** The newest stored rate of a currency with the time it was fetched. */
export const getLatestStoredRate = async (
  quoteCurrency: string
): Promise<StoredRate | null> => {
  const [row] = await db
    .select({ rate: fxRate.rate, fetchedAt: fxRate.fetchedAt })
    .from(fxRate)
    .where(eq(fxRate.quoteCurrency, quoteCurrency))
    .orderBy(desc(fxRate.fetchedAt))
    .limit(1);

  return row ? { rate: Number(row.rate), fetchedAt: row.fetchedAt } : null;
};

class FxRefreshError extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(reason);
    this.name = "FxRefreshError";
    this.reason = reason;
  }
}

const fetchRates = async (): Promise<Record<string, unknown>> => {
  const response = await fetch(FX_API_URL, {
    cache: "no-store",
    signal: AbortSignal.timeout(FX_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new FxRefreshError(`http_${response.status}`);
  }

  const answer = answerSchema.safeParse(await response.json());
  if (!answer.success) {
    throw new FxRefreshError("invalid_answer");
  }
  if (answer.data.result !== "success" || !answer.data.rates) {
    throw new FxRefreshError("provider_error");
  }

  return answer.data.rates;
};

/** The row to store for one currency, or none when the rate looks wrong. */
const checkRate = async (
  code: string,
  value: unknown,
  now: Date
): Promise<{ rate: number } | null> => {
  const parsed = rateSchema.safeParse(value);
  if (!parsed.success) {
    throw new FxRefreshError(`invalid_rate_${code}`);
  }

  const previous = await getLatestStoredRate(code);
  const decision = decideRate({ newRate: parsed.data, previous, now });
  if (decision !== "store") {
    const isStored = decision === "store_with_alert";
    scheduleOpsAlert({
      key: "fx-rate-jump",
      dedupeId: `${code}:${decision}`,
      dedupeSeconds: RATE_ALERT_DEDUPE_SECONDS,
      title: isStored
        ? `Курс ${code} резко изменился и принят`
        : `Курс ${code} резко изменился и отклонён`,
      message: isStored
        ? "Новый курс отличается от прошлого больше чем на 20%, а прошлому больше суток, поэтому он записан. По нему списываются деньги: проверьте, что курс настоящий."
        : "Новый курс отличается от прошлого больше чем на 20%, списания идут по прошлому курсу. Проверьте настоящий курс: если он верный, он будет принят через сутки.",
      details: {
        currency: code,
        previousRate: previous?.rate,
        newRate: parsed.data,
      },
    });
    if (!isStored) {
      return null;
    }
  }

  return { rate: parsed.data };
};

export type RefreshFxRatesResult = {
  updated: number;
  failed: boolean;
  /** A short code of why, when `failed`. */
  failureReason?: string;
  /** Currencies whose new rate was refused as too large a jump. */
  rejected?: string[];
};

const alertMissingRate = (code: string): void => {
  scheduleOpsAlert({
    key: "fx-rate-missing",
    dedupeId: code,
    dedupeSeconds: RATE_ALERT_DEDUPE_SECONDS,
    title: `В ответе источника нет курса ${code}`,
    message:
      "Списания в этой валюте идут по прошлому курсу. Проверьте источник курса open.er-api.com или выключите валюту.",
    details: { currency: code },
  });
};

const toFailureReason = (error: unknown): string => {
  if (error instanceof FxRefreshError) {
    return error.reason;
  }
  const { errorName, sqlState } = describeErrorSafely(error);
  return sqlState ? `${errorName}_${sqlState}` : errorName;
};

/**
 * Fetch fresh USD-based rates and store one row per active non-USD currency.
 * A rate that moved too far is not stored (see `decideRate`). Never throws —
 * on failure the last cached rows remain authoritative, so callers (deduction)
 * keep working off the most recent successful fetch.
 */
export async function refreshFxRates(
  now: Date = new Date()
): Promise<RefreshFxRatesResult> {
  try {
    const activeCurrencies = await db
      .select({ code: currency.code })
      .from(currency)
      .where(eq(currency.isActive, true));

    const rates = await fetchRates();

    const rows: (typeof fxRate.$inferInsert)[] = [];
    const rejected: string[] = [];
    let failureReason: string | undefined;
    for (const { code } of activeCurrencies) {
      if (code === "USD") {
        continue;
      }
      if (rates[code] == null) {
        alertMissingRate(code);
        continue;
      }
      // One bad currency must not stop the others from being stored.
      try {
        const checked = await checkRate(code, rates[code], now);
        if (checked) {
          rows.push({
            baseCurrency: "USD",
            quoteCurrency: code,
            rate: checked.rate.toString(),
            source: FX_SOURCE,
          });
        } else {
          rejected.push(code);
        }
      } catch (error) {
        failureReason = toFailureReason(error);
        console.error("[fx] rate not stored", { code, reason: failureReason });
      }
    }

    if (rows.length > 0) {
      await db.insert(fxRate).values(rows);
    }

    return {
      updated: rows.length,
      failed: failureReason !== undefined,
      ...(failureReason ? { failureReason } : {}),
      ...(rejected.length > 0 ? { rejected } : {}),
    };
  } catch (error) {
    const failureReason = toFailureReason(error);
    console.error("[fx] refresh failed", { reason: failureReason });
    return { updated: 0, failed: true, failureReason };
  }
}

/**
 * Raises an alert when the ruble rate has not been refreshed for too long,
 * whatever the refresh itself reported. Silent when this run refused the new
 * rate, because that has its own message. Never throws.
 */
export async function alertIfFxRateStale(
  now: Date = new Date(),
  rejected: string[] = []
): Promise<void> {
  if (rejected.includes(WATCHED_CURRENCY)) {
    return;
  }

  try {
    const stored = await getLatestStoredRate(WATCHED_CURRENCY);
    const ageMs = stored ? now.getTime() - stored.fetchedAt.getTime() : null;
    if (ageMs !== null && ageMs <= STALE_RATE_AGE_MS) {
      return;
    }

    scheduleOpsAlert({
      key: "fx-rate-stale",
      dedupeId: WATCHED_CURRENCY,
      title: `Курс ${WATCHED_CURRENCY} давно не обновлялся`,
      message:
        ageMs === null
          ? "Курса нет совсем: запросы пользователей не списываются. Проверьте крон refresh-fx-rates."
          : "Деньги списываются по старому курсу. Проверьте крон refresh-fx-rates и источник курса open.er-api.com.",
      details: {
        currency: WATCHED_CURRENCY,
        ageHours: ageMs === null ? null : Math.floor(ageMs / 3_600_000),
        rate: stored?.rate,
      },
    });
  } catch (error) {
    console.error("[fx] could not check the rate age", {
      reason: toFailureReason(error),
    });
  }
}
