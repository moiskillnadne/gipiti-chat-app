import { api } from "@/client/shared/api/orpc-client";
import type { ApiOutputs } from "@/client/shared/api/types";

/** What `POST /voice-sessions` answers with. */
export type VoiceSessionDto = ApiOutputs["voiceSessions"]["start"];

/** What `POST /voice-sessions/{id}/finish` answers with. */
export type VoiceSessionFinishDto = ApiOutputs["voiceSessions"]["finish"];

/**
 * Reserves a recording and gets the single-use gateway token. Throws the API
 * error as is: `getVoiceErrorMessage` turns a refusal into a text.
 */
export const startVoiceSession = (): Promise<VoiceSessionDto> =>
  api.voiceSessions.start();

/** Reports how long the recording ran. Idempotent on the server. */
export const finishVoiceSession = (
  sessionId: string,
  durationMs: number
): Promise<VoiceSessionFinishDto> =>
  api.voiceSessions.finish({ sessionId, durationMs });

/**
 * Sends a whole recording (G.711 mu-law, mono, at the session's sample rate)
 * to be transcribed, for a dictation whose live stream could not be used.
 */
export const transcribeVoiceRecording = (
  sessionId: string,
  audio: Uint8Array<ArrayBuffer>,
  signal: AbortSignal
): Promise<ApiOutputs["voiceSessions"]["transcribe"]> =>
  api.voiceSessions.transcribe(
    {
      params: { sessionId },
      body: new File([audio], "recording.ulaw", {
        type: "application/octet-stream",
      }),
    },
    { signal }
  );

/**
 * The same call for a closing page. The oRPC client cannot set `keepalive`,
 * which lets the request outlive the page, so this one is a plain same-origin
 * `fetch` (the session cookie goes along). Never throws: the page is going away.
 */
export const finishVoiceSessionOnPageHide = (
  sessionId: string,
  durationMs: number
): void => {
  fetch(`/api/v1/voice-sessions/${encodeURIComponent(sessionId)}/finish`, {
    method: "POST",
    keepalive: true,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ durationMs }),
  }).catch(() => {
    // Nobody is left to tell. The reservation lapses with the day.
  });
};
