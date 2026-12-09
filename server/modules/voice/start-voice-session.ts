import { db } from "@/server/db/connection";
import {
  checkVoiceSessionStartRateLimit,
  getRateLimitResetSeconds,
} from "@/server/http/rate-limit";
import { mintSttToken } from "@/server/integrations/gateway-stt/mint-token";
import {
  getVoiceGatewayFrontUrl,
  toFrontGatewayBaseUrl,
} from "@/server/integrations/gateway-stt/voice-front";
import { isUserEmailVerified } from "@/server/modules/billing/email-verification";
import { deleteVoiceSessionOfUser } from "@/server/modules/voice/queries/delete-voice-session";
import { getVoiceUsageOfDay } from "@/server/modules/voice/queries/get-voice-usage-of-day";
import { insertVoiceSession } from "@/server/modules/voice/queries/insert-voice-session";
import { lockVoiceSessionsOfUser } from "@/server/modules/voice/queries/lock-voice-sessions-of-user";
import {
  DAILY_VOICE_SECONDS,
  MAX_RECORDING_SECONDS,
  MAX_VOICE_SESSIONS_PER_DAY,
  MIN_SESSION_SECONDS,
  TOKEN_TTL_SECONDS,
  utcDayBounds,
  VOICE_STT_MODEL,
} from "@/server/modules/voice/voice-config";

export type StartVoiceSessionInput = {
  userId: string;
  /** The `isVoiceInputEnabled` flag, evaluated for this user. */
  isVoiceInputEnabled: boolean;
  /**
   * The request reached us through our proxy in Russia, so the browser should
   * stream through its gateway front (when `VOICE_GATEWAY_FRONT_URL` is set)
   * instead of the gateway's own host, which some mobile networks cut.
   */
  isBehindProxy: boolean;
  /** Injectable clock for tests. */
  now?: Date;
};

export type StartVoiceSessionResult =
  | {
      status: "started";
      sessionId: string;
      token: string;
      model: string;
      sampleRateHz: number;
      /** What the client may record, in seconds. */
      maxDurationSeconds: number;
      /** What is left of today's allowance after this reservation. */
      remainingSecondsToday: number;
      /** When the token stops being accepted for connecting. */
      expiresAt: Date;
      /**
       * `baseURL` for the client's gateway: set only for a request behind the
       * proxy with a valid front; null means the default gateway.
       */
      gatewayBaseUrl: string | null;
    }
  | { status: "rate_limited"; retryAfterSeconds: number }
  /** The flag is off, or no gateway API key is configured. */
  | { status: "voice_unavailable" }
  | { status: "email_not_verified" }
  /** The day's session count or seconds are used up (or too few are left). */
  | { status: "daily_limit_reached"; resetAt: Date; limitSeconds: number }
  /** The gateway could not mint a token; the reservation was removed. */
  | { status: "upstream_failed" };

type Reservation =
  | {
      status: "reserved";
      sessionId: string;
      reservedSeconds: number;
      remaining: number;
    }
  | { status: "daily_limit_reached"; resetAt: Date };

/**
 * Reserves seconds from today's allowance in one transaction under a
 * per-user advisory lock, so concurrent starts cannot overbook it.
 */
const reserveSeconds = ({
  userId,
  now,
}: {
  userId: string;
  now: Date;
}): Promise<Reservation> => {
  const { dayStart, resetAt } = utcDayBounds(now);

  return db.transaction(async (transaction): Promise<Reservation> => {
    await lockVoiceSessionsOfUser({ userId }, transaction);

    const usage = await getVoiceUsageOfDay(
      { userId, dayStart, dayEnd: resetAt },
      transaction
    );
    const remaining = DAILY_VOICE_SECONDS - usage.secondsCounted;
    if (
      usage.sessionCount >= MAX_VOICE_SESSIONS_PER_DAY ||
      remaining < MIN_SESSION_SECONDS
    ) {
      return { status: "daily_limit_reached", resetAt };
    }

    const reservedSeconds = Math.min(MAX_RECORDING_SECONDS, remaining);
    const created = await insertVoiceSession(
      {
        userId,
        model: VOICE_STT_MODEL.id,
        reservedSeconds,
        createdAt: now,
      },
      transaction
    );

    return {
      status: "reserved",
      sessionId: created.id,
      reservedSeconds,
      remaining: remaining - reservedSeconds,
    };
  });
};

const resolveGatewayBaseUrl = ({
  isBehindProxy,
  mintedUrl,
}: {
  isBehindProxy: boolean;
  mintedUrl: string;
}): string | null => {
  if (!isBehindProxy) {
    return null;
  }

  const frontUrl = getVoiceGatewayFrontUrl();

  return frontUrl ? toFrontGatewayBaseUrl(mintedUrl, frontUrl) : null;
};

/**
 * Starts a live dictation: checks the limits, reserves the session's seconds
 * from the day's allowance and mints the single-use gateway token the browser
 * streams audio with. The audio never passes through this server; it only
 * authorises and accounts. Free for the user: no balance check, no charge.
 *
 * Order: start rate limit, feature flag, verified email (read from the
 * database), the reservation (committed), then the token OUTSIDE the
 * transaction (a gateway call must not hold a lock); if minting fails the row
 * is deleted so the failed start costs nothing. Refusals are results.
 */
export const startVoiceSession = async ({
  userId,
  isVoiceInputEnabled,
  isBehindProxy,
  now = new Date(),
}: StartVoiceSessionInput): Promise<StartVoiceSessionResult> => {
  const limit = await checkVoiceSessionStartRateLimit(userId);
  if (!limit.success) {
    return {
      status: "rate_limited",
      retryAfterSeconds: getRateLimitResetSeconds(limit.reset),
    };
  }

  if (!isVoiceInputEnabled) {
    return { status: "voice_unavailable" };
  }

  if (!(await isUserEmailVerified(userId))) {
    return { status: "email_not_verified" };
  }

  const reservation = await reserveSeconds({ userId, now });
  if (reservation.status === "daily_limit_reached") {
    return {
      status: "daily_limit_reached",
      resetAt: reservation.resetAt,
      limitSeconds: DAILY_VOICE_SECONDS,
    };
  }

  const minted = await mintSttToken({
    modelId: VOICE_STT_MODEL.id,
    ttlSeconds: TOKEN_TTL_SECONDS,
  });
  if (minted.status !== "minted") {
    // A failed cleanup must not turn the answer into a 500; the cron removes
    // an orphaned reservation with the rest of the old rows.
    try {
      await deleteVoiceSessionOfUser({
        sessionId: reservation.sessionId,
        userId,
      });
    } catch (error) {
      console.error(
        "[voice] removing the reservation after a mint without a token failed",
        {
          userId,
          sessionId: reservation.sessionId,
          errorName: error instanceof Error ? error.name : typeof error,
          errorMessage: error instanceof Error ? error.message : "unknown",
        }
      );
    }

    return minted.status === "not_configured"
      ? { status: "voice_unavailable" }
      : { status: "upstream_failed" };
  }

  return {
    status: "started",
    sessionId: reservation.sessionId,
    token: minted.token,
    model: VOICE_STT_MODEL.id,
    sampleRateHz: VOICE_STT_MODEL.sampleRateHz,
    maxDurationSeconds: reservation.reservedSeconds,
    remainingSecondsToday: reservation.remaining,
    expiresAt: minted.expiresAt,
    gatewayBaseUrl: resolveGatewayBaseUrl({
      isBehindProxy,
      mintedUrl: minted.url,
    }),
  };
};
