import { afterEach, describe, expect, it, vi } from "vitest";
import { startFilePoll } from "@/components/projects/home/model/poll";
import { applyProjectHandover } from "@/components/use-project-handover";
import type { Attachment } from "@/lib/types";

const HANDOVER = {
  projectId: "p1",
  draftChatId: "draft",
  parts: [
    {
      type: "file" as const,
      url: "https://example.com/a.pdf",
      filename: "a.pdf",
      mediaType: "application/pdf",
    },
    { type: "text" as const, text: "вопрос" },
  ],
};

const apply = (isNewChat: boolean, typed: string) => {
  let input = typed;
  let attachments: Attachment[] = [];
  const send = vi.fn(() => Promise.resolve());
  applyProjectHandover(HANDOVER, {
    chatId: "chat",
    isNewChat,
    send,
    setInput: (next) => {
      input = typeof next === "function" ? next(input) : next;
    },
    setAttachments: (next) => {
      attachments = typeof next === "function" ? next(attachments) : next;
    },
  });

  return { input, attachments, send };
};

afterEach(() => {
  vi.useRealTimers();
});

describe("a hand-over in the chat", () => {
  it("is sent by a new chat, which empties its draft", () => {
    const { input, send } = apply(true, "вопрос");

    expect(input).toBe("");
    expect(send).toHaveBeenCalledWith({ role: "user", parts: HANDOVER.parts });
  });

  it("waits in the composer of a chat that has messages", () => {
    const { input, attachments, send } = apply(false, "");

    expect(send).not.toHaveBeenCalled();
    expect(input).toBe("вопрос");
    expect(attachments.map((attachment) => attachment.name)).toEqual(["a.pdf"]);
  });
});

describe("file poll", () => {
  it("asks steadily until stopped, and not while hidden", () => {
    vi.useFakeTimers();
    let isVisible = true;
    const onTick = vi.fn();
    const refresh = vi.fn();
    const stop = startFilePoll({
      intervalMs: 3000,
      isVisible: () => isVisible,
      onTick,
      refresh,
    });
    vi.advanceTimersByTime(9000);
    isVisible = false;
    vi.advanceTimersByTime(3000);
    stop();
    vi.advanceTimersByTime(9000);

    expect(refresh).toHaveBeenCalledTimes(3);
    expect(onTick).toHaveBeenCalledTimes(4);
  });
});
