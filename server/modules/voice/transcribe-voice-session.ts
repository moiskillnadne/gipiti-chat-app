import {
  checkVoiceTranscriptionRateLimit,
  getRateLimitResetSeconds,
} from "@/server/http/rate-limit";
import { transcribeRecording } from "@/server/integrations/gateway-stt/transcribe";
import { getVoiceSessionOfUser } from "@/server/modules/voice/queries/get-voice-session-of-user";
import { markVoiceSessionFinished } from "@/server/modules/voice/queries/mark-voice-session-finished";
import { muLawToWav } from "@/server/modules/voice/voice-audio";
import {
  MIN_TRANSCRIPTION_SECONDS,
  TRANSCRIPTION_OVERRUN_SECONDS,
  TRANSCRIPTION_WINDOW_MS,
  VOICE_RECORDING_STT_MODEL_ID,
  VOICE_STT_MODEL,
} from "@/server/modules/voice/voice-config";

export type TranscribeVoiceSessionInput = {
  userId: string;
  sessionId: string;
  /** The whole recording, G.711 mu-law mono at the session's sample rate. */
  audio: Uint8Array;
  /** Injectable clock for tests. */
  now?: Date;
};

export type TranscribeVoiceSessionResult =
  | { status: "transcribed"; text: string; seconds: number }
  | { status: "rate_limited"; retryAfterSeconds: number }
  /** Missing, another user's, or too old to take a recording. */
  | { status: "not_found" }
  | { status: "audio_too_short"; seconds: number }
  | { status: "audio_too_long"; seconds: number }
  | { status: "upstream_failed"; seconds: number };

/**
 * Turns a finished recording into text, for a dictation whose live stream could
 * not be used. It takes the session the live dictation was started with, so the
 * daily allowance covers it: the recording may not run past the reservation,
 * and its length is recorded like a `finish` (one conditional UPDATE, so it
 * never raises the usage and a later `finish` changes nothing). Repeating it is
 * allowed, within its own rate limit. Free: nothing is charged.
 */
export const transcribeVoiceSession = async ({
  userId,
  sessionId,
  audio,
  now = new Date(),
}: TranscribeVoiceSessionInput): Promise<TranscribeVoiceSessionResult> => {
  const limit = await checkVoiceTranscriptionRateLimit(userId);
  if (!limit.success) {
    return {
      status: "rate_limited",
      retryAfterSeconds: getRateLimitResetSeconds(limit.reset),
    };
  }

  const session = await getVoiceSessionOfUser({ sessionId, userId });
  if (
    !session ||
    now.getTime() - session.createdAt.getTime() > TRANSCRIPTION_WINDOW_MS
  ) {
    return { status: "not_found" };
  }

  // One byte is one sample.
  const seconds = audio.length / VOICE_STT_MODEL.sampleRateHz;
  if (seconds < MIN_TRANSCRIPTION_SECONDS) {
    return { status: "audio_too_short", seconds };
  }
  if (seconds > session.reservedSeconds + TRANSCRIPTION_OVERRUN_SECONDS) {
    return { status: "audio_too_long", seconds };
  }

  const transcription = await transcribeRecording({
    modelId: VOICE_RECORDING_STT_MODEL_ID,
    wav: muLawToWav(audio, VOICE_STT_MODEL.sampleRateHz),
  });
  if (transcription.status === "failed") {
    return { status: "upstream_failed", seconds };
  }

  await markVoiceSessionFinished({
    sessionId,
    userId,
    durationMs: Math.round(seconds * 1000),
  });

  return { status: "transcribed", text: transcription.text, seconds };
};
