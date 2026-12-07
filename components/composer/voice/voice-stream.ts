import type { TranscriptionStreamPart } from "ai-v7";
import type { VoiceTranscriptEvent } from "./voice-transcript";

/** What the server gave for one recording (a subset of `VoiceSessionDto`). */
export type VoiceStreamSession = {
  token: string;
  model: string;
  sampleRateHz: number;
};

type ConsumeTranscriptionStreamOptions = {
  session: VoiceStreamSession;
  /** Raw PCM16 little-endian mono at `session.sampleRateHz`; closing it ends the session. */
  audio: ReadableStream<Uint8Array>;
  abortSignal: AbortSignal;
  /** The gateway answered (any part but an error): the connection is open. */
  onOpen: () => void;
  onTranscriptEvent: (event: VoiceTranscriptEvent) => void;
};

const toTranscriptEvent = (
  part: TranscriptionStreamPart
): VoiceTranscriptEvent | null => {
  switch (part.type) {
    case "transcript-delta":
      return { type: "delta", delta: part.delta };
    case "transcript-partial":
      return { type: "partial", text: part.text };
    case "transcript-final":
      return { type: "final", text: part.text };
    default:
      return null;
  }
};

/**
 * Streams the audio to the gateway's speech-to-text and reports the transcript
 * as it comes. The AI SDK 7 alias is loaded here, on the first use, so its
 * ~84 KB (gzip) stay out of the chat bundle. Resolves when the session ends;
 * throws the gateway's error otherwise.
 */
export const consumeTranscriptionStream = async ({
  session,
  audio,
  abortSignal,
  onOpen,
  onTranscriptEvent,
}: ConsumeTranscriptionStreamOptions): Promise<void> => {
  const { createGateway, streamTranscription } = await import("ai-v7");
  const result = streamTranscription({
    model: createGateway({ apiKey: session.token }).transcription(
      session.model
    ),
    audio,
    inputAudioFormat: { type: "audio/pcm", rate: session.sampleRateHz },
    abortSignal,
  });

  for await (const part of result.fullStream) {
    if (part.type === "error") {
      throw part.error;
    }
    onOpen();
    const event = toTranscriptEvent(part);
    if (event) {
      onTranscriptEvent(event);
    }
  }
};
