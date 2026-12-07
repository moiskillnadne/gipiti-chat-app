import { requireAuth } from "@/server/api/_kit/middleware";
import { v1 } from "@/server/api/v1/implementer";
import { isVoiceInputEnabled } from "@/server/flags";
import { finishVoiceSession } from "@/server/modules/voice/finish-voice-session";
import { startVoiceSession } from "@/server/modules/voice/start-voice-session";

export const voiceSessionsRouter = {
  start: v1.voiceSessions.start
    .use(requireAuth)
    .handler(async ({ context, errors }) => {
      const { userId } = context.principal;
      const result = await startVoiceSession({
        userId,
        // Evaluated for this user explicitly: a bearer caller has no cookie.
        isVoiceInputEnabled: await isVoiceInputEnabled.run({
          identify: { user: { id: userId } },
        }),
      });

      switch (result.status) {
        case "started":
          return {
            id: result.sessionId,
            token: result.token,
            model: result.model,
            sampleRateHz: result.sampleRateHz,
            maxDurationSeconds: result.maxDurationSeconds,
            remainingSecondsToday: result.remainingSecondsToday,
            expiresAt: result.expiresAt.toISOString(),
          };
        case "rate_limited":
          throw errors.TOO_MANY_REQUESTS({
            data: {
              reason: "rate_limited",
              retryAfterSeconds: result.retryAfterSeconds,
            },
          });
        case "daily_limit_reached":
          throw errors.TOO_MANY_REQUESTS({
            data: {
              reason: "daily_limit_reached",
              resetAt: result.resetAt.toISOString(),
              limitSeconds: result.limitSeconds,
            },
          });
        case "voice_unavailable":
          throw errors.FORBIDDEN({ data: { reason: "voice_unavailable" } });
        case "email_not_verified":
          throw errors.FORBIDDEN({ data: { reason: "email_not_verified" } });
        case "upstream_failed":
          throw errors.UPSTREAM_ERROR();
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),

  finish: v1.voiceSessions.finish
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const result = await finishVoiceSession({
        userId: context.principal.userId,
        sessionId: input.sessionId,
        durationMs: input.durationMs,
      });

      switch (result.status) {
        case "finished":
          return { remainingSecondsToday: result.remainingSecondsToday };
        case "not_found":
          throw errors.NOT_FOUND();
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),
};
