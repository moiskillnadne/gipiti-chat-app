import "server-only";

import { resolveSttApiKey } from "./mint-token";

// Transcribes a finished recording through the AI SDK's gateway provider. The
// credential is the one that mints live tokens; without a key the SDK's default
// gateway is used, which signs in with the Vercel OIDC token. `ai` is loaded
// with a dynamic import for the reason given in `mint-token.ts`.

/** The v1 route lives 60 s (`app/api/v1/[[...rest]]/route.ts`). */
const TRANSCRIBE_TIMEOUT_MS = 50_000;

export type SttTranscription =
  /** `text` is empty when no speech was recognised. */
  { status: "transcribed"; text: string } | { status: "failed" };

/** The SDK throws this instead of answering with an empty text. */
const NO_TRANSCRIPT_ERROR_NAME = "AI_NoTranscriptGeneratedError";

/**
 * The text of a recording (a WAV file). A failure is a result, never a throw;
 * the log carries the error's name and message, never the audio or a text, and
 * the SDK's telemetry records neither.
 */
export const transcribeRecording = async ({
  modelId,
  wav,
}: {
  modelId: string;
  wav: Uint8Array;
}): Promise<SttTranscription> => {
  try {
    const { createGateway, gateway, transcribe } = await import("ai");
    const apiKey = resolveSttApiKey();
    const provider = apiKey ? createGateway({ apiKey }) : gateway;
    const { text } = await transcribe({
      model: provider.transcription(modelId),
      audio: wav,
      abortSignal: AbortSignal.timeout(TRANSCRIBE_TIMEOUT_MS),
      telemetry: { recordInputs: false, recordOutputs: false },
    });

    return { status: "transcribed", text };
  } catch (error) {
    if (error instanceof Error && error.name === NO_TRANSCRIPT_ERROR_NAME) {
      return { status: "transcribed", text: "" };
    }

    console.error("[gateway-stt] transcribing a recording failed", {
      modelId,
      errorName: error instanceof Error ? error.name : typeof error,
      errorMessage: error instanceof Error ? error.message : "unknown",
    });

    return { status: "failed" };
  }
};
