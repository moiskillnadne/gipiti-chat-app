import { oc } from "@orpc/contract";

import { callerAccess } from "@/server/api/_kit/caller-access";
import {
  notFoundError,
  unauthorizedError,
  upstreamError,
} from "@/server/api/_kit/common-errors";
import {
  finishVoiceSessionInputSchema,
  finishVoiceSessionOutputSchema,
  startVoiceSessionInputSchema,
  startVoiceSessionOutputSchema,
} from "@/server/api/v1/_schemas/voice-session";
import {
  voiceForbiddenWithReason,
  voiceTooManyRequestsWithReason,
} from "@/server/api/v1/_schemas/voice-session-errors";

const VOICE_SESSIONS_TAGS = ["voice-sessions"];

export const voiceSessionsContract = {
  start: oc
    .errors({
      ...unauthorizedError,
      ...voiceForbiddenWithReason,
      ...voiceTooManyRequestsWithReason,
      ...upstreamError,
    })
    .route({
      method: "POST",
      path: "/voice-sessions",
      spec: callerAccess("required"),
      successStatus: 201,
      summary: "Start a live voice dictation",
      description: [
        "Reserves up to 3 minutes from the account's daily allowance (60 minutes and 40 recordings per UTC day) and answers with a single-use `token` for the gateway's streaming transcription WebSocket. The audio goes straight to the gateway, never through this API. Free: nothing is charged. Call `POST /voice-sessions/{sessionId}/finish` when the recording ends.",
        "",
        "403 `email_not_verified`, 403 `voice_unavailable` (the feature is off for this account), 429 `rate_limited` (30 starts in 10 minutes, `data.retryAfterSeconds`), 429 `daily_limit_reached` (`data.resetAt`, `data.limitSeconds`; also when fewer than 10 seconds are left), 502 when the gateway could not issue a token (nothing is reserved, try again). Needs an access token or a browser session.",
      ].join("\n"),
      tags: VOICE_SESSIONS_TAGS,
    })
    .input(startVoiceSessionInputSchema)
    .output(startVoiceSessionOutputSchema),

  finish: oc
    .errors({
      ...unauthorizedError,
      ...voiceForbiddenWithReason,
      ...notFoundError,
    })
    .route({
      method: "POST",
      path: "/voice-sessions/{sessionId}/finish",
      spec: callerAccess("required"),
      summary: "Finish a live voice dictation",
      description: [
        "Reports how long the recording ran, which lowers what the day's allowance holds for it from the reservation to the real time (never above the reservation). Calling it again answers the same and changes nothing; it never gives back one of the day's 40 recordings. Send `durationMs: 0` when the connection never opened.",
        "",
        "404 for an unknown session, which is also the answer for one of another account.",
      ].join("\n"),
      tags: VOICE_SESSIONS_TAGS,
    })
    .input(finishVoiceSessionInputSchema)
    .output(finishVoiceSessionOutputSchema),
};
