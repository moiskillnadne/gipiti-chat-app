import { describe, expect, it } from "vitest";
import {
  EMPTY_VOICE_TRANSCRIPT,
  getVoiceTranscriptText,
  reduceVoiceTranscript,
  type VoiceTranscript,
  type VoiceTranscriptEvent,
} from "../voice-transcript";

const play = (events: VoiceTranscriptEvent[]): VoiceTranscript =>
  events.reduce(reduceVoiceTranscript, EMPTY_VOICE_TRANSCRIPT);

describe("reduceVoiceTranscript", () => {
  it("shows a partial as the interim tail", () => {
    const transcript = play([{ type: "partial", text: "привет" }]);

    expect(transcript).toEqual({ committed: "", interim: "привет" });
  });

  it("replaces the previous partial with the next one", () => {
    const transcript = play([
      { type: "partial", text: "при" },
      { type: "partial", text: "привет ми" },
    ]);

    expect(transcript.interim).toBe("привет ми");
  });

  it("appends a delta to the committed text and clears the interim tail", () => {
    const transcript = play([
      { type: "partial", text: "привет ми" },
      { type: "delta", delta: "привет " },
    ]);

    expect(transcript).toEqual({ committed: "привет ", interim: "" });
  });

  it("keeps the tail that arrives after a delta in the same tick", () => {
    const transcript = play([
      { type: "delta", delta: "привет " },
      { type: "partial", text: "мир" },
    ]);

    expect(getVoiceTranscriptText(transcript)).toBe("привет мир");
  });

  it("accumulates several deltas", () => {
    const transcript = play([
      { type: "delta", delta: "раз " },
      { type: "delta", delta: "два " },
    ]);

    expect(transcript.committed).toBe("раз два ");
  });

  it("replaces everything with the final text", () => {
    const transcript = play([
      { type: "delta", delta: "раз " },
      { type: "partial", text: "дв" },
      { type: "final", text: "раз два." },
    ]);

    expect(transcript).toEqual({ committed: "раз два.", interim: "" });
  });
});
