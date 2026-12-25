const BYTES_PER_SAMPLE = 2;
const WAV_HEADER_BYTES = 44;
const MU_LAW_BIAS = 0x84;

/** One G.711 mu-law byte as a signed 16-bit sample. */
const decodeMuLawByte = (byte: number): number => {
  const inverted = ~byte & 0xff;
  const exponent = (inverted >> 4) & 0x07;
  const mantissa = inverted & 0x0f;
  const magnitude = (((mantissa << 3) + MU_LAW_BIAS) << exponent) - MU_LAW_BIAS;

  return inverted & 0x80 ? -magnitude : magnitude;
};

/**
 * A mono WAV file (PCM16) of a G.711 mu-law recording: what the transcription
 * model reads.
 */
export const muLawToWav = (
  audio: Uint8Array,
  sampleRateHz: number
): Uint8Array => {
  const dataBytes = audio.length * BYTES_PER_SAMPLE;
  const wav = Buffer.alloc(WAV_HEADER_BYTES + dataBytes);

  wav.write("RIFF", 0, "ascii");
  wav.writeUInt32LE(WAV_HEADER_BYTES - 8 + dataBytes, 4);
  wav.write("WAVE", 8, "ascii");
  wav.write("fmt ", 12, "ascii");
  wav.writeUInt32LE(16, 16); // size of the format chunk
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // one channel
  wav.writeUInt32LE(sampleRateHz, 24);
  wav.writeUInt32LE(sampleRateHz * BYTES_PER_SAMPLE, 28);
  wav.writeUInt16LE(BYTES_PER_SAMPLE, 32);
  wav.writeUInt16LE(BYTES_PER_SAMPLE * 8, 34);
  wav.write("data", 36, "ascii");
  wav.writeUInt32LE(dataBytes, 40);

  for (const [index, byte] of audio.entries()) {
    wav.writeInt16LE(
      decodeMuLawByte(byte),
      WAV_HEADER_BYTES + index * BYTES_PER_SAMPLE
    );
  }

  return wav;
};
