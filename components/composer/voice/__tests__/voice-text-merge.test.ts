import { describe, expect, it } from "vitest";
import {
  captureVoiceInsertionPoint,
  mergeVoiceResult,
  mergeVoiceText,
} from "../voice-text-merge";

const spoken = (committed: string, interim = "") => ({
  finalized: "",
  committed,
  interim,
});

describe("captureVoiceInsertionPoint", () => {
  it("uses the end of the text when the textarea had no focus", () => {
    const point = captureVoiceInsertionPoint("hello", null);

    expect(point).toEqual({ start: 5, end: 5 });
  });

  it("keeps the caret of a focused textarea", () => {
    const point = captureVoiceInsertionPoint("hello", { start: 2, end: 2 });

    expect(point).toEqual({ start: 2, end: 2 });
  });

  it("clamps a selection that is longer than the text", () => {
    const point = captureVoiceInsertionPoint("hi", { start: 1, end: 99 });

    expect(point).toEqual({ start: 1, end: 2 });
  });
});

describe("mergeVoiceText", () => {
  it("inserts into the middle with a space on both seams", () => {
    const result = mergeVoiceText({
      originalValue: "abcdef",
      insertion: { start: 3, end: 3 },
      transcript: spoken("привет"),
    });

    expect(result.value).toBe("abc привет def");
    expect(result.caret).toBe("abc привет".length);
  });

  it("adds no space after text that already ends with one", () => {
    const result = mergeVoiceText({
      originalValue: "Привет, ",
      insertion: { start: 8, end: 8 },
      transcript: spoken("мир"),
    });

    expect(result.value).toBe("Привет, мир");
  });

  it("appends at the end when there is no insertion point", () => {
    const result = mergeVoiceText({
      originalValue: "первое",
      insertion: null,
      transcript: spoken("второе"),
    });

    expect(result.value).toBe("первое второе");
    expect(result.caret).toBe(result.value.length);
  });

  it("puts the dictation into an empty composer without spaces", () => {
    const result = mergeVoiceText({
      originalValue: "",
      insertion: { start: 0, end: 0 },
      transcript: spoken("  привет"),
    });

    expect(result.value).toBe("привет");
  });

  it("replaces a selection", () => {
    const result = mergeVoiceText({
      originalValue: "one TWO three",
      insertion: { start: 4, end: 7 },
      transcript: spoken("2"),
    });

    expect(result.value).toBe("one 2 three");
  });

  it("splits the live text into ink and grey segments", () => {
    const result = mergeVoiceText({
      originalValue: "abc",
      insertion: { start: 3, end: 3 },
      transcript: spoken("при", "вет"),
    });

    expect(result.segments).toEqual({
      inkBefore: "abc ",
      committed: "при",
      interim: "вет",
      inkAfter: "",
    });
    expect(result.value).toBe("abc привет");
  });

  it("returns the original text for an empty dictation", () => {
    const result = mergeVoiceText({
      originalValue: "keep me",
      insertion: { start: 4, end: 4 },
      transcript: spoken("", "  "),
    });

    expect(result.value).toBe("keep me");
    expect(result.caret).toBe(4);
  });

  it("leaves the original value untouched, so a cancel can restore it", () => {
    const originalValue = "before after";
    mergeVoiceText({
      originalValue,
      insertion: { start: 6, end: 6 },
      transcript: spoken("дикт"),
    });

    expect(originalValue).toBe("before after");
  });
});

describe("mergeVoiceResult", () => {
  it("inserts at the captured caret while the text is unchanged", () => {
    const result = mergeVoiceResult({
      currentValue: "привет мир",
      startValue: "привет мир",
      insertion: { start: 6, end: 6 },
      text: "тёплый",
    });

    expect(result.value).toBe("привет тёплый мир");
    expect(result.caret).toBe(13);
  });

  it("adds to the end when the text changed since the dictation began", () => {
    const result = mergeVoiceResult({
      currentValue: "привет мир!",
      startValue: "привет мир",
      insertion: { start: 6, end: 6 },
      text: "тёплый",
    });

    expect(result.value).toBe("привет мир! тёплый");
  });

  it("merges into a saved draft of a chat the user has left", () => {
    const result = mergeVoiceResult({
      currentValue: "черновик",
      startValue: "черновик",
      insertion: { start: 8, end: 8 },
      text: " продолжение ",
    });

    expect(result.value).toBe("черновик продолжение");
  });

  it("leaves the draft unchanged for blank dictation", () => {
    const result = mergeVoiceResult({
      currentValue: "черновик",
      startValue: "черновик",
      insertion: { start: 8, end: 8 },
      text: "  ",
    });

    expect(result.value).toBe("черновик");
  });
});
