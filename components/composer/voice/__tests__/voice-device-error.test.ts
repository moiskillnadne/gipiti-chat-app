import { describe, expect, it } from "vitest";
import { classifyMicrophoneError } from "../voice-device-error";

const domError = (name: string) => Object.assign(new Error(name), { name });

describe("classifyMicrophoneError", () => {
  it.each([
    ["NotAllowedError", "permission_denied"],
    ["NotFoundError", "no_device"],
    ["NotReadableError", "device_busy"],
    ["SomethingElse", "unknown"],
  ])("maps %s to %s", (name, expected) => {
    expect(classifyMicrophoneError(domError(name))).toBe(expected);
  });

  it("treats a non-error value as unknown", () => {
    expect(classifyMicrophoneError("boom")).toBe("unknown");
  });
});
