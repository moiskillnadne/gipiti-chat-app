import { clientLog } from "@/lib/client-logger";

const WORKLET_URL = "/voice/pcm-worklet.js";
const WORKLET_NAME = "pcm-worklet";
/** How long to wait for the worklet to hand over its last partial chunk. */
const FLUSH_TIMEOUT_MS = 300;
/**
 * The whole recording is kept up to this size: 190 s of PCM16 at 24 kHz, a
 * little over the longest recording, so memory stays bounded.
 */
const MAX_RECORDED_BYTES = 9_120_000;

type WorkletMessage =
  | { type: "chunk"; pcm: ArrayBuffer; level: number }
  | { type: "flushed" };

/** Everything heard so far, as raw PCM16 little-endian mono audio. */
export type VoiceRecording = {
  pcm: Uint8Array;
  sampleRateHz: number;
};

/** The microphone as a stream of raw PCM16 little-endian mono audio. */
export type AudioCapture = {
  /**
   * A stream of audio at `targetSampleRateHz`. The first call gets what was
   * heard before it; a second call (a retry on a new session) replays what the
   * first one got before its connection opened.
   */
  openStream: (targetSampleRateHz: number) => ReadableStream<Uint8Array>;
  /** The gateway answered: the replay copy for a retry is no longer needed. */
  markStreamOpened: () => void;
  /** The whole recording; empty after `release`. */
  getRecording: () => VoiceRecording;
  /** Hands over the last audio and closes the stream: the session then ends. */
  finishStream: () => Promise<void>;
  /** Stops the microphone and closes the audio context. Safe to call twice. */
  release: () => void;
};

type StartAudioCaptureOptions = {
  /** Created inside the click handler: iOS only allows that. */
  audioContext: AudioContext;
  /** The rate to record at until a stream asks for another. */
  sampleRateHz: number;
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
  sampleRateHz,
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

  let workletNode: AudioWorkletNode | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let silencer: GainNode | null = null;
  try {
    await audioContext.audioWorklet.addModule(WORKLET_URL);
    workletNode = new AudioWorkletNode(audioContext, WORKLET_NAME, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    source = audioContext.createMediaStreamSource(mediaStream);
    // Some browsers run a node only while its output reaches the destination;
    // a zero gain keeps the microphone out of the speakers.
    silencer = audioContext.createGain();
    silencer.gain.value = 0;
    source.connect(workletNode);
    workletNode.connect(silencer);
    silencer.connect(audioContext.destination);
    // iOS may leave a context created in a handler suspended.
    if (audioContext.state !== "running") {
      await audioContext.resume();
    }
  } catch (error) {
    source?.disconnect();
    workletNode?.disconnect();
    silencer?.disconnect();
    stopTracks();
    throw error;
  }
  const connectedWorklet = workletNode;
  const connectedSource = source;

  let isReleased = false;
  let streamController: ReadableStreamDefaultController<Uint8Array> | null =
    null;
  let replayHistory: Uint8Array[] = [];
  let replayRateHz = sampleRateHz;
  let isRecordingHistory = true;
  let recordedChunks: Uint8Array[] = [];
  let recordedBytes = 0;
  let resolveFlush: (() => void) | null = null;
  let flushed: Promise<void> | null = null;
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

  connectedWorklet.port.onmessage = (event: MessageEvent<WorkletMessage>) => {
    const message = event.data;
    if (message.type === "flushed") {
      resolveFlush?.();
      return;
    }
    const chunk = new Uint8Array(message.pcm);
    onLevel(message.level);
    if (recordedBytes + chunk.byteLength <= MAX_RECORDED_BYTES) {
      recordedChunks.push(chunk);
      recordedBytes += chunk.byteLength;
    }
    if (isRecordingHistory) {
      replayHistory.push(chunk);
    }
    if (streamController && !isStreamClosed) {
      try {
        streamController.enqueue(chunk);
      } catch {
        // The consumer cancelled or errored the stream: nothing to deliver to.
        isStreamClosed = true;
      }
    }
  };

  const clearRecording = () => {
    recordedChunks = [];
    recordedBytes = 0;
  };
  // Recording starts now, not with the first stream: a session that never
  // starts still leaves the whole recording.
  connectedWorklet.port.postMessage({
    type: "config",
    targetSampleRateHz: sampleRateHz,
  });

  const closeStream = () => {
    if (isStreamClosed || !streamController) {
      return;
    }
    isStreamClosed = true;
    try {
      streamController.close();
    } catch {
      // Already closed or cancelled by the consumer.
    }
  };

  return {
    openStream: (targetSampleRateHz) => {
      const shouldReplay =
        replayRateHz === targetSampleRateHz && replayHistory.length > 0;
      if (replayRateHz !== targetSampleRateHz) {
        replayHistory = [];
        clearRecording();
      }
      replayRateHz = targetSampleRateHz;
      isStreamClosed = false;
      const replay = shouldReplay ? [...replayHistory] : [];

      let ownController: ReadableStreamDefaultController<Uint8Array> | null =
        null;

      return new ReadableStream<Uint8Array>({
        start: (controller) => {
          ownController = controller;
          streamController = controller;
          for (const chunk of replay) {
            controller.enqueue(chunk);
          }
          connectedWorklet.port.postMessage({
            type: "config",
            targetSampleRateHz,
          });
        },
        // The gateway cancels the stream on abort, error or before a retry.
        cancel: () => {
          // A late cancel of an old stream must not close the newer one.
          if (streamController === ownController) {
            isStreamClosed = true;
          }
        },
      });
    },
    markStreamOpened: () => {
      isRecordingHistory = false;
      replayHistory = [];
    },
    getRecording: () => {
      const pcm = new Uint8Array(recordedBytes);
      let offset = 0;
      for (const chunk of recordedChunks) {
        pcm.set(chunk, offset);
        offset += chunk.byteLength;
      }

      return { pcm, sampleRateHz: replayRateHz };
    },
    finishStream: () => {
      // One flush per capture: the fallback awaits the same one.
      flushed ??= new Promise<void>((resolve) => {
        const settle = () => {
          clearTimeout(timeoutId);
          resolveFlush = null;
          closeStream();
          resolve();
        };
        const timeoutId = setTimeout(settle, FLUSH_TIMEOUT_MS);
        resolveFlush = settle;
        connectedWorklet.port.postMessage({ type: "flush" });
      });

      return flushed;
    },
    release: () => {
      if (isReleased) {
        return;
      }
      isReleased = true;
      connectedWorklet.port.onmessage = null;
      clearRecording();
      replayHistory = [];
      audioContext.onstatechange = null;
      connectedSource.disconnect();
      connectedWorklet.disconnect();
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
