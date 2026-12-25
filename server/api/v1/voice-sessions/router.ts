import { requireAuth } from "@/server/api/_kit/middleware";
import { MAX_VOICE_AUDIO_BYTES } from "@/server/api/v1/_schemas/voice-session";
import { v1 } from "@/server/api/v1/implementer";
import { isVoiceInputEnabled } from "@/server/flags";
import { isFromTrustedProxy } from "@/server/http/client-ip";
import { finishVoiceSession } from "@/server/modules/voice/finish-voice-session";
import { startVoiceSession } from "@/server/modules/voice/start-voice-session";
import { transcribeVoiceSession } from "@/server/modules/voice/transcribe-voice-session";

/** Vercel's edge sets this header; it is absent locally. */
const COUNTRY_HEADER = "x-vercel-ip-country";

const readCountry = (request: Request): string | null =>
  request.headers.get(COUNTRY_HEADER);

export const voiceSessionsRouter = {
  start: v1.voiceSessions.start
    .use(requireAuth)
    .handler(async ({ context, errors }) => {
      const { userId } = context.principal;
      const country = readCountry(context.request);
      const result = await startVoiceSession({
        userId,
        // Evaluated for this user explicitly: a bearer caller has no cookie.
        isVoiceInputEnabled: await isVoiceInputEnabled.run({
          identify: { user: { id: userId } },
        }),
        isBehindProxy: isFromTrustedProxy(context.request.headers),
      });

      // Usage and refusals, never the token or the gateway URL.
      if (result.status === "started") {
        console.log("[voice] start", {
          userId,
          outcome: result.status,
          remainingSecondsToday: result.remainingSecondsToday,
          // Which road the browser was told to take; never the URL.
          via: result.gatewayBaseUrl ? "front" : "direct",
          country,
        });
      } else {
        console.warn("[voice] start", {
          userId,
          outcome: result.status,
          country,
        });
      }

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
            // Omitted, not null, so a direct answer is the old one byte for byte.
            ...(result.gatewayBaseUrl
              ? { gatewayBaseUrl: result.gatewayBaseUrl }
              : {}),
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
      const { userId } = context.principal;
      const result = await finishVoiceSession({
        userId,
        sessionId: input.sessionId,
        durationMs: input.durationMs,
      });

      console.log("[voice] finish", {
        userId,
        sessionId: input.sessionId,
        durationMs: input.durationMs,
        outcome: result.status,
        country: readCountry(context.request),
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

  transcribe: v1.voiceSessions.transcribe
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const { userId } = context.principal;
      const { sessionId } = input.params;
      const country = readCountry(context.request);

      // Before the bytes are copied: the size alone decides this.
      if (input.body.size > MAX_VOICE_AUDIO_BYTES) {
        console.warn("[voice] transcription", {
          userId,
          sessionId,
          outcome: "audio_too_large",
          country,
        });
        throw errors.PAYLOAD_TOO_LARGE({
          data: {
            reason: "audio_too_large",
            maxSizeBytes: MAX_VOICE_AUDIO_BYTES,
          },
        });
      }

      const result = await transcribeVoiceSession({
        userId,
        sessionId,
        audio: new Uint8Array(await input.body.arrayBuffer()),
      });

      // Never the text.
      const log = result.status === "transcribed" ? console.log : console.warn;
      log("[voice] transcription", {
        userId,
        sessionId,
        seconds: "seconds" in result ? result.seconds : undefined,
        outcome: result.status,
        country,
      });

      switch (result.status) {
        case "transcribed":
          return { text: result.text };
        case "not_found":
          throw errors.NOT_FOUND();
        case "audio_too_short":
        case "audio_too_long":
          throw errors.BAD_REQUEST({ data: { reason: result.status } });
        case "rate_limited":
          throw errors.TOO_MANY_REQUESTS({
            data: {
              reason: "rate_limited",
              retryAfterSeconds: result.retryAfterSeconds,
            },
          });
        case "upstream_failed":
          throw errors.UPSTREAM_ERROR();
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),
};
