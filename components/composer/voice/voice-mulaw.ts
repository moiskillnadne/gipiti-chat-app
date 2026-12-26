const BIAS = 0x84;
const MAX_MAGNITUDE = 32_635;
const HIGHEST_SEGMENT = 7;

const encodeSample = (sample: number): number => {
  const sign = sample < 0 ? 0x80 : 0;
  const magnitude = Math.min(Math.abs(sample), MAX_MAGNITUDE) + BIAS;
  let exponent = HIGHEST_SEGMENT;
  for (let mask = 0x40_00; (magnitude & mask) === 0 && exponent > 0; ) {
    mask >>= 1;
    exponent -= 1;
  }
  const mantissa = (magnitude >> (exponent + 3)) & 0x0f;

  return ~(sign | (exponent << 4) | mantissa) & 0xff;
};

/**
 * PCM16 little-endian audio as G.711 mu-law, one byte per sample: half the
 * size, so the longest recording fits one request.
 */
export const encodePcm16ToMuLaw = (
  pcm: Uint8Array
): Uint8Array<ArrayBuffer> => {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const encoded = new Uint8Array(Math.floor(pcm.byteLength / 2));
  for (let index = 0; index < encoded.length; index += 1) {
    encoded[index] = encodeSample(view.getInt16(index * 2, true));
  }

  return encoded;
};
