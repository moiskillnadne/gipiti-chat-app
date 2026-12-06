import { beforeEach, describe, expect, it, vi } from "vitest";

const NOT_FOUND = Symbol("not-found");
const VALID_ID = "11111111-1111-4111-8111-111111111111";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  getChatById: vi.fn(),
  getMessagesByChatId: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => NOT_FOUND,
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/components/chat", () => ({ Chat: () => null }));
vi.mock("@/server/modules/auth/next-auth", () => ({ auth: mocks.auth }));
vi.mock("@/server/modules/chat/queries/get-chat-by-id", () => ({
  getChatById: mocks.getChatById,
}));
vi.mock("@/server/modules/chat/queries/get-messages-by-chat-id", () => ({
  getMessagesByChatId: mocks.getMessagesByChatId,
}));
vi.mock("@/server/modules/chat/to-ui-messages", () => ({
  convertToUIMessages: () => [],
}));

import Page from "../page";

const renderPage = (id: string) => Page({ params: Promise.resolve({ id }) });

describe("chat page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: "user-1" } });
    mocks.getMessagesByChatId.mockResolvedValue([]);
  });

  it("is a 404 for an id that is not a UUID", async () => {
    expect(await renderPage("not-a-uuid")).toBe(NOT_FOUND);
  });

  it("redirects a visitor without a session before looking at the chat", async () => {
    mocks.auth.mockResolvedValue(null);

    await expect(renderPage(VALID_ID)).rejects.toThrow("redirect:/login");
    expect(mocks.getChatById).not.toHaveBeenCalled();
  });

  it("renders an empty new chat when there is no row", async () => {
    mocks.getChatById.mockResolvedValue(undefined);

    const element = (await renderPage(VALID_ID)) as {
      props: Record<string, unknown>;
    };

    expect(element.props).toMatchObject({
      id: VALID_ID,
      autoResume: false,
      initialMessages: [],
      isReadonly: false,
    });
  });

  it("is a 404 for a chat owned by another user", async () => {
    mocks.getChatById.mockResolvedValue({
      id: VALID_ID,
      userId: "someone-else",
    });

    expect(await renderPage(VALID_ID)).toBe(NOT_FOUND);
  });

  it("loads the messages of an own chat and keeps autoResume", async () => {
    mocks.getChatById.mockResolvedValue({
      id: VALID_ID,
      userId: "user-1",
      lastContext: null,
    });
    mocks.getMessagesByChatId.mockResolvedValue([{ id: "m1" }]);

    const element = (await renderPage(VALID_ID)) as {
      key: string | null;
      props: Record<string, unknown>;
    };

    expect(mocks.getMessagesByChatId).toHaveBeenCalledWith({ id: VALID_ID });
    expect(element.key).toBe(VALID_ID);
    expect(element.props).toMatchObject({
      id: VALID_ID,
      autoResume: true,
      isReadonly: false,
    });
  });
});
