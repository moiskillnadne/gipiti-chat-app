import { describe, expect, it } from "vitest";

import { FALLBACK_SAMPLE_RATE_HZ } from "@/components/composer/voice/voice-fallback";
import { encodePcm16ToMuLaw } from "@/components/composer/voice/voice-mulaw";
import { FALLBACK_MAX_RECORDING_SECONDS } from "@/components/composer/voice/voice-run";
import { muLawToWav } from "@/server/modules/voice/voice-audio";
import {
  MAX_RECORDING_SECONDS,
  VOICE_STT_MODEL,
} from "@/server/modules/voice/voice-config";

const toPcm = (samples: number[]): Uint8Array => {
  const pcm = Buffer.alloc(samples.length * 2);
  for (const [index, sample] of samples.entries()) {
    pcm.writeInt16LE(sample, index * 2);
  }

  return pcm;
};

describe("encodePcm16ToMuLaw", () => {
  it("encodes the G.711 reference samples", () => {
    const encoded = encodePcm16ToMuLaw(toPcm([0, 32_767, -32_768, 120, -120]));

    expect([...encoded]).toEqual([0xff, 0x80, 0x00, 0xf0, 0x70]);
  });

  it("survives the server's decoding within mu-law's precision", () => {
    const samples = Array.from(
      { length: 601 },
      (_value, index) => (index - 300) * 109
    );

    const wav = Buffer.from(
      muLawToWav(encodePcm16ToMuLaw(toPcm(samples)), FALLBACK_SAMPLE_RATE_HZ)
    );

    for (const [index, sample] of samples.entries()) {
      const decoded = wav.readInt16LE(44 + index * 2);
      expect(Math.abs(decoded - sample)).toBeLessThanOrEqual(
        Math.max(Math.abs(sample) / 16, 8)
      );
    }
  });
});

describe("the fallback's client constants", () => {
  it("equal the server's", () => {
    expect(FALLBACK_SAMPLE_RATE_HZ).toBe(VOICE_STT_MODEL.sampleRateHz);
    expect(FALLBACK_MAX_RECORDING_SECONDS).toBe(MAX_RECORDING_SECONDS);
  });
});
