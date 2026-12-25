/** The speech-to-text model live dictation uses, and the audio it expects. */
export type VoiceSttModel = {
  /** The AI Gateway model id. */
  id: string;
  /** Sample rate of the raw PCM16 audio the client streams, in hertz. */
  sampleRateHz: number;
};

/** One config object, easy to change; the fallback is `google/gemini-3.5-transcribe-live` at 16 kHz. */
export const VOICE_STT_MODEL: VoiceSttModel = {
  id: "microsoft/mai-transcribe-2-streaming",
  sampleRateHz: 24_000,
};

/**
 * The model that transcribes a finished recording in one request, when the live
 * stream could not be used. It takes audio at `VOICE_STT_MODEL.sampleRateHz`.
 */
export const VOICE_RECORDING_STT_MODEL_ID = "microsoft/mai-transcribe-2";

/** A session takes its recording for this long after it started. */
export const TRANSCRIPTION_WINDOW_MS = 10 * 60 * 1000;

/** Anything shorter holds no word. */
export const MIN_TRANSCRIPTION_SECONDS = 0.3;

/** How far a recording may run past its reservation: the client's timer lags. */
export const TRANSCRIPTION_OVERRUN_SECONDS = 5;

/** The longest single recording; the client stops and finalizes there. */
export const MAX_RECORDING_SECONDS = 180;

/** Seconds of dictation one account may use per UTC day. */
export const DAILY_VOICE_SECONDS = 3600;

/** Recordings one account may start per UTC day, whatever their length. */
export const MAX_VOICE_SESSIONS_PER_DAY = 40;

/** A recording shorter than this is not worth starting: refused as the daily limit. */
export const MIN_SESSION_SECONDS = 10;

/** How long the single-use gateway token may be used to connect. */
export const TOKEN_TTL_SECONDS = 60;

/** The hourly cron deletes sessions older than this. */
export const VOICE_SESSION_RETENTION_DAYS = 30;

const MS_PER_DAY = 86_400_000;

/** Midnight UTC of the day `moment` falls in, and the next midnight. */
export const utcDayBounds = (
  moment: Date
): { dayStart: Date; resetAt: Date } => {
  const dayStart = new Date(
    Date.UTC(moment.getUTCFullYear(), moment.getUTCMonth(), moment.getUTCDate())
  );

  return { dayStart, resetAt: new Date(dayStart.getTime() + MS_PER_DAY) };
};
