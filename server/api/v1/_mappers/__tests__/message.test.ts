import { afterEach, describe, expect, it, vi } from "vitest";
import { INTEGRATION_BALANCE_ERROR } from "@/lib/ai/tools/integration-balance-error";
import { toMessageDto } from "@/server/api/v1/_mappers/message";
import type { ActionStates } from "@/server/api/v1/_mappers/message-tool-part";
import { messageSchema } from "@/server/api/v1/_schemas/message";

const URL = "https://files.example.com/a";
const SECRET = "SECRET";

const PROVIDER_FIELDS = {
  providerMetadata: { vertex: { thoughtSignature: SECRET } },
  callProviderMetadata: { openai: { itemId: SECRET } },
  resultProviderMetadata: { openai: { reasoningEncryptedContent: SECRET } },
  providerExecuted: false,
};

const toDto = (parts: unknown, role = "assistant") =>
  toMessageDto({
    id: "c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f",
    role,
    parts,
    createdAt: new Date("2026-03-04T05:06:07.123Z"),
    modelId: null,
  });

const toParts = (parts: unknown, role?: string) => toDto(parts, role).parts;

const tool = (
  name: string,
  input: unknown,
  output: unknown,
  state = "output-available"
): Record<string, unknown> => ({
  type: `tool-${name}`,
  toolCallId: `call-${name}`,
  state,
  input,
  output,
  ...PROVIDER_FIELDS,
});

const KEY_OF_PROVIDER_DATA =
  /provider|metadata|signature|encrypted|itemid|redacted/i;

const collectKeys = (value: unknown): string[] =>
  typeof value === "object" && value !== null
    ? Object.entries(value).flatMap(([key, child]) => [
        key,
        ...collectKeys(child),
      ])
    : [];

const EVERY_KIND: unknown[] = [
  { type: "step-start" },
  { type: "reasoning", text: "Thinking", state: "done", ...PROVIDER_FIELDS },
  { type: "text", text: "Answer", state: "done", ...PROVIDER_FIELDS },
  { type: "source-url", sourceId: "s1", url: URL, title: "A page" },
  tool(
    "webSearch",
    { query: "weather", maxResults: 5 },
    { results: [{ url: URL, title: "T", content: SECRET }], answer: SECRET }
  ),
  tool(
    "extractUrl",
    { urls: [URL] },
    {
      results: [{ url: URL, success: true, rawContent: SECRET }],
      formattedContent: SECRET,
    }
  ),
  tool(
    "readProjectFile",
    { file: 2, query: SECRET },
    { fileName: "plan.pdf", content: SECRET }
  ),
  tool("calculator", { expression: "2+2" }, { result: 4, formatted: "4" }),
  tool(
    "findIntegrationTools",
    { service: "linear", query: SECRET },
    { tools: [SECRET] }
  ),
  tool(
    "callIntegrationTool",
    { service: "gmail", tool: "send_email", argumentsJson: SECRET },
    { status: "awaiting_confirmation", actionId: SECRET }
  ),
  tool(
    "askUser",
    { questions: [{ question: "Which?", options: [{ label: "A" }] }] },
    { status: "shown", note: SECRET }
  ),
  tool(
    "generateImage",
    { prompt: "a cat", images: [SECRET] },
    { id: SECRET, imageUrl: URL, content: SECRET }
  ),
  ...["Pdf", "Docx", "Markdown", "Txt", "Csv", "Pptx"].map((format) =>
    tool(
      `generate${format}`,
      { title: "Report", content: SECRET },
      { [`${format.toLowerCase()}Url`]: URL, content: SECRET }
    )
  ),
  {
    type: "data-mediaGeneration",
    id: "doc-1",
    data: {
      documentId: "doc-1",
      mediaType: "video",
      status: "done",
      prompt: "waves",
      modelId: "veo",
      url: URL,
      durationSeconds: 8,
      generationId: "gen-1",
      providerMetadata: { id: SECRET },
    },
  },
  {
    type: "data-imageGenerationFinish",
    data: {
      responseId: "r1",
      imageUrl: URL,
      userPrompt: "a cat",
      usageMetadata: { thoughtsTokenCount: 1 },
    },
  },
  {
    type: "data-videoGenerationFinish",
    data: {
      responseId: "r2",
      videoUrl: URL,
      userPrompt: "a dog",
      durationSeconds: 4,
    },
  },
  { type: "data-interrupted", data: { reason: "time_limit" } },
  { type: "data-usage", data: { cost: SECRET } },
  { type: "data-modelId", data: "gpt-5" },
  { type: "file", mediaType: "image/png", url: URL },
  { type: "source-document", title: SECRET },
];

const JUNK: unknown[] = [
  null,
  7,
  "text",
  [],
  {},
  { type: 5 },
  { type: "x".repeat(500) },
  { type: "tool-invocation", toolInvocation: { args: SECRET } },
  { type: "tool-getWeather", toolCallId: "1", state: "output-available" },
  { type: "dynamic-tool", toolName: "x", input: SECRET },
  { type: "text" },
  { type: "text", text: { nested: SECRET } },
  { type: "source-url", url: "javascript:alert(1)", sourceId: "s" },
  { type: "data-mediaGeneration", data: null },
  { type: "data-imageGenerationFinish", data: { imageUrl: 3 } },
  { type: "tool-webSearch", state: "output-available" },
  { type: "tool-webSearch", toolCallId: "1", state: "output-denied" },
  tool("askUser", { questions: "none" }, {}),
  tool("askUser", {}, {}, "a-new-state"),
  { type: "hasOwnProperty" },
  { type: "tool-constructor", toolCallId: "1", state: "output-available" },
];

describe("a stored message as the app gets it", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("describes every kind of part in the shape of the schema", () => {
    // Act
    const dto = toDto(EVERY_KIND);

    // Assert
    expect(messageSchema.parse(dto)).toEqual(dto);
    expect(dto.modelId).toBe("gpt-5");
    expect(dto.parts.map((part) => part.type)).toEqual([
      "reasoning",
      "text",
      "source-url",
      "tool-webSearch",
      "tool-extractUrl",
      "tool-readProjectFile",
      "tool-calculator",
      "tool-findIntegrationTools",
      "tool-callIntegrationTool",
      "tool-askUser",
      "tool-generateImage",
      "tool-generatePdf",
      "tool-generateDocx",
      "tool-generateMarkdown",
      "tool-generateTxt",
      "tool-generateCsv",
      "tool-generatePptx",
      "data-mediaGeneration",
      "data-imageGenerationFinish",
      "data-videoGenerationFinish",
      "data-interrupted",
    ]);
  });

  it("lets no provider data, full output or hidden input through", () => {
    const dto = toDto(EVERY_KIND);

    expect(JSON.stringify(dto)).not.toContain(SECRET);
    expect(
      collectKeys(dto).filter((key) => KEY_OF_PROVIDER_DATA.test(key))
    ).toEqual([]);
  });

  it("turns junk into unknown parts and keeps the rest", () => {
    // Arrange
    const text = { type: "text", text: "kept" };

    // Act
    const dto = toDto([...JUNK, text]);

    // Assert
    expect(messageSchema.parse(dto)).toEqual(dto);
    expect(dto.parts).toHaveLength(JUNK.length + 1);
    expect(dto.parts.slice(0, -1).map((part) => part.type)).toEqual(
      JUNK.map(() => "unknown")
    );
    expect(dto.parts.at(-1)).toEqual(text);
    expect(JSON.stringify(dto)).not.toContain(SECRET);
  });

  it.each([null, { type: "text" }, "parts"])(
    "answers one unknown part when parts is %j",
    (stored) => {
      expect(toParts(stored)).toEqual([
        { type: "unknown", originalType: "invalid" },
      ]);
    }
  );

  it("keeps a user's files, with the legacy name", () => {
    const parts = toParts(
      [
        {
          type: "file",
          mediaType: "text/plain",
          name: "a.txt",
          url: URL,
          size: 3,
        },
      ],
      "user"
    );

    expect(parts).toEqual([
      {
        type: "file",
        mediaType: "text/plain",
        filename: "a.txt",
        name: "a.txt",
        url: URL,
        size: 3,
      },
    ]);
  });

  it.each([
    [{ error: "db: password wrong" }, { error: "failed" }],
    [{ refusalReason: "disabled", error: "x" }, { refusalReason: "disabled" }],
    [
      { error: INTEGRATION_BALANCE_ERROR },
      { error: "failed", refusalReason: "balance" },
    ],
  ])("answers a short status for the output %j", (stored, expected) => {
    const [part] = toParts([tool("webSearch", { query: "q" }, stored)]);

    expect(part.output).toEqual(expected);
  });

  it("hides the text of a tool's error", () => {
    const [part] = toParts([
      {
        ...tool("generatePdf", { title: "T" }, undefined, "output-error"),
        errorText: SECRET,
      },
    ]);

    expect(part).toMatchObject({ state: "output-error", errorText: "failed" });
    expect(JSON.stringify(part)).not.toContain(SECRET);
  });

  it("drops what the website's screen hides", () => {
    const parts = toParts([
      tool("generatePptx", { title: "T" }, { needsFix: true }),
      tool("generateImage", { prompt: "p" }, { imageUrl: URL }),
      { type: "reasoning", text: "  " },
      { type: "text", text: `<think>plan</think>\n![cat](${URL})\nDone` },
    ]);

    expect(parts.map((part) => part.type)).toEqual([
      "tool-generateImage",
      "text",
    ]);
    expect(parts[1].text?.trim()).toBe("Done");
  });
  it.each(["input-streaming", "input-available", "output-error"])(
    "leaves out questions of a call in state %s",
    (state) => {
      const questions = [{ question: "Which?", options: [] }];

      expect(
        toParts([tool("askUser", { questions }, undefined, state)])
      ).toEqual([]);
    }
  );

  it("says what became of a change, or that it is gone", () => {
    const proposal = (actionId: string) =>
      tool(
        "callIntegrationTool",
        { service: "gmail", tool: "send_email" },
        { status: "awaiting_confirmation", actionId }
      );

    const dto = toMessageDto(
      {
        id: "c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f",
        role: "assistant",
        parts: [proposal("kept"), proposal("removed")],
        createdAt: new Date("2026-03-04T05:06:07.123Z"),
        modelId: null,
      },
      new Map([["kept", "succeeded"]])
    );

    expect(dto.parts.map((part) => part.output)).toEqual([
      { status: "succeeded" },
      { status: "gone" },
    ]);
  });

  const proposedChange = (actionId: string) =>
    tool(
      "callIntegrationTool",
      { service: "gmail", tool: "send_email" },
      { status: "awaiting_confirmation", actionId }
    );

  const toChangeOutput = (actionId: string, states: ActionStates) =>
    toMessageDto(
      {
        id: "c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f",
        role: "assistant",
        parts: [proposedChange(actionId)],
        createdAt: new Date("2026-03-04T05:06:07.123Z"),
        modelId: null,
      },
      states
    ).parts[0].output;

  const ACTION_ID = "0f8fad5b-d9cb-469f-a165-70867728950e";

  it("gives the id of a change that waits for the user", () => {
    expect(
      toChangeOutput(ACTION_ID, new Map([[ACTION_ID, "pending"]]))
    ).toEqual({ status: "pending", actionId: ACTION_ID });
  });

  it.each([
    "running",
    "succeeded",
    "failed",
    "denied",
    "expired",
    "unknown",
  ] as const)("gives no id of a change that is %s", (state) => {
    expect(toChangeOutput(ACTION_ID, new Map([[ACTION_ID, state]]))).toEqual({
      status: state,
    });
  });

  it("gives no id of a change that the caller's states lack", () => {
    expect(toChangeOutput(ACTION_ID, new Map())).toEqual({ status: "gone" });
  });

  it("gives a user's own text back whole", () => {
    const text = "<has_function_call>\n<think>is this a tag?</think>";

    expect(toParts([{ type: "text", text }], "user")).toEqual([
      { type: "text", text },
    ]);
  });
});

describe("a search and a read of past chats", () => {
  const found = {
    id: "chat-2",
    title: "Budget",
    lastMessageAt: "2026-04-01T10:00:00.000Z",
    snippets: [SECRET],
  };

  it("gives the app ids, titles and dates, never a snippet or a text", () => {
    const parts = toParts([
      tool(
        "searchChats",
        { query: "budget" },
        { scope: "account", today: "2026-04-02", chats: [found] }
      ),
      tool(
        "readChat",
        { chatId: "chat-2", page: 2 },
        {
          scope: "project",
          chatId: "chat-2",
          title: "Budget",
          lastMessageAt: found.lastMessageAt,
          page: 2,
          pageCount: 2,
          text: SECRET,
        }
      ),
    ]);

    expect(parts.map(({ input, output }) => ({ input, output }))).toEqual([
      {
        input: { query: "budget" },
        output: {
          scope: "account",
          chats: [
            {
              id: "chat-2",
              title: "Budget",
              lastMessageAt: found.lastMessageAt,
            },
          ],
        },
      },
      {
        input: { page: 2 },
        output: {
          scope: "project",
          chatId: "chat-2",
          title: "Budget",
          lastMessageAt: found.lastMessageAt,
        },
      },
    ]);
    expect(JSON.stringify(parts)).not.toContain(SECRET);
    expect(messageSchema.shape.parts.parse(parts)).toEqual(parts);
  });

  it("keeps the scope of a refusal and marks a deleted chat", () => {
    const parts = toParts([
      tool(
        "searchChats",
        {},
        {
          scope: "account",
          error: SECRET,
          refusalReason: "disabled",
        }
      ),
      tool("readChat", {}, { scope: "account", error: SECRET }),
      tool(
        "readChat",
        {},
        {
          scope: "account",
          chatId: "chat-2",
          lastMessageAt: null,
          isDeleted: true,
        }
      ),
    ]);

    expect(parts.map(({ output }) => output)).toEqual([
      { scope: "account", refusalReason: "disabled" },
      { scope: "account", error: "failed" },
      { scope: "account", chatId: "chat-2", isDeleted: true },
    ]);
  });
});

describe("an input of a past chat step that the tool refused", () => {
  it.each([1.5, Number.MAX_VALUE, "2", null, {}])(
    "leaves out the page %j, so the message stays valid",
    (page) => {
      const parts = toParts([
        tool("readChat", { chatId: "chat-2", page }, undefined, "output-error"),
        tool("searchChats", { query: 7 }, undefined, "output-error"),
      ]);

      expect(parts.map(({ input }) => input)).toEqual([{}, {}]);
      expect(messageSchema.shape.parts.parse(parts)).toEqual(parts);
    }
  );
});
