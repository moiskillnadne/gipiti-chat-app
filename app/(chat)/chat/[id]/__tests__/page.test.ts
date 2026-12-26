import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";

const NOT_FOUND = Symbol("not-found");
const VALID_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_MODEL_ID = "gpt-6-sol";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  getChatById: vi.fn(),
  getMessagesByChatId: vi.fn(),
  loadModelProviderProps: vi.fn(),
  isVoiceInputEnabled: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => NOT_FOUND,
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/components/chat", () => ({ Chat: () => null }));
vi.mock("@/contexts/model-context", () => ({ ModelProvider: () => null }));
vi.mock("@/app/(chat)/chat/_lib/load-model-provider-props", () => ({
  loadModelProviderProps: mocks.loadModelProviderProps,
}));
vi.mock("@/server/flags", () => ({
  isVoiceInputEnabled: mocks.isVoiceInputEnabled,
}));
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

type ProviderElement = {
  key: string | null;
  props: {
    boundModelId: string | null;
    /** The chat's project provider, around `Chat`. */
    children: { props: { children: { props: unknown } } };
  };
};

const chatPropsOf = (element: ProviderElement): unknown =>
  element.props.children.props.children.props;

const renderPage = (id: string) => Page({ params: Promise.resolve({ id }) });

describe("chat page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: "user-1" } });
    mocks.getMessagesByChatId.mockResolvedValue([]);
    mocks.isVoiceInputEnabled.mockResolvedValue(false);
    mocks.loadModelProviderProps.mockImplementation(
      async (boundModelId: string | null) => ({
        initialModelId: boundModelId ?? "default-model",
        initialSettings: {},
        boundModelId,
      })
    );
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

    const element = (await renderPage(VALID_ID)) as ProviderElement;

    expect(chatPropsOf(element)).toMatchObject({
      id: VALID_ID,
      autoResume: false,
      initialMessages: [],
      isReadonly: false,
    });
    expect(mocks.loadModelProviderProps).toHaveBeenCalledWith(null);
    expect(element.key).toBe(`${VALID_ID}:empty`);
  });

  it("passes the voice input flag to the chat, for a new and for a stored chat", async () => {
    mocks.isVoiceInputEnabled.mockResolvedValue(true);
    mocks.getChatById.mockResolvedValue(undefined);
    const emptyElement = (await renderPage(VALID_ID)) as ProviderElement;
    mocks.getChatById.mockResolvedValue({
      id: VALID_ID,
      userId: "user-1",
      modelId: null,
    });
    const storedElement = (await renderPage(VALID_ID)) as ProviderElement;

    expect(chatPropsOf(emptyElement)).toMatchObject({
      isVoiceInputEnabled: true,
    });
    expect(chatPropsOf(storedElement)).toMatchObject({
      isVoiceInputEnabled: true,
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

    const element = (await renderPage(VALID_ID)) as ProviderElement;

    expect(mocks.getMessagesByChatId).toHaveBeenCalledWith({ id: VALID_ID });
    expect(element.key).toBe(VALID_ID);
    expect(chatPropsOf(element)).toMatchObject({
      id: VALID_ID,
      autoResume: true,
      isReadonly: false,
    });
  });

  describe("the model of a stored chat", () => {
    const storeChatWith = async (
      rows: { role: string; modelId: string | null }[],
      pinnedModelId: string | null = null
    ): Promise<ProviderElement> => {
      mocks.getChatById.mockResolvedValue({
        id: VALID_ID,
        userId: "user-1",
        lastContext: null,
        modelId: pinnedModelId,
      });
      mocks.getMessagesByChatId.mockResolvedValue(rows);
      return (await renderPage(VALID_ID)) as ProviderElement;
    };

    it("binds the chat to the model of its last assistant message", async () => {
      const element = await storeChatWith([
        { role: "user", modelId: null },
        { role: "assistant", modelId: DEFAULT_CHAT_MODEL },
      ]);

      expect(mocks.loadModelProviderProps).toHaveBeenCalledWith(
        DEFAULT_CHAT_MODEL
      );
      expect(element.props.boundModelId).toBe(DEFAULT_CHAT_MODEL);
    });

    it("does not bind a chat whose last model is retired", async () => {
      await storeChatWith([
        { role: "user", modelId: null },
        { role: "assistant", modelId: "gpt-5" },
      ]);

      expect(mocks.loadModelProviderProps).toHaveBeenCalledWith(null);
    });

    it("does not bind an unpinned chat without messages", async () => {
      await storeChatWith([]);

      expect(mocks.loadModelProviderProps).toHaveBeenCalledWith(null);
    });

    it("binds a pinned chat that has only a user message to the pin", async () => {
      await storeChatWith([{ role: "user", modelId: null }], OTHER_MODEL_ID);

      expect(mocks.loadModelProviderProps).toHaveBeenCalledWith(OTHER_MODEL_ID);
    });

    it("binds a pinned chat to the pin even when another model answered last", async () => {
      await storeChatWith(
        [
          { role: "user", modelId: null },
          { role: "assistant", modelId: DEFAULT_CHAT_MODEL },
        ],
        OTHER_MODEL_ID
      );

      expect(mocks.loadModelProviderProps).toHaveBeenCalledWith(OTHER_MODEL_ID);
    });

    it.each([
      ["hidden", "sonar-pro"],
      ["retired", "gpt-5"],
    ])(
      "leaves a chat pinned to a %s model free, without falling back to its last answer",
      async (_label, unusableModelId) => {
        await storeChatWith(
          [
            { role: "user", modelId: null },
            { role: "assistant", modelId: DEFAULT_CHAT_MODEL },
          ],
          unusableModelId
        );

        expect(mocks.loadModelProviderProps).toHaveBeenCalledWith(null);
      }
    );
  });
});
