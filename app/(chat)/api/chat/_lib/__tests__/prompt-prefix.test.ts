import { asSchema, generateText, stepCountIs, type Tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatMessage } from "@/lib/types";

vi.mock("server-only", () => ({}));
vi.mock("@/server/modules/billing/balance", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  chargeUsage: vi.fn(),
}));
vi.mock("@/server/integrations/web-search/search-web", () => ({
  searchWeb: vi.fn(async () => ({
    costUsd: 0.0048,
    response: {
      query: "news",
      responseTime: 10,
      cached: false,
      results: [
        {
          title: "Заголовок",
          url: "https://example.test/a",
          content: "Текст статьи",
          score: 0.9,
          publishedDate: "2026-01-01",
        },
      ],
    },
  })),
}));
vi.mock("@/server/integrations/redis/client", () => ({
  getUpstashClient: () => memoryStore.redis,
}));
vi.mock("@/server/modules/memory/queries/answer-memories", () => ({
  listAnswerMemories: (userId: string, projectId: string | null) =>
    memoryStore.listRows(userId, projectId),
  listAnswerFacts: (userId: string, memoryIds: string[]) =>
    memoryStore.listFacts(userId, memoryIds),
}));
vi.mock("@/server/modules/chat-search/search-past-chats", () => ({
  searchPastChats: vi.fn(async () => [
    { id: "chat-2", title: "Old", lastMessageAt: null, snippets: ["text"] },
  ]),
}));
vi.mock("@/server/modules/chat-search/read-past-chat", () => ({
  readPastChat: vi.fn(async () => ({
    status: "ok",
    page: {
      chatId: "chat-2",
      title: "Old",
      lastMessageAt: "2026-04-01T10:00:00.000Z",
      page: 1,
      pageCount: 1,
      text: "[User, 2026-04-01]\nсмета",
    },
  })),
}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
const listActionsOfUser = vi.hoisted(() => vi.fn());
vi.mock("@/server/modules/integrations/queries/actions", () => ({
  listActionsOfUser,
}));
const memoryStore = await vi.hoisted(async () => {
  const { createFakeStore } = await import(
    "@/server/modules/memory/__tests__/fake-memory-store"
  );
  return createFakeStore();
});
vi.mock(
  "@/server/modules/projects/file-text/read-project-file-content",
  () => ({ readProjectFileContent: vi.fn() })
);

import { listChatImages } from "@/lib/ai/chat-images";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { pptxTextCache } from "@/lib/ai/pptx-extract";
import {
  buildContextMessage,
  type MemoryContextInput,
  type ProjectContextInput,
  systemPrompt,
} from "@/lib/ai/prompts";
import { createImageUsageAccumulator } from "@/lib/ai/tools/generate-image";
import { PPTX_MIME_TYPE } from "@/lib/attachments/presentation-types";
import { applyActionOutcomes } from "@/server/modules/integrations/apply-action-outcomes";
import { loadAnswerMemory } from "@/server/modules/memory/load-answer-memory";
import {
  buildFilesBlock,
  selectFilesLayout,
} from "@/server/modules/projects/file-text/build-files-block";
import { numberProjectFiles } from "@/server/modules/projects/file-text/number-project-files";

import { buildChatTools } from "../chat-tools";
import { buildModelMessages } from "../model-messages";
import { sanitizeHistory } from "../prepare-chat-turn";
import { buildTurnHistory } from "../turn-history";

// The provider's prompt cache matches a prefix: tools, then system, then
// messages. These tests pin that the request of turn N+1 starts with the
// request of turn N. Requests of later steps inside a turn include reasoning
// parts that `sanitizeHistory` strips on the next turn: a known exception
// (Stage 4 of the plan), so only first-step requests are compared.
// Not covered: the real attachment helpers see only plain text parts here, and
// the gateway's own markers and the provider options are not built.

const MODEL_ID = DEFAULT_CHAT_MODEL;
const PHOTO_LABEL_PATTERN = /^\[(photo-\d+)\]$/;
const CHAT_ID = "chat-1";
const REQUEST_HINTS = {
  city: "Moscow",
  country: "RU",
  latitude: "55.75",
  longitude: "37.61",
};

const userMessage = (id: string, text: string): ChatMessage => ({
  id,
  role: "user",
  parts: [{ type: "text", text }],
});

const assistantMessage = (id: string, text: string): ChatMessage => ({
  id,
  role: "assistant",
  parts: [
    { type: "reasoning", text: "thinking about it" },
    { type: "text", text },
  ],
});

const buildTools = (fileProjectId?: string, canAskQuestions?: boolean) =>
  buildChatTools(
    {
      model: MODEL_ID,
      chatId: CHAT_ID,
      userId: "user-1",
      imageUsageAccumulator: createImageUsageAccumulator(),
      webSearchEnabled: true,
      fileProjectId,
      canAskQuestions,
    },
    []
  ) ?? {};

const buildSearchTools = () =>
  buildChatTools(
    {
      model: MODEL_ID,
      chatId: CHAT_ID,
      userId: "user-1",
      imageUsageAccumulator: createImageUsageAccumulator(),
      webSearchEnabled: true,
      chatSearch: { isEnabledBySetting: true, projectId: null },
    },
    []
  ) ?? {};

const describeTools = async (): Promise<unknown[]> =>
  await Promise.all(
    Object.entries(buildTools()).map(async ([name, tool]) => ({
      name,
      description: (tool as Tool).description,
      inputSchema: await asSchema((tool as Tool).inputSchema).jsonSchema,
    }))
  );

const buildFirstRequest = async (
  uiMessages: ChatMessage[],
  projectContext: ProjectContextInput | null = null,
  memory: MemoryContextInput | null = null
) => {
  const sanitized = sanitizeHistory(uiMessages);
  return {
    system: systemPrompt({ selectedChatModel: MODEL_ID }),
    contextMessage: buildContextMessage({
      requestHints: REQUEST_HINTS,
      projectContext,
      memory,
    }),
    messages: await buildModelMessages({
      uiMessages: sanitized,
      model: MODEL_ID,
      chatId: CHAT_ID,
      requestHints: REQUEST_HINTS,
      projectContext,
      memory,
    }),
  };
};

describe("prompt prefix stability between two turns of one chat", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the system prompt and the context message identical", async () => {
    // Arrange
    const turnOne = await buildFirstRequest([userMessage("u1", "Hello")]);
    const turnTwo = await buildFirstRequest([
      userMessage("u1", "Hello"),
      assistantMessage("a1", "Hi!"),
      userMessage("u2", "And now?"),
    ]);

    // Assert
    expect(turnTwo.contextMessage).not.toBeNull();
    expect(turnTwo.system).toBe(turnOne.system);
    expect(JSON.stringify(turnTwo.contextMessage)).toBe(
      JSON.stringify(turnOne.contextMessage)
    );
  });

  it("keeps the tools in a fixed order", () => {
    // Assert: a new tool goes at the END. Tools are the first block of the
    // cached prefix, so a change of this list rewrites every chat's cache once.
    expect(Object.keys(buildTools())).toEqual([
      "calculator",
      "webSearch",
      "extractUrl",
      "generateImage",
      "generatePdf",
      "generateDocx",
      "generateMarkdown",
      "generateTxt",
      "generateCsv",
      "generatePptx",
    ]);
  });

  it("keeps the tool descriptions and schemas identical a year apart", async () => {
    // Arrange
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const earlier = await describeTools();
    vi.setSystemTime(new Date("2027-01-01T00:00:00Z"));

    // Act
    const later = await describeTools();

    // Assert
    expect(earlier.length).toBeGreaterThan(0);
    expect(JSON.stringify(later)).toBe(JSON.stringify(earlier));
  });

  it("makes the serialized messages of turn N a prefix of turn N+1", async () => {
    // Arrange: turn 1 ends with a stored answer, turn 2 adds a user message.
    const turnOne = await buildFirstRequest([userMessage("u1", "Hello")]);
    const turnTwo = await buildFirstRequest([
      userMessage("u1", "Hello"),
      assistantMessage("a1", "Hi!"),
      userMessage("u2", "And now?"),
    ]);

    // Assert
    expect(turnTwo.messages.length).toBeGreaterThan(turnOne.messages.length);
    turnOne.messages.forEach((message, index) => {
      expect(JSON.stringify(turnTwo.messages[index])).toBe(
        JSON.stringify(message)
      );
    });
  });

  it("sends for a regenerate the request of the first try", async () => {
    const question = userMessage("u2", "And then?");
    const stored = [userMessage("u1", "Hi"), assistantMessage("a1", "Hello")];
    const firstTry = await buildFirstRequest(
      buildTurnHistory(stored, question, false)
    );
    const again = await buildFirstRequest(
      buildTurnHistory(
        [...stored, question, assistantMessage("a2", "Old answer")],
        question,
        true
      )
    );

    expect(JSON.stringify(again.messages)).toBe(
      JSON.stringify(firstTry.messages)
    );
  });

  it("keeps the text of an attached presentation in the prefix", async () => {
    // Arrange
    const url = "https://store.public.blob.vercel-storage.com/brand.pptx";
    pptxTextCache.rememberText(url, "Слайд 1\nОтчёт");
    const attached: ChatMessage = {
      id: "u1",
      role: "user",
      parts: [
        {
          type: "file",
          mediaType: PPTX_MIME_TYPE,
          url,
          filename: "brand.pptx",
        } as ChatMessage["parts"][number],
        { type: "text", text: "Сделай так же" },
      ],
    };

    // Act
    const turnOne = await buildFirstRequest([attached]);
    const turnTwo = await buildFirstRequest([
      attached,
      assistantMessage("a1", "Готово"),
      userMessage("u2", "Ещё"),
    ]);

    // Assert
    expect(JSON.stringify(turnOne.messages)).toContain("Отчёт");
    turnOne.messages.forEach((message, index) => {
      expect(JSON.stringify(turnTwo.messages[index])).toBe(
        JSON.stringify(message)
      );
    });
  });

  it("puts nothing time-dependent into the system prompt", () => {
    // Arrange
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const earlier = systemPrompt({ selectedChatModel: MODEL_ID });
    vi.setSystemTime(new Date("2027-06-15T13:45:00Z"));

    // Act
    const later = systemPrompt({ selectedChatModel: MODEL_ID });

    // Assert
    expect(later).toBe(earlier);
  });
});

const projectWithFile = (charCount: number): ProjectContextInput => {
  const files = numberProjectFiles([
    {
      id: "f1",
      name: "a.txt",
      mimeType: "text/plain",
      blobUrl: "https://b.test/a",
      status: "ready",
      charCount,
      isTruncated: false,
      excerpt: "Beginning",
      isDue: false,
      isInProgress: false,
    },
  ]);
  return {
    name: "Survey",
    contextEntries: ["Answer briefly.", "Use tables."],
    files: buildFilesBlock({
      files,
      layout: selectFilesLayout(files, true),
      texts: new Map([["f1", "File text"]]),
    }),
  };
};

describe("prompt prefix of a chat of a project", () => {
  it.each([
    ["inline files", 9, "File text"],
    ["a list of files", 40_000, "readProjectFile"],
  ])(
    "stays byte for byte the same between turns (%s)",
    async (_name, charCount, expected) => {
      // Act: the context is built anew on each turn.
      const turnOne = await buildFirstRequest(
        [userMessage("u1", "Hello")],
        projectWithFile(charCount)
      );
      const turnTwo = await buildFirstRequest(
        [
          userMessage("u1", "Hello"),
          assistantMessage("a1", "Hi!"),
          userMessage("u2", "And now?"),
        ],
        projectWithFile(charCount)
      );

      // Assert: instructions as plain text, then the files.
      const content = turnOne.messages[0].content as string;
      expect(content).toContain(
        'Active project: "Survey".\nAnswer briefly.\n\nUse tables.\n\n<project_files>'
      );
      expect(content).toContain(expected);
      turnOne.messages.forEach((message, index) => {
        expect(JSON.stringify(turnTwo.messages[index])).toBe(
          JSON.stringify(message)
        );
      });
    }
  );

  it("adds the file tool at the end of the set, and only there", () => {
    const names = Object.keys(buildTools());

    expect(Object.keys(buildTools("p1"))).toEqual([
      ...names,
      "readProjectFile",
    ]);
  });
});

describe("prompt prefix of chats with memory", () => {
  const project = { name: "Survey", contextEntries: [] };

  /** A turn of one chat of the project, with the memory it would load. */
  const turn = async (chatId: string, uiMessages: ChatMessage[]) =>
    await buildFirstRequest(
      uiMessages,
      project,
      await loadAnswerMemory({ userId: "user-1", chatId, projectId: "p1" })
    );

  const firstTurn = [userMessage("u1", "Hello")];
  const secondTurn = [
    userMessage("u1", "Hello"),
    assistantMessage("a1", "Hi!"),
    userMessage("u2", "And now?"),
  ];

  beforeEach(() => {
    memoryStore.clear();
    memoryStore.addMemory("account", null);
    memoryStore.addMemory("project", "p1");
    memoryStore.addFact("project", "Due in June");
  });

  it("keeps turn N a prefix of N+1 when a fact is learnt in between", async () => {
    const turnOne = await turn("chat-a", firstTurn);
    memoryStore.addFact("project", "Two hundred respondents");
    memoryStore.addFact("account", "Answer briefly");

    const turnTwo = await turn("chat-a", secondTurn);

    expect(JSON.stringify(turnOne.messages[0])).toContain("Due in June");
    turnOne.messages.forEach((message, index) => {
      expect(JSON.stringify(turnTwo.messages[index])).toBe(
        JSON.stringify(message)
      );
    });
  });

  it("does not change chat B when chat A teaches the project something", async () => {
    const before = await turn("chat-b", firstTurn);
    await turn("chat-a", firstTurn);
    memoryStore.addFact("project", "Learnt from chat A");

    const after = await turn("chat-b", secondTurn);
    const fresh = await turn("chat-c", firstTurn);

    expect(JSON.stringify(after.contextMessage)).toBe(
      JSON.stringify(before.contextMessage)
    );
    expect(JSON.stringify(fresh.contextMessage)).toContain("chat A");
  });
});

describe("prompt prefix of a chat with a web search", () => {
  const answerWith = (content: unknown[], finishReason: string) =>
    ({
      content,
      finishReason: { unified: finishReason, raw: finishReason },
      usage: {
        inputTokens: { total: 1 },
        outputTokens: { total: 1 },
      },
      warnings: [],
    }) as never;

  const searchCall = {
    type: "tool-call",
    toolCallId: "call-1",
    toolName: "webSearch",
    input: JSON.stringify({ query: "news", maxResults: 5 }),
  };

  /** Run one turn; returns the prompt of each step as the provider got it. */
  const runTurn = async (
    uiMessages: ChatMessage[],
    answers: ReturnType<typeof answerWith>[]
  ) => {
    let step = 0;
    const model = new MockLanguageModelV4({
      doGenerate: async () => answers[step++],
    });
    const request = await buildFirstRequest(uiMessages);
    const result = await generateText({
      model,
      system: request.system,
      messages: request.messages,
      tools: buildTools(),
      stopWhen: stepCountIs(answers.length),
    });
    return {
      prompts: model.doGenerateCalls.map((call) => call.prompt),
      toolOutputs: result.steps.flatMap((s) =>
        s.toolResults.map((toolResult) => toolResult.output)
      ),
    };
  };

  const toolMessageOf = (prompt: { role: string }[]): string =>
    JSON.stringify(
      (
        prompt.find((message) => message.role === "tool") as unknown as {
          content: { output: unknown }[];
        }
      ).content[0].output
    );

  it("replays a stored search as the live step sent it", async () => {
    // Arrange: turn 1 searches, then answers.
    const done = answerWith([{ type: "text", text: "Готово" }], "stop");
    const turnOne = await runTurn(
      [userMessage("u1", "Новости")],
      [answerWith([searchCall], "tool-calls"), done]
    );
    const stored: ChatMessage = {
      id: "a1",
      role: "assistant",
      parts: [
        { type: "step-start" },
        {
          type: "tool-webSearch",
          toolCallId: "call-1",
          state: "output-available",
          input: { query: "news", maxResults: 5 },
          // As the database gives it back.
          output: JSON.parse(JSON.stringify(turnOne.toolOutputs[0])),
        },
        { type: "step-start" },
        { type: "text", text: "Готово" },
      ],
    };

    // Act
    const turnTwo = await runTurn(
      [userMessage("u1", "Новости"), stored, userMessage("u2", "Ещё")],
      [done]
    );

    // Assert
    const liveStep = turnOne.prompts[1];
    const replay = turnTwo.prompts[0];
    expect(toolMessageOf(replay)).toBe(toolMessageOf(liveStep));
    expect(toolMessageOf(replay)).toContain('"type":"text"');
    expect(toolMessageOf(replay)).not.toContain("score");
    expect(
      JSON.parse(JSON.stringify(replay.slice(0, liveStep.length)))
    ).toEqual(JSON.parse(JSON.stringify(liveStep)));
  });
});

describe("prompt prefix of a chat with a search of past chats", () => {
  const usage = { inputTokens: { total: 1 }, outputTokens: { total: 1 } };
  const done = {
    content: [{ type: "text", text: "Готово" }],
    finishReason: { unified: "stop", raw: "stop" },
    usage,
    warnings: [],
  } as never;
  const callOf = (toolName: string, input: object) =>
    ({
      content: [
        {
          type: "tool-call",
          toolCallId: "call-1",
          toolName,
          input: JSON.stringify(input),
        },
      ],
      finishReason: { unified: "tool-calls", raw: "tool-calls" },
      usage,
      warnings: [],
    }) as never;

  const runTurn = async (uiMessages: ChatMessage[], answers: never[]) => {
    let step = 0;
    const model = new MockLanguageModelV4({
      doGenerate: async () => answers[step++],
    });
    const request = await buildFirstRequest(uiMessages);
    const result = await generateText({
      model,
      system: request.system,
      messages: request.messages,
      tools: buildSearchTools(),
      stopWhen: stepCountIs(answers.length),
    });
    return {
      prompts: model.doGenerateCalls.map((entry) => entry.prompt),
      toolOutputs: result.steps.flatMap((s) =>
        s.toolResults.map((toolResult) => toolResult.output)
      ),
    };
  };

  it.each([
    ["search", "searchChats", { query: "old" }],
    ["read", "readChat", { chatId: "chat-2" }],
  ])(
    "replays a stored %s as the live step sent it",
    async (_name, toolName, input) => {
      // Arrange: turn 1 calls the tool, then answers.
      const turnOne = await runTurn(
        [userMessage("u1", "Помнишь?")],
        [callOf(toolName, input), done]
      );
      const stored = {
        id: "a1",
        role: "assistant",
        parts: [
          { type: "step-start" },
          {
            type: `tool-${toolName}`,
            toolCallId: "call-1",
            state: "output-available",
            input,
            output: JSON.parse(JSON.stringify(turnOne.toolOutputs[0])),
          },
          { type: "step-start" },
          { type: "text", text: "Готово" },
        ],
      } as unknown as ChatMessage;

      // Act
      const turnTwo = await runTurn(
        [userMessage("u1", "Помнишь?"), stored, userMessage("u2", "Ещё")],
        [done]
      );

      // Assert
      const liveStep = turnOne.prompts[1];
      expect(JSON.stringify(turnTwo.prompts[0].slice(0, liveStep.length))).toBe(
        JSON.stringify(liveStep)
      );
    }
  );
});

describe("prompt prefix of a chat with an answered confirmation card", () => {
  const proposing: ChatMessage = {
    id: "a1",
    role: "assistant",
    parts: [
      {
        type: "tool-callIntegrationTool",
        toolCallId: "call-1",
        state: "output-available",
        input: { service: "linear", tool: "CreateIssue" },
        output: { status: "awaiting_confirmation", actionId: "action-1" },
      },
      { type: "text", text: "It waits for your confirmation." },
    ],
  };
  const sentAt = (message: ChatMessage, time: string): ChatMessage => ({
    ...message,
    metadata: { createdAt: time },
  });
  const request = async (uiMessages: ChatMessage[]) =>
    await buildFirstRequest(await applyActionOutcomes(uiMessages, "user-1"));

  it("keeps turn N a prefix of turn N+1", async () => {
    listActionsOfUser.mockResolvedValue([
      {
        id: "action-1",
        provider: "linear",
        toolName: "CreateIssue",
        status: "succeeded",
        resultSummary: "Created ENG-1",
        decidedAt: new Date("2026-01-01T10:01:00Z"),
        expiresAt: new Date("2026-01-02T10:00:00Z"),
      },
    ]);
    const first = sentAt(userMessage("u1", "Create"), "2026-01-01T10:00:00Z");
    const second = userMessage("u2", "Move it");

    const turnOne = await request([first, proposing, second]);
    const turnTwo = await request([
      first,
      proposing,
      sentAt(second, "2026-01-01T10:02:00Z"),
      assistantMessage("a2", "Moved."),
      userMessage("u3", "Comment"),
    ]);

    expect(JSON.stringify(turnOne.messages)).toContain("approved and done");
    expect(JSON.stringify(turnTwo.messages).split("GIPITI, not").length).toBe(
      2
    );
    turnOne.messages.forEach((message, index) => {
      expect(JSON.stringify(turnTwo.messages[index])).toBe(
        JSON.stringify(message)
      );
    });
  });
});

describe("prompt prefix of a chat with a question card", () => {
  const asking: ChatMessage = {
    id: "a1",
    role: "assistant",
    parts: [
      { type: "step-start" },
      { type: "reasoning", text: "which audience?" },
      {
        type: "tool-askUser",
        toolCallId: "call-1",
        state: "output-available",
        input: {
          questions: [
            {
              question: "Для кого?",
              options: [{ label: "Коллеги" }, { label: "Клиенты" }],
            },
          ],
        },
        output: { status: "shown", note: "The questions are shown." },
      },
    ],
  };
  const answer = userMessage("u2", "**Для кого?**  \nКоллеги");

  it("keeps turn N a prefix of turn N+1 around the answers", async () => {
    // Arrange
    const question = userMessage("u1", "Сделай план");

    // Act
    const turnOne = await buildFirstRequest([question]);
    const turnTwo = await buildFirstRequest([question, asking, answer]);
    const turnThree = await buildFirstRequest([
      question,
      asking,
      answer,
      assistantMessage("a2", "План"),
      userMessage("u3", "Короче"),
    ]);

    // Assert
    const replayed = JSON.stringify(turnTwo.messages);
    expect(replayed).toContain('"toolName":"askUser"');
    expect(replayed).toContain("tool-result");
    expect(replayed).not.toContain("which audience?");
    for (const [earlier, later] of [
      [turnOne, turnTwo],
      [turnTwo, turnThree],
    ]) {
      earlier.messages.forEach((message, index) => {
        expect(JSON.stringify(later.messages[index])).toBe(
          JSON.stringify(message)
        );
      });
    }
  });

  it("adds the question tool after the common tools, before the file tool", () => {
    const names = Object.keys(buildTools());

    expect(Object.keys(buildTools("p1", true))).toEqual([
      ...names,
      "askUser",
      "readProjectFile",
    ]);
    expect(Object.keys(buildTools(undefined, false))).toEqual(names);
  });
});

describe("prompt prefix of a chat with pictures", () => {
  const photo = (name: string): ChatMessage["parts"][number] => ({
    type: "file",
    mediaType: "image/png",
    url: `https://store.public.blob.vercel-storage.com/${name}.png`,
  });
  const question: ChatMessage = {
    id: "u1",
    role: "user",
    parts: [photo("a"), photo("b"), { type: "text", text: "Соедини нас" }],
  };
  const drawn: ChatMessage = {
    id: "a1",
    role: "assistant",
    parts: [
      {
        type: "tool-generateImage",
        toolCallId: "call-1",
        state: "output-available",
        input: {
          prompt: "both",
          imageRefs: ["photo-1", "photo-2"],
        },
        output: {
          id: "gen-1",
          imageUrl: "https://store.public.blob.vercel-storage.com/g.png",
          content: "Image was generated and uploaded successfully.",
        },
      },
      { type: "text", text: "Готово" },
    ],
  };
  const followUp: ChatMessage = {
    id: "u2",
    role: "user",
    parts: [photo("c"), { type: "text", text: "Добавь и его" }],
  };

  it("keeps turn N a prefix of turn N+1 with labelled photos", async () => {
    // Act
    const turnOne = await buildFirstRequest([question]);
    const turnTwo = await buildFirstRequest([question, drawn, followUp]);
    const turnThree = await buildFirstRequest([
      question,
      drawn,
      followUp,
      assistantMessage("a2", "Добавил"),
      userMessage("u3", "Ярче"),
    ]);

    // Assert
    const replayed = JSON.stringify(turnThree.messages);
    expect(replayed).toContain("[photo-1]");
    expect(replayed).toContain("[photo-3]");
    for (const [earlier, later] of [
      [turnOne, turnTwo],
      [turnTwo, turnThree],
    ]) {
      earlier.messages.forEach((message, index) => {
        expect(JSON.stringify(later.messages[index])).toBe(
          JSON.stringify(message)
        );
      });
    }
  });

  it("gives the tools the same bytes whatever pictures the chat has", async () => {
    // Arrange
    const describeImageTool = async (messages: ChatMessage[]) => {
      const tool = buildChatTools(
        {
          model: MODEL_ID,
          chatId: CHAT_ID,
          userId: "user-1",
          imageUsageAccumulator: createImageUsageAccumulator(),
          webSearchEnabled: true,
        },
        listChatImages(messages)
      )?.generateImage as Tool;
      return JSON.stringify([
        tool.description,
        await asSchema(tool.inputSchema).jsonSchema,
      ]);
    };

    // Act
    const [empty, full] = await Promise.all([
      describeImageTool([]),
      describeImageTool([question, drawn, followUp]),
    ]);

    // Assert
    expect(full).toBe(empty);
  });

  it("labels each photo with the name the image list gives its URL", async () => {
    // Arrange: URLs outside the Blob store are never downloaded.
    const file = (url: string, mediaType = "image/png") =>
      ({ type: "file", mediaType, url }) as ChatMessage["parts"][number];
    const history = sanitizeHistory([
      {
        id: "u1",
        role: "user",
        parts: [
          file("not a url"),
          file("https://example.test/doc.pdf", "application/pdf"),
          file("https://example.test/a.png"),
        ],
      },
      {
        id: "a1",
        role: "assistant",
        parts: [
          { type: "text", text: "Начал" },
          { type: "data-interrupted", data: { reason: "user" } },
        ] as ChatMessage["parts"],
      },
      userMessage("u2", "Нарисуй"),
      drawn,
      {
        id: "u3",
        role: "user",
        parts: [
          file("https://example.test/b.png"),
          file("https://example.test/c.png"),
        ],
      },
    ]);

    // Act
    const messages = await buildModelMessages({
      uiMessages: history,
      model: MODEL_ID,
      chatId: CHAT_ID,
      requestHints: REQUEST_HINTS,
      projectContext: null,
    });
    const labelled = messages.flatMap(({ role, content }) => {
      if (role !== "user" || typeof content === "string") {
        return [];
      }
      return content.flatMap((part, index) => {
        const name =
          part.type === "text"
            ? PHOTO_LABEL_PATTERN.exec(part.text)?.[1]
            : null;
        if (!name) {
          return [];
        }
        const next = content[index + 1];
        const data = next?.type === "file" ? next.data : null;
        const url =
          typeof data === "object" && data !== null && "url" in data
            ? data.url
            : data;
        return [{ name, url: String(url) }];
      });
    });

    // Assert
    const images = listChatImages(history);
    expect(labelled.map(({ name }) => name)).toEqual([
      "photo-2",
      "photo-3",
      "photo-4",
    ]);
    for (const { name, url } of labelled) {
      expect(images.find((image) => image.name === name)?.url).toBe(url);
    }
  });

  it("adds no labels for a model without tools", async () => {
    // Act
    const messages = await buildModelMessages({
      uiMessages: [question],
      model: "sonar",
      chatId: CHAT_ID,
      requestHints: REQUEST_HINTS,
      projectContext: null,
    });

    // Assert
    expect(JSON.stringify(messages)).toContain("a.png");
    expect(JSON.stringify(messages)).not.toContain("[photo-");
  });
});
