import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startAudioCapture } from "@/components/composer/voice/voice-audio-capture";

vi.mock("@/lib/client-logger", () => ({
  clientLog: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const RATE_HZ = 24_000;

type Port = {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage: (message: { type: string }) => void;
};

const node = { connect: vi.fn(), disconnect: vi.fn() };
const posted: unknown[] = [];
let port: Port;

/** What the worklet posts for a chunk of audio. */
const hear = (...bytes: number[]): void =>
  port.onmessage?.({
    data: { type: "chunk", pcm: new Uint8Array(bytes).buffer, level: 0.5 },
  });

const capture = () =>
  startAudioCapture({
    audioContext: {
      state: "running",
      audioWorklet: { addModule: vi.fn() },
      createMediaStreamSource: () => node,
      createGain: () => ({ ...node, gain: { value: 1 } }),
      close: vi.fn(() => Promise.resolve()),
    } as unknown as AudioContext,
    sampleRateHz: RATE_HZ,
    onLevel: vi.fn(),
    onEnded: vi.fn(),
  });

const readChunks = async (
  stream: ReadableStream<Uint8Array>,
  count: number
): Promise<number[]> => {
  const reader = stream.getReader();
  const heard: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const { value } = await reader.read();
    heard.push(...(value ?? []));
  }
  reader.releaseLock();

  return heard;
};

describe("startAudioCapture", () => {
  beforeEach(() => {
    posted.length = 0;
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: () =>
          Promise.resolve({ getTracks: () => [], getAudioTracks: () => [] }),
      },
    });
    vi.stubGlobal(
      "AudioWorkletNode",
      class {
        connect = node.connect;
        disconnect = node.disconnect;
        port: Port = {
          onmessage: null,
          postMessage: (message) => {
            posted.push(message);
            if (message.type === "flush") {
              this.port.onmessage?.({ data: { type: "flushed" } });
            }
          },
        };

        constructor() {
          port = this.port;
        }
      }
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("records before any stream, and the first stream gets it all", async () => {
    const audio = await capture();
    hear(1, 2);

    const stream = audio.openStream(RATE_HZ);

    expect(posted[0]).toEqual({
      type: "config",
      targetSampleRateHz: RATE_HZ,
    });
    expect(await readChunks(stream, 1)).toEqual([1, 2]);
    expect([...audio.getRecording().pcm]).toEqual([1, 2]);
  });

  it("keeps the whole recording after the stream opened, and replays none of it", async () => {
    const audio = await capture();
    audio.openStream(RATE_HZ);
    hear(1, 2);
    audio.markStreamOpened();
    hear(3, 4);

    const second = audio.openStream(RATE_HZ);
    hear(5, 6);

    expect(await readChunks(second, 1)).toEqual([5, 6]);
    expect(audio.getRecording()).toEqual({
      pcm: new Uint8Array([1, 2, 3, 4, 5, 6]),
      sampleRateHz: RATE_HZ,
    });
  });

  it("starts over when a session asks for another rate", async () => {
    const audio = await capture();
    hear(1, 2);

    audio.openStream(16_000);
    hear(3, 4);

    expect(audio.getRecording()).toEqual({
      pcm: new Uint8Array([3, 4]),
      sampleRateHz: 16_000,
    });
  });

  it("flushes once and frees the recording on release", async () => {
    const audio = await capture();
    hear(1, 2);

    await Promise.all([audio.finishStream(), audio.finishStream()]);
    audio.release();

    expect(posted).toEqual([
      { type: "config", targetSampleRateHz: RATE_HZ },
      { type: "flush" },
    ]);
    expect(audio.getRecording().pcm).toHaveLength(0);
  });
});
