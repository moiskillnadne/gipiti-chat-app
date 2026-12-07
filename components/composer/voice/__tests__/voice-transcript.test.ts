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

    expect(transcript).toEqual({
      finalized: "",
      committed: "",
      interim: "привет",
    });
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

    expect(transcript).toMatchObject({ committed: "привет ", interim: "" });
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

    expect(getVoiceTranscriptText(transcript)).toBe("раз два.");
  });
});

describe("reduceVoiceTranscript with a final", () => {
  it("replaces the settled text when the final continues it", () => {
    const transcript = play([
      { type: "delta", delta: "привет  мир" },
      { type: "partial", text: " как" },
      { type: "final", text: "привет мир как дела" },
    ]);

    expect(getVoiceTranscriptText(transcript)).toBe("привет мир как дела");
    expect(transcript.interim).toBe("");
  });

  it("replaces when nothing has settled yet", () => {
    const transcript = play([
      { type: "partial", text: "привет" },
      { type: "final", text: "привет мир" },
    ]);

    expect(getVoiceTranscriptText(transcript)).toBe("привет мир");
  });

  it("treats a final that does not continue the text as a finished segment", () => {
    const transcript = play([
      { type: "delta", delta: "первая" },
      { type: "final", text: "первая фраза" },
      { type: "delta", delta: "вторая" },
      { type: "final", text: "вторая фраза" },
    ]);

    expect(transcript).toEqual({
      finalized: "первая фраза вторая фраза",
      committed: "",
      interim: "",
    });
  });

  it("shows closed segments before the next segment's words", () => {
    const transcript = play([
      { type: "delta", delta: "раз" },
      { type: "final", text: "раз" },
      { type: "final", text: "два" },
      { type: "delta", delta: "три" },
      { type: "partial", text: " четыре" },
    ]);

    expect(getVoiceTranscriptText(transcript)).toBe("раз два три четыре");
  });

  it("treats a cumulative final with other case and punctuation as the whole text", () => {
    const transcript = play([
      { type: "final", text: "привет" },
      { type: "final", text: "Привет, мир" },
    ]);

    expect(getVoiceTranscriptText(transcript)).toBe("Привет, мир");
  });

  it("replaces deltas with a single final that punctuates them differently", () => {
    const transcript = play([
      { type: "delta", delta: "привет мир" },
      { type: "final", text: "Привет, мир." },
    ]);

    expect(getVoiceTranscriptText(transcript)).toBe("Привет, мир.");
  });
});
