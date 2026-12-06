import { describe, expect, it } from "vitest";

import {
  type ChatErrorPresentationInput,
  decideErrorPresentation,
  isExpectedResumeMiss,
} from "../chat-error-presentation";
import type { ChatErrorKind } from "../chat-error-view";

const decide = (overrides: Partial<ChatErrorPresentationInput> = {}) =>
  decideErrorPresentation({
    kind: "http",
    origin: "send",
    wasSendUndone: false,
    hasMessages: true,
    hasStreamStarted: false,
    ...overrides,
  });

const INLINE_KINDS: ChatErrorKind[] = [
  "stream",
  "connection_lost",
  "network",
  "http",
  "chat_sdk",
  "unknown",
];

describe("decideErrorPresentation", () => {
  it.each(INLINE_KINDS)(
    "shows %s inline while its message is in the list",
    (kind) => {
      expect(decide({ kind })).toBe("inline");
    }
  );

  it.each(INLINE_KINDS)(
    "shows %s as a toast when the send was undone",
    (kind) => {
      expect(decide({ kind, wasSendUndone: true })).toBe("toast");
    }
  );

  it("uses a toast when there is no message to attach the error to", () => {
    expect(decide({ hasMessages: false })).toBe("toast");
  });

  it("opens the dialog for quota", () => {
    expect(decide({ kind: "quota" })).toBe("dialog");
  });

  it.each([...INLINE_KINDS, "quota" as const])(
    "stays silent for a resume that failed before any part arrived (%s)",
    (kind) => {
      expect(decide({ kind, origin: "resume" })).toBe("silent");
    }
  );

  it("stays silent for a resume that found nothing, even after parts", () => {
    expect(
      decide({
        origin: "resume",
        hasStreamStarted: true,
        code: "not_found:stream",
      })
    ).toBe("silent");
  });

  it("shows a resume that failed after part of the answer arrived", () => {
    expect(
      decide({ kind: "stream", origin: "resume", hasStreamStarted: true })
    ).toBe("inline");
    expect(
      decide({
        kind: "connection_lost",
        origin: "resume",
        hasStreamStarted: true,
      })
    ).toBe("inline");
  });
});

describe("isExpectedResumeMiss", () => {
  it("is true for the not-found codes only", () => {
    expect(isExpectedResumeMiss("not_found:stream")).toBe(true);
    expect(isExpectedResumeMiss("not_found:chat")).toBe(true);
    expect(isExpectedResumeMiss("internal:chat")).toBe(false);
    expect(isExpectedResumeMiss(undefined)).toBe(false);
  });
});
