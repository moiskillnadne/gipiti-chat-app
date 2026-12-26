import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";

/** `data.reason` of a 429 from the voice session endpoints. */
export const KNOWN_VOICE_TOO_MANY_REQUESTS_REASONS = [
  "rate_limited",
  "daily_limit_reached",
] as const;

/** `data.reason` of a 403 from the voice session endpoints. */
export const KNOWN_VOICE_FORBIDDEN_REASONS = [
  "email_not_verified",
  "voice_unavailable",
  "cross_site_request",
] as const;

/**
 * Longest recording time `finish` accepts, in milliseconds. The single source:
 * contract files may import nothing from the modules.
 */
const MAX_DURATION_MS = 600_000;

export const voiceTooManyRequestsDataSchema = z.object({
  reason: openEnum(KNOWN_VOICE_TOO_MANY_REQUESTS_REASONS),
  retryAfterSeconds: z.number().int().optional().meta({
    description: "`rate_limited`: seconds until a new start may succeed.",
  }),
  resetAt: z.string().optional().meta({
    description:
      "`daily_limit_reached`: when the day's allowance starts over (next UTC midnight), ISO 8601.",
  }),
  limitSeconds: z.number().int().optional().meta({
    description: "`daily_limit_reached`: the daily allowance, in seconds.",
  }),
});

export const voiceForbiddenDataSchema = z.object({
  reason: openEnum(KNOWN_VOICE_FORBIDDEN_REASONS),
});

export const startVoiceSessionOutputSchema = z.object({
  id: z
    .uuid()
    .meta({ description: "Send it to `finish` when the recording ends." }),
  token: z.string().meta({
    description:
      "Single-use gateway token for the streaming transcription WebSocket. Never log it.",
  }),
  model: z
    .string()
    .meta({ description: "The speech-to-text model it is bound to." }),
  sampleRateHz: z.number().int().meta({
    description: "Send raw PCM16 little-endian mono audio at this rate.",
  }),
  maxDurationSeconds: z.number().int().meta({
    description: "How long this recording may run; stop and finalize there.",
  }),
  remainingSecondsToday: z.number().int().meta({
    description: "What is left of today's allowance after this reservation.",
  }),
  expiresAt: z.string().meta({
    description:
      "ISO 8601, UTC. The token must be used to connect before it; it does not limit the recording's length.",
  }),
  gatewayBaseUrl: z.string().optional().meta({
    description:
      "Base URL for the gateway client (`createGateway({ baseURL })`). Present only when the client should reach the transcription WebSocket through our front; absent means the default gateway.",
  }),
});

export type StartVoiceSessionDto = z.infer<
  typeof startVoiceSessionOutputSchema
>;

export const finishVoiceSessionInputSchema = z.object({
  sessionId: z.uuid(),
  durationMs: z.number().int().min(0).max(MAX_DURATION_MS).meta({
    description:
      "How long the recording ran, in milliseconds (0 when the connection never opened).",
  }),
});

export const finishVoiceSessionOutputSchema = z.object({
  remainingSecondsToday: z.number().int().meta({
    description: "What is left of today's allowance (the current UTC day).",
  }),
});

export type FinishVoiceSessionDto = z.infer<
  typeof finishVoiceSessionOutputSchema
>;

/**
 * The largest recording `transcription` takes, in bytes: 183 s of 8-bit audio
 * at 24 kHz, under the platform's 4.5 MB request limit.
 */
export const MAX_VOICE_AUDIO_BYTES = 4_400_000;

/** `data.reason` of a 400 for a recording of the wrong length. */
export const KNOWN_VOICE_BAD_AUDIO_REASONS = [
  "audio_too_short",
  "audio_too_long",
] as const;

export const voiceBadAudioDataSchema = z.object({
  reason: openEnum(KNOWN_VOICE_BAD_AUDIO_REASONS),
});

/** `data.reason` of a 413. */
export const KNOWN_VOICE_TOO_LARGE_REASONS = ["audio_too_large"] as const;

export const voiceTooLargeDataSchema = z.object({
  reason: openEnum(KNOWN_VOICE_TOO_LARGE_REASONS),
  maxSizeBytes: z.number().int(),
});

export const transcribeVoiceSessionInputSchema = z.object({
  params: z.object({ sessionId: z.uuid() }),
  body: z.file().meta({
    description:
      "The whole recording as raw G.711 mu-law, mono, at the session's `sampleRateHz`. Send it as `application/octet-stream`.",
  }),
});

export const transcribeVoiceSessionOutputSchema = z.object({
  text: z
    .string()
    .meta({ description: "Empty when no speech was recognised." }),
});

export type TranscribeVoiceSessionDto = z.infer<
  typeof transcribeVoiceSessionOutputSchema
>;
