import { describe, expect, it } from "vitest";

import { muLawToWav } from "@/server/modules/voice/voice-audio";

const readSamples = (wav: Uint8Array): number[] => {
  const view = Buffer.from(wav.buffer, wav.byteOffset, wav.byteLength);

  return Array.from({ length: (view.length - 44) / 2 }, (_value, index) =>
    view.readInt16LE(44 + index * 2)
  );
};

describe("muLawToWav", () => {
  it("decodes the G.711 reference codes", () => {
    const wav = muLawToWav(
      new Uint8Array([0xff, 0x7f, 0x80, 0x00, 0xf0, 0x70]),
      24_000
    );

    expect(readSamples(wav)).toEqual([0, 0, 32_124, -32_124, 120, -120]);
  });

  it("writes a mono PCM16 header for the sample rate", () => {
    const wav = Buffer.from(muLawToWav(new Uint8Array(3), 24_000));

    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.toString("ascii", 8, 16)).toBe("WAVEfmt ");
    expect(wav.readUInt32LE(4)).toBe(wav.length - 8);
    expect(wav.readUInt16LE(20)).toBe(1);
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt32LE(24)).toBe(24_000);
    expect(wav.readUInt32LE(28)).toBe(48_000);
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.readUInt32LE(40)).toBe(6);
  });
});
