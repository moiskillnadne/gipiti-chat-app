import { beforeEach, describe, expect, it } from "vitest";
import type { Attachment } from "@/lib/types";
import {
  clearComposerAttachments,
  peekComposerAttachments,
  stashComposerAttachments,
} from "../composer-handoff";

const CHAT_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_CHAT_ID = "55555555-5555-4555-8555-555555555555";

const attachment: Attachment = {
  url: "https://example.test/u/file.png",
  name: "file.png",
  contentType: "image/png",
  size: 12,
};

describe("composer attachment hand-off", () => {
  beforeEach(() => {
    clearComposerAttachments(CHAT_ID);
    clearComposerAttachments(OTHER_CHAT_ID);
  });

  it("returns the stashed attachments of the chat", () => {
    stashComposerAttachments(CHAT_ID, [attachment]);

    expect(peekComposerAttachments(CHAT_ID)).toEqual([attachment]);
  });

  it("keeps them after a peek, so a second initialiser run sees them too", () => {
    stashComposerAttachments(CHAT_ID, [attachment]);

    peekComposerAttachments(CHAT_ID);

    expect(peekComposerAttachments(CHAT_ID)).toEqual([attachment]);
  });

  it("forgets them once cleared", () => {
    stashComposerAttachments(CHAT_ID, [attachment]);

    clearComposerAttachments(CHAT_ID);

    expect(peekComposerAttachments(CHAT_ID)).toEqual([]);
  });

  it("keeps chats apart", () => {
    stashComposerAttachments(CHAT_ID, [attachment]);

    expect(peekComposerAttachments(OTHER_CHAT_ID)).toEqual([]);
  });

  it("stashes nothing for an empty list", () => {
    stashComposerAttachments(CHAT_ID, [attachment]);

    stashComposerAttachments(CHAT_ID, []);

    expect(peekComposerAttachments(CHAT_ID)).toEqual([attachment]);
  });

  it("copies the list, so later changes to it do not leak in", () => {
    const attachments = [attachment];
    stashComposerAttachments(CHAT_ID, attachments);

    attachments.length = 0;

    expect(peekComposerAttachments(CHAT_ID)).toEqual([attachment]);
  });
});
