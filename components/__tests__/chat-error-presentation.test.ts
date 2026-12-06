import { describe, expect, it } from "vitest";

import {
  type ChatErrorPresentationInput,
  decideErrorPresentation,
} from "../chat-error-presentation";
import type { ChatErrorKind } from "../chat-error-view";

const decide = (overrides: Partial<ChatErrorPresentationInput> = {}) =>
  decideErrorPresentation({
    kind: "http",
    wasSendUndone: false,
    hasMessages: true,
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
});
