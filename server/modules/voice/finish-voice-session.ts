import { getVoiceSessionOfUser } from "@/server/modules/voice/queries/get-voice-session-of-user";
import { getVoiceUsageOfDay } from "@/server/modules/voice/queries/get-voice-usage-of-day";
import { markVoiceSessionFinished } from "@/server/modules/voice/queries/mark-voice-session-finished";
import {
  DAILY_VOICE_SECONDS,
  utcDayBounds,
} from "@/server/modules/voice/voice-config";

export type FinishVoiceSessionInput = {
  userId: string;
  sessionId: string;
  /** Recording time as the client measured it, in milliseconds (0..600000). */
  durationMs: number;
  /** Injectable clock for tests. */
  now?: Date;
};

export type FinishVoiceSessionResult =
  | { status: "finished"; remainingSecondsToday: number }
  /** A missing session and another user's session look the same. */
  | { status: "not_found" };

/**
 * Records how long a dictation really ran, lowering what the day's allowance
 * holds for it from the reservation to `min(reserved, ceil(durationMs / 1000))`.
 * It can only lower: the reservation is the ceiling. A session finishes once;
 * a second call (a retry, a `pagehide` after the click) changes nothing and
 * answers the same. Never touches the per-day session count. The answer is
 * what is left of the CURRENT UTC day.
 */
export const finishVoiceSession = async ({
  userId,
  sessionId,
  durationMs,
  now = new Date(),
}: FinishVoiceSessionInput): Promise<FinishVoiceSessionResult> => {
  const session = await getVoiceSessionOfUser({ sessionId, userId });
  if (!session) {
    return { status: "not_found" };
  }

  await markVoiceSessionFinished({ sessionId, userId, durationMs });

  const { dayStart, resetAt } = utcDayBounds(now);
  const usage = await getVoiceUsageOfDay({
    userId,
    dayStart,
    dayEnd: resetAt,
  });

  return {
    status: "finished",
    remainingSecondsToday: Math.max(
      0,
      DAILY_VOICE_SECONDS - usage.secondsCounted
    ),
  };
};
