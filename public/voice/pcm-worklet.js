// biome-ignore-all lint/correctness/noUndeclaredVariables: AudioWorkletGlobalScope provides these
/**
 * AudioWorklet for voice dictation. Plain JS: it is loaded by the browser as is,
 * with `audioWorklet.addModule("/voice/pcm-worklet.js")`.
 *
 * Takes the microphone at the device's native rate (`sampleRate`), downmixes to
 * mono, resamples linearly to the session's rate and posts raw PCM16
 * little-endian chunks of about 100 ms plus the RMS level of each chunk.
 *
 * The target rate is known only after the server has opened the session, so
 * until a `{ type: "config", targetSampleRateHz }` message arrives the input is
 * kept (at most MAX_PENDING_SECONDS): the first words are not lost.
 *
 * Messages out:
 *   { type: "chunk", pcm: ArrayBuffer, level: number }   level is RMS, 0..1
 *   { type: "flushed" }                                   after a "flush" request
 */

const CHUNK_SECONDS = 0.1;
const MAX_PENDING_SECONDS = 10;

class PcmWorkletProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = null;
    this.input = new Float32Array(0);
    // Position of the next output sample inside `input`, in input samples.
    this.readPosition = 0;
    this.chunk = null;
    this.chunkFill = 0;
    this.chunkEnergy = 0;
    this.port.onmessage = (event) => this.handleMessage(event.data);
  }

  handleMessage(message) {
    if (message.type === "config") {
      if (this.targetRate !== message.targetSampleRateHz) {
        this.targetRate = message.targetSampleRateHz;
        this.chunk = new Int16Array(
          Math.round(this.targetRate * CHUNK_SECONDS)
        );
        this.chunkFill = 0;
        this.chunkEnergy = 0;
      }
      this.drain();
    } else if (message.type === "flush") {
      this.drain();
      this.emitChunk(true);
      this.port.postMessage({ type: "flushed" });
    }
  }

  process(inputs) {
    const channels = inputs[0];
    if (!channels || channels.length === 0) {
      return true;
    }
    const frameCount = channels[0].length;
    const mono = new Float32Array(frameCount);
    for (const channel of channels) {
      for (let index = 0; index < frameCount; index += 1) {
        mono[index] += channel[index] / channels.length;
      }
    }
    this.append(mono);
    this.drain();
    return true;
  }

  append(samples) {
    const merged = new Float32Array(this.input.length + samples.length);
    merged.set(this.input);
    merged.set(samples, this.input.length);
    const maxPending = Math.round(sampleRate * MAX_PENDING_SECONDS);
    if (this.targetRate === null && merged.length > maxPending) {
      this.input = merged.slice(merged.length - maxPending);
      return;
    }
    this.input = merged;
  }

  drain() {
    if (this.targetRate === null) {
      return;
    }
    const step = sampleRate / this.targetRate;
    while (this.readPosition + 1 < this.input.length) {
      const lowIndex = Math.floor(this.readPosition);
      const fraction = this.readPosition - lowIndex;
      const sample =
        this.input[lowIndex] * (1 - fraction) +
        this.input[lowIndex + 1] * fraction;
      this.pushSample(sample);
      this.readPosition += step;
    }
    // Drop what has been consumed, keep the sample the next read starts from.
    const consumed = Math.floor(this.readPosition);
    if (consumed > 0) {
      this.input = this.input.slice(consumed);
      this.readPosition -= consumed;
    }
  }

  pushSample(sample) {
    const clamped = Math.max(-1, Math.min(1, sample));
    this.chunk[this.chunkFill] =
      clamped < 0 ? clamped * 0x80_00 : clamped * 0x7f_ff;
    this.chunkEnergy += clamped * clamped;
    this.chunkFill += 1;
    if (this.chunkFill === this.chunk.length) {
      this.emitChunk(false);
    }
  }

  emitChunk(isPartial) {
    if (this.chunkFill === 0) {
      return;
    }
    const sampleCount = this.chunkFill;
    const pcm = isPartial
      ? this.chunk.slice(0, sampleCount)
      : this.chunk.slice();
    const level = Math.sqrt(this.chunkEnergy / sampleCount);
    this.port.postMessage({ type: "chunk", pcm: pcm.buffer, level }, [
      pcm.buffer,
    ]);
    this.chunkFill = 0;
    this.chunkEnergy = 0;
  }
}

registerProcessor("pcm-worklet", PcmWorkletProcessor);
