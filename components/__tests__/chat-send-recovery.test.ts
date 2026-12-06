import { describe, expect, it } from "vitest";

import type { Attachment } from "@/lib/types";

import type { ChatErrorKind } from "../chat-error-view";
import {
  decideSendRecovery,
  extractAttachments,
  extractMessageText,
  hasEmptyComposer,
  type OutgoingMessage,
  type PendingSubmission,
  type SendRecoveryInput,
} from "../chat-send-recovery";

const pendingSubmission: PendingSubmission = {
  messageId: "message-1",
  text: "привет",
  attachments: [
    { name: "a.png", url: "https://x/a.png", contentType: "image/png" },
  ],
  wasChatEmpty: true,
};

const decide = (overrides: Partial<SendRecoveryInput>) =>
  decideSendRecovery({
    errorKind: "network",
    hasStreamStarted: false,
    responseStatus: null,
    pending: pendingSubmission,
    isComposerEmpty: true,
    ...overrides,
  });

const ALL_KINDS: ChatErrorKind[] = [
  "quota",
  "gateway_card",
  "chat_sdk",
  "network",
  "connection_lost",
  "http",
  "stream",
  "unknown",
];
const UNDONE_KINDS: ChatErrorKind[] = [
  "chat_sdk",
  "network",
  "http",
  "unknown",
];
const TOOK_THE_TURN_KINDS: ChatErrorKind[] = [
  "quota",
  "gateway_card",
  "stream",
  "connection_lost",
];

describe("decideSendRecovery", () => {
  it.each([null, 400, 401, 403, 429])(
    "undoes a new submit refused before the save (status %s)",
    (responseStatus) => {
      for (const errorKind of UNDONE_KINDS) {
        expect(decide({ errorKind, responseStatus })).toEqual({
          shouldUndo: true,
          messageId: "message-1",
          restore: {
            text: pendingSubmission.text,
            attachments: pendingSubmission.attachments,
          },
          isChatEmptyAgain: true,
        });
      }
    }
  );

  it.each([500, 502, 503, 504, 200])(
    "never undoes when the server may have saved the turn (status %s)",
    (responseStatus) => {
      for (const errorKind of ALL_KINDS) {
        expect(decide({ errorKind, responseStatus })).toEqual({
          shouldUndo: false,
        });
      }
    }
  );

  it.each(TOOK_THE_TURN_KINDS)(
    "never undoes when the server took the turn (%s)",
    (errorKind) => {
      for (const responseStatus of [null, 400, 429]) {
        expect(decide({ errorKind, responseStatus })).toEqual({
          shouldUndo: false,
        });
      }
    }
  );

  it.each(ALL_KINDS)(
    "never undoes once a stream part arrived (%s)",
    (errorKind) => {
      expect(decide({ errorKind, hasStreamStarted: true })).toEqual({
        shouldUndo: false,
      });
    }
  );

  it.each(ALL_KINDS)(
    "never undoes a regenerate, edit re-send or resume (no pending) (%s)",
    (errorKind) => {
      expect(decide({ errorKind, pending: null })).toEqual({
        shouldUndo: false,
      });
    }
  );

  it("leaves the message alone when the composer has new typing", () => {
    expect(decide({ isComposerEmpty: false })).toEqual({ shouldUndo: false });
  });

  it("keeps the chat non-empty when the failed message was not the first", () => {
    expect(
      decide({ pending: { ...pendingSubmission, wasChatEmpty: false } })
    ).toMatchObject({ shouldUndo: true, isChatEmptyAgain: false });
  });
});

describe("message helpers", () => {
  const parts = [
    {
      type: "file",
      url: "https://x/a.png",
      filename: "a.png",
      name: "a.png",
      size: 1234,
      mediaType: "image/png",
    },
    {
      type: "file",
      url: "https://x/b.pdf",
      name: "b.pdf",
      mediaType: "application/pdf",
    },
    { type: "text", text: "привет" },
    { type: "text", text: " мир" },
  ] as unknown as OutgoingMessage["parts"];

  it("joins the text parts", () => {
    expect(extractMessageText(parts)).toBe("привет мир");
  });

  it("maps file parts back to attachments, keeping size and falling back to name", () => {
    const expected: Attachment[] = [
      {
        name: "a.png",
        url: "https://x/a.png",
        contentType: "image/png",
        size: 1234,
      },
      { name: "b.pdf", url: "https://x/b.pdf", contentType: "application/pdf" },
    ];

    expect(extractAttachments(parts)).toEqual(expected);
  });

  it("knows an empty composer", () => {
    expect(hasEmptyComposer("", [])).toBe(true);
    expect(hasEmptyComposer("a", [])).toBe(false);
    expect(hasEmptyComposer("", [pendingSubmission.attachments[0]])).toBe(
      false
    );
  });
});
