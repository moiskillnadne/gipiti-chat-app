import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatHistoryPages } from "@/components/chat-history-cache";
import {
  followChatTitle,
  getFirstTurnPlaceholder,
  TITLE_CHECK_DELAYS_MS,
} from "@/components/follow-chat-title";
import type { ChatMessage } from "@/lib/types";

const CHAT_ID = "chat-1";
const PLACEHOLDER = "Какая планета самая большая?";
const GENERATED = "Самая большая планета";

const pagesWithTitle = (title: string): ChatHistoryPages => [
  {
    items: [
      {
        id: CHAT_ID,
        title,
        createdAt: "2026-12-31T10:00:00.000Z",
      } as NonNullable<ChatHistoryPages>[number]["items"][number],
    ],
    nextCursor: null,
  },
];

const createMessage = (
  role: "user" | "assistant",
  text: string
): ChatMessage => ({
  id: `${role}-${text}`,
  role,
  parts: [{ type: "text", text }],
});

describe("followChatTitle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const follow = async (
    initialPages: ChatHistoryPages,
    refreshPages: () => Promise<ChatHistoryPages>,
    placeholderTitle = PLACEHOLDER
  ): Promise<void> => {
    const following = followChatTitle({
      chatId: CHAT_ID,
      placeholderTitle,
      initialPages,
      refreshPages,
    });
    await vi.runAllTimersAsync();
    await following;
  };

  it("reads the history again until the generated title is there", async () => {
    const refreshPages = vi
      .fn<() => Promise<ChatHistoryPages>>()
      .mockResolvedValueOnce(pagesWithTitle(PLACEHOLDER))
      .mockResolvedValue(pagesWithTitle(GENERATED));

    await follow(pagesWithTitle(PLACEHOLDER), refreshPages);

    expect(refreshPages).toHaveBeenCalledTimes(2);
  });

  it("knows a placeholder whose cut left half an emoji", async () => {
    const cutTitle = `${"а".repeat(79)}😀`.substring(0, 80);
    const storedTitle = Buffer.from(cutTitle, "utf8").toString("utf8");
    const refreshPages = vi
      .fn<() => Promise<ChatHistoryPages>>()
      .mockResolvedValue(pagesWithTitle(GENERATED));

    await follow(pagesWithTitle(storedTitle), refreshPages, cutTitle);

    expect(refreshPages).toHaveBeenCalledTimes(1);
  });

  it("asks nothing when the title is already generated", async () => {
    const refreshPages = vi.fn<() => Promise<ChatHistoryPages>>();

    await follow(pagesWithTitle(GENERATED), refreshPages);

    expect(refreshPages).not.toHaveBeenCalled();
  });

  it("gives up when the title never comes", async () => {
    const refreshPages = vi
      .fn<() => Promise<ChatHistoryPages>>()
      .mockResolvedValue(pagesWithTitle(PLACEHOLDER));

    await follow(pagesWithTitle(PLACEHOLDER), refreshPages);

    expect(refreshPages).toHaveBeenCalledTimes(TITLE_CHECK_DELAYS_MS.length);
  });

  it("goes on while the list does not have the chat yet", async () => {
    const refreshPages = vi
      .fn<() => Promise<ChatHistoryPages>>()
      .mockResolvedValue(pagesWithTitle(GENERATED));

    await follow(undefined, refreshPages);

    expect(refreshPages).toHaveBeenCalledTimes(1);
  });
});

describe("getFirstTurnPlaceholder", () => {
  it("is the start of the only question, as the server stores it", () => {
    const question = "а".repeat(100);

    expect(
      getFirstTurnPlaceholder([
        createMessage("user", question),
        createMessage("assistant", "Ответ"),
      ])
    ).toBe("а".repeat(80));
  });

  it("is null once there is a second question", () => {
    expect(
      getFirstTurnPlaceholder([
        createMessage("user", "Первый"),
        createMessage("assistant", "Ответ"),
        createMessage("user", "Второй"),
      ])
    ).toBeNull();
  });
});
