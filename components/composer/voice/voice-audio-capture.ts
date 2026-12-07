import { clientLog } from "@/lib/client-logger";

const WORKLET_URL = "/voice/pcm-worklet.js";
const WORKLET_NAME = "pcm-worklet";
/** How long to wait for the worklet to hand over its last partial chunk. */
const FLUSH_TIMEOUT_MS = 300;

type WorkletMessage =
  | { type: "chunk"; pcm: ArrayBuffer; level: number }
  | { type: "flushed" };

/** The microphone as a stream of raw PCM16 little-endian mono audio. */
export type AudioCapture = {
  /**
   * A stream of audio at `targetSampleRateHz`. The first call also starts the
   * worklet's output; audio heard before it is included (it is kept until then).
   * A second call (a retry on a new session) replays what the first one got
   * before its connection opened.
   */
  openStream: (targetSampleRateHz: number) => ReadableStream<Uint8Array>;
  /** The gateway answered: the replay copy for a retry is no longer needed. */
  markStreamOpened: () => void;
  /** Hands over the last audio and closes the stream: the session then ends. */
  finishStream: () => Promise<void>;
  /** Stops the microphone and closes the audio context. Safe to call twice. */
  release: () => void;
};

type StartAudioCaptureOptions = {
  /** Created inside the click handler: iOS only allows that. */
  audioContext: AudioContext;
  /** RMS of each ~100 ms chunk, 0..1. */
  onLevel: (level: number) => void;
  /** The microphone was unplugged or the system took the audio away. */
  onEnded: () => void;
};

/**
 * Opens the microphone and routes it through the PCM worklet. Rejects with the
 * `getUserMedia` / `addModule` error; nothing stays open then.
 */
export const startAudioCapture = async ({
  audioContext,
  onLevel,
  onEnded,
}: StartAudioCaptureOptions): Promise<AudioCapture> => {
  const mediaStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  const stopTracks = () => {
    for (const track of mediaStream.getTracks()) {
      track.stop();
    }
  };

  let workletNode: AudioWorkletNode;
  try {
    await audioContext.audioWorklet.addModule(WORKLET_URL);
    workletNode = new AudioWorkletNode(audioContext, WORKLET_NAME, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
  } catch (error) {
    stopTracks();
    throw error;
  }

  const source = audioContext.createMediaStreamSource(mediaStream);
  // Some browsers run a node only while its output reaches the destination;
  // a zero gain keeps the microphone out of the speakers.
  const silencer = audioContext.createGain();
  silencer.gain.value = 0;
  source.connect(workletNode);
  workletNode.connect(silencer);
  silencer.connect(audioContext.destination);

  let isReleased = false;
  let streamController: ReadableStreamDefaultController<Uint8Array> | null =
    null;
  let replayHistory: Uint8Array[] = [];
  let replayRateHz: number | null = null;
  let isRecordingHistory = true;
  let resolveFlush: (() => void) | null = null;
  let isStreamClosed = false;

  const handleEnded = () => {
    if (!isReleased) {
      onEnded();
    }
  };
  for (const track of mediaStream.getAudioTracks()) {
    track.addEventListener("ended", handleEnded);
  }
  audioContext.onstatechange = () => {
    if (
      (audioContext.state as string) === "interrupted" ||
      audioContext.state === "closed"
    ) {
      handleEnded();
    }
  };

  workletNode.port.onmessage = (event: MessageEvent<WorkletMessage>) => {
    const message = event.data;
    if (message.type === "flushed") {
      resolveFlush?.();
      return;
    }
    const chunk = new Uint8Array(message.pcm);
    onLevel(message.level);
    if (isRecordingHistory) {
      replayHistory.push(chunk);
    }
    if (streamController && !isStreamClosed) {
      streamController.enqueue(chunk);
    }
  };

  const closeStream = () => {
    if (isStreamClosed || !streamController) {
      return;
    }
    isStreamClosed = true;
    streamController.close();
  };

  return {
    openStream: (targetSampleRateHz) => {
      const shouldReplay =
        replayRateHz === targetSampleRateHz && replayHistory.length > 0;
      if (replayRateHz !== targetSampleRateHz) {
        replayHistory = [];
      }
      replayRateHz = targetSampleRateHz;
      isStreamClosed = false;
      const replay = shouldReplay ? [...replayHistory] : [];

      return new ReadableStream<Uint8Array>({
        start: (controller) => {
          streamController = controller;
          for (const chunk of replay) {
            controller.enqueue(chunk);
          }
          workletNode.port.postMessage({
            type: "config",
            targetSampleRateHz,
          });
        },
      });
    },
    markStreamOpened: () => {
      isRecordingHistory = false;
      replayHistory = [];
    },
    finishStream: () =>
      new Promise<void>((resolve) => {
        const settle = () => {
          clearTimeout(timeoutId);
          resolveFlush = null;
          closeStream();
          resolve();
        };
        const timeoutId = setTimeout(settle, FLUSH_TIMEOUT_MS);
        resolveFlush = settle;
        workletNode.port.postMessage({ type: "flush" });
      }),
    release: () => {
      if (isReleased) {
        return;
      }
      isReleased = true;
      workletNode.port.onmessage = null;
      audioContext.onstatechange = null;
      source.disconnect();
      workletNode.disconnect();
      stopTracks();
      closeStream();
      if (audioContext.state !== "closed") {
        audioContext.close().catch((error: unknown) => {
          clientLog.error("Voice: closing the audio context failed", {
            name: error instanceof Error ? error.name : "unknown",
          });
        });
      }
    },
  };
};
