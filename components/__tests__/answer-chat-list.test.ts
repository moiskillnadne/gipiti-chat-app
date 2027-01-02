import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { AnswerChatList } from "@/components/answer-chat-list";
import { ChatSearchRow } from "@/components/memory/chat-search-row";

vi.mock("@/components/ui/animated-height", () => ({
  AnimatedHeight: ({ children }: { children: unknown }) => children,
}));

const read = (chatId: string, extra: Record<string, unknown> = {}) => ({
  type: "tool-readChat",
  toolCallId: chatId,
  state: "output-available",
  input: { chatId },
  output: {
    scope: "account",
    chatId,
    title: `Title ${chatId}`,
    lastMessageAt: "2026-01-09T10:00:00Z",
    ...extra,
  },
});

const render = (parts: unknown[]): string =>
  renderToStaticMarkup(
    createElement(AnswerChatList, {
      parts: parts as never,
      isAnimated: false,
    })
  );

describe("the list of read chats", () => {
  it("draws nothing for an answer without reads", () => {
    expect(render([{ type: "text", text: "Hi" }])).toBe("");
  });

  it("links one chat under its heading", () => {
    const markup = render([read("a")]);

    expect(markup).toContain("Из прошлого чата");
    expect(markup).toContain('href="/chat/a"');
  });

  it("shows three and keeps the rest behind a button", () => {
    const markup = render(["a", "b", "c", "d", "e"].map((id) => read(id)));

    expect(markup).toContain("Из прошлых чатов");
    expect(markup).toContain("Ещё 2 чата");
    expect(markup).not.toContain("Title d");
  });

  it("does not link a deleted chat", () => {
    const markup = render([read("a", { isDeleted: true })]);

    expect(markup).toContain("Удалённый чат");
    expect(markup).not.toContain("href=");
  });

  it("names a chat without a title", () => {
    expect(render([read("a", { title: "" })])).toContain("Чат без названия");
  });

  it("names the project's chats", () => {
    expect(render([read("a", { scope: "project" })])).toContain(
      "Из чатов этого проекта"
    );
  });
});

describe("the memory's row of the search", () => {
  const row = (isProject: boolean, isOn: boolean): string =>
    renderToStaticMarkup(
      createElement(ChatSearchRow, {
        isOn,
        isProject,
        isPending: false,
        onChange: vi.fn(),
      })
    );

  it("is a switch in the account memory", () => {
    expect(row(false, true)).toContain('role="switch"');
  });

  it("only leads to the account memory from a project", () => {
    const markup = row(true, false);

    expect(markup).toContain("Выключен в общей памяти");
    expect(markup).toContain('href="/account/memory"');
    expect(markup).not.toContain('role="switch"');
  });
});
