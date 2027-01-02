import { beforeEach, describe, expect, it, vi } from "vitest";

import { readPastChat } from "@/server/modules/chat-search/read-past-chat";
import { searchPastChats } from "@/server/modules/chat-search/search-past-chats";
import { readChat } from "../read-chat";
import { searchChats } from "../search-chats";
import type { SearchGate } from "../search-gate";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/modules/chat-search/search-past-chats", () => ({
  searchPastChats: vi.fn(),
}));
vi.mock("@/server/modules/chat-search/read-past-chat", () => ({
  readPastChat: vi.fn(),
}));

const FOUND = {
  id: "chat-2",
  title: "Budget",
  lastMessageAt: "2026-04-01T10:00:00.000Z",
  snippets: ["the budget is 100"],
};

const PAGE = {
  chatId: "chat-2",
  title: "Budget",
  lastMessageAt: "2026-04-01T10:00:00.000Z",
  page: 1,
  pageCount: 1,
  text: "[User, 2026-04-01]\nthe budget",
};

const settle = vi.fn();
const reserveSearch = vi.fn<SearchGate["reserveSearch"]>();
const onPrivateData = vi.fn();

const toolInput = (overrides: { isEnabled?: boolean } = {}) => ({
  userId: "user-1",
  chatId: "chat-1",
  projectId: null,
  isEnabled: true,
  gate: { reserveSearch },
  onPrivateData,
  ...overrides,
});

const OPTIONS = { toolCallId: "call", messages: [], context: {} };

const search = (
  tool: ReturnType<typeof searchChats>,
  query = "budget"
): unknown => tool.execute?.({ query }, OPTIONS);

const read = (
  tool: ReturnType<typeof readChat>,
  input: { chatId: string; page?: number } = { chatId: "chat-2" }
): unknown => tool.execute?.(input, OPTIONS);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockReturnValue(undefined);
  reserveSearch.mockResolvedValue({ isAllowed: true, settle });
  vi.mocked(searchPastChats).mockResolvedValue([FOUND]);
  vi.mocked(readPastChat).mockResolvedValue({ status: "ok", page: PAGE });
});

describe("searchChats", () => {
  it("returns the chats with the scope and today's date in Moscow", async () => {
    vi.useFakeTimers({ now: new Date("2026-04-01T22:30:00.000Z") });

    const output = await search(searchChats(toolInput()));

    expect(output).toEqual({
      scope: "account",
      today: "2026-04-02",
      chats: [FOUND],
    });
    expect(searchPastChats).toHaveBeenCalledWith(
      { userId: "user-1", projectId: null, currentChatId: "chat-1" },
      "budget"
    );
    expect(onPrivateData).toHaveBeenCalledOnce();
    expect(reserveSearch).toHaveBeenCalledWith({
      feeUsd: 0,
      resultTokens: expect.any(Number),
    });
    expect(settle).toHaveBeenCalledWith(true);
    vi.useRealTimers();
  });

  it("does not mark the turn private when nothing was found", async () => {
    vi.mocked(searchPastChats).mockResolvedValue([]);

    await search(searchChats({ ...toolInput(), projectId: "project-1" }));

    expect(onPrivateData).not.toHaveBeenCalled();
  });

  it("refuses with `disabled` while the user has the search off", async () => {
    const output = await search(searchChats(toolInput({ isEnabled: false })));

    expect(output).toMatchObject({
      scope: "account",
      refusalReason: "disabled",
      error: expect.stringContaining("/account/memory"),
    });
    expect(searchPastChats).not.toHaveBeenCalled();
    expect(reserveSearch).not.toHaveBeenCalled();
  });

  it("allows three searches of a turn, also when called at once", async () => {
    const tool = searchChats(toolInput());

    const outputs = await Promise.all([1, 2, 3, 4].map(() => search(tool)));

    expect(outputs[3]).toMatchObject({ refusalReason: "limit" });
    expect(searchPastChats).toHaveBeenCalledTimes(3);
  });

  it("refuses with `balance` when the turn's money does not cover it", async () => {
    reserveSearch.mockResolvedValue({ isAllowed: false });

    const output = await search(searchChats(toolInput()));

    expect(output).toMatchObject({ refusalReason: "balance" });
    expect(searchPastChats).not.toHaveBeenCalled();
  });

  it("answers an error output, without the query in the log", async () => {
    vi.mocked(searchPastChats).mockRejectedValue(
      new Error("query failed: secret-words")
    );

    const output = await search(searchChats(toolInput()), "secret-words");

    expect(output).toEqual({ scope: "account", error: expect.any(String) });
    expect(settle).toHaveBeenCalledWith(false);
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(
      "secret-words"
    );
  });
});

describe("readChat", () => {
  it("returns the page with the scope of the project", async () => {
    const output = await read(
      readChat({ ...toolInput(), projectId: "project-1" })
    );

    expect(output).toEqual({ scope: "project", ...PAGE });
    expect(onPrivateData).toHaveBeenCalledOnce();
  });

  it("gives one error for a chat that may not be read", async () => {
    vi.mocked(readPastChat).mockResolvedValue({ status: "chat_not_found" });

    const output = await read(readChat(toolInput()));

    expect(output).toEqual({ scope: "account", error: expect.any(String) });
    expect(onPrivateData).not.toHaveBeenCalled();
    expect(settle).toHaveBeenCalledWith(false);
  });

  it("says how many pages there are for a page out of range", async () => {
    vi.mocked(readPastChat).mockResolvedValue({
      status: "page_out_of_range",
      pageCount: 2,
    });

    const output = await read(readChat(toolInput()), {
      chatId: "chat-2",
      page: 9,
    });

    expect(output).toMatchObject({ pageCount: 2, error: expect.any(String) });
  });

  it.each([
    ["disabled", { isEnabled: false }],
    ["balance", {}],
  ])("refuses with `%s`", async (reason, overrides) => {
    reserveSearch.mockResolvedValue({ isAllowed: false });

    const output = await read(readChat(toolInput(overrides)));

    expect(output).toMatchObject({ refusalReason: reason });
    expect(readPastChat).not.toHaveBeenCalled();
  });

  it("allows three reads of a turn", async () => {
    const tool = readChat(toolInput());

    const outputs = await Promise.all([1, 2, 3, 4].map(() => read(tool)));

    expect(outputs[3]).toMatchObject({ refusalReason: "limit" });
    expect(readPastChat).toHaveBeenCalledTimes(3);
  });
});
