import { randomUUID } from "node:crypto";

import { asc, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ChatTurnContext } from "@/app/(chat)/api/chat/_lib/context";
import { persistAssistantTurn } from "@/app/(chat)/api/chat/_lib/persist-assistant-turn";
import { readChat } from "@/lib/ai/tools/read-chat";
import { searchChats } from "@/lib/ai/tools/search-chats";
import type { ChatMessage } from "@/lib/types";
import { db } from "@/server/db/connection";
import { chat, memory, message, project } from "@/server/db/schema";
import {
  deleteUsers,
  seedChat,
  seedUser,
} from "@/server/modules/chat/__integration__/seed-chat-data";
import { deleteAllChatsForUser } from "@/server/modules/chat/delete-all-chats";
import { deleteChatForUser } from "@/server/modules/chat/delete-chat";
import { deleteChatById } from "@/server/modules/chat/queries/delete-chat-by-id";
import { readPastChat } from "@/server/modules/chat-search/read-past-chat";
import { runWithTimeout } from "@/server/modules/chat-search/run-with-timeout";
import { searchPastChats } from "@/server/modules/chat-search/search-past-chats";
import type { ChatSearchTarget } from "@/server/modules/chat-search/types";
import {
  isChatSearchEnabledForUser,
  setChatSearchEnabled,
} from "@/server/modules/memory/chat-search-setting";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

const createdUserIds: string[] = [];

const seedTestUser = async (): Promise<string> => {
  const userId = await seedUser();
  createdUserIds.push(userId);
  return userId;
};

const text = (value: string) => ({ type: "text", text: value });

const addMessage = async (
  chatId: string,
  parts: unknown[],
  {
    role = "user",
    at = "2026-04-01T10:00:00.000Z",
    id = randomUUID(),
  }: { role?: string; at?: string; id?: string } = {}
): Promise<string> => {
  await db.insert(message).values({
    id,
    chatId,
    role,
    parts,
    attachments: [],
    createdAt: new Date(at),
  });
  return id;
};

const addChat = async (
  userId: string,
  {
    title = "Chat",
    said,
    projectId,
    at,
  }: { title?: string; said?: string; projectId?: string; at?: string } = {}
): Promise<string> => {
  const chatId = await seedChat({
    userId,
    title,
    createdAt: "2026-04-01 09:00:00",
  });
  if (projectId) {
    await db.update(chat).set({ projectId }).where(eq(chat.id, chatId));
  }
  if (said) {
    await addMessage(chatId, [text(said)], { at });
  }
  return chatId;
};

const addProject = async (userId: string): Promise<string> => {
  const [row] = await db
    .insert(project)
    .values({ userId, name: "Project", contextEntries: [] })
    .returning({ id: project.id });
  return row.id;
};

const target = (
  userId: string,
  currentChatId: string = randomUUID(),
  projectId: string | null = null
): ChatSearchTarget => ({ userId, currentChatId, projectId });

const foundIds = async (
  searchTarget: ChatSearchTarget,
  query: string
): Promise<string[]> =>
  (await searchPastChats(searchTarget, query)).map(({ id }) => id).sort();

const readText = async (
  searchTarget: ChatSearchTarget,
  chatId: string,
  page?: number
): Promise<string> => {
  const result = await readPastChat(searchTarget, { chatId, page });
  return result.status === "ok" ? result.page.text : result.status;
};

const storedParts = async (chatId: string): Promise<unknown[]> => {
  const rows = await db
    .select({ parts: message.parts })
    .from(message)
    .where(eq(message.chatId, chatId))
    .orderBy(asc(message.createdAt));
  return rows.flatMap(({ parts }) => parts as unknown[]);
};

const readPart = (sourceId: string) => ({
  type: "tool-readChat",
  toolCallId: "read",
  state: "output-available",
  input: { chatId: sourceId },
  output: {
    scope: "account",
    chatId: sourceId,
    title: "Secret title",
    lastMessageAt: "2026-04-01T10:00:00.000Z",
    page: 1,
    pageCount: 1,
    text: "secret transcript",
  },
});

const searchPart = (ids: string[]) => ({
  type: "tool-searchChats",
  toolCallId: "search",
  state: "output-available",
  input: { query: "budget" },
  output: {
    scope: "account",
    today: "2026-04-02",
    chats: ids.map((id) => ({
      id,
      title: `title of ${id}`,
      lastMessageAt: null,
      snippets: [`snippet of ${id}`],
    })),
  },
});

const DELETED_OUTPUT = (sourceId: string) => ({
  scope: "account",
  chatId: sourceId,
  lastMessageAt: "2026-04-01T10:00:00.000Z",
  isDeleted: true,
});

describe("the search across past chats against a real database", () => {
  beforeEach(() => {
    createdUserIds.length = 0;
  });

  afterEach(async () => {
    await deleteUsers(createdUserIds);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("neither finds nor reads another user's chat", async () => {
    const userId = await seedTestUser();
    const strangerId = await seedTestUser();
    const foreign = await addChat(strangerId, {
      title: "budget",
      said: "the budget of the wedding",
    });

    expect(await foundIds(target(userId), "budget")).toEqual([]);
    expect(await foundIds(target(userId), "")).toEqual([]);
    expect(await readText(target(userId), foreign)).toBe("chat_not_found");
  });

  it("keeps the project wall both ways and leaves the current chat out", async () => {
    const userId = await seedTestUser();
    const projectId = await addProject(userId);
    const otherProjectId = await addProject(userId);
    const said = "the budget of the wedding";
    const outside = await addChat(userId, { said });
    const inside = await addChat(userId, { said, projectId });
    const otherInside = await addChat(userId, {
      said,
      projectId: otherProjectId,
    });
    const current = await addChat(userId, { said });

    const fromOutside = target(userId, current);
    const fromProject = target(userId, randomUUID(), projectId);

    expect(await foundIds(fromOutside, "budget")).toEqual([outside]);
    expect(await foundIds(fromOutside, "")).toEqual([outside]);
    expect(await foundIds(fromProject, "budget")).toEqual([inside]);
    expect(await foundIds(fromProject, "")).toEqual([inside]);
    for (const hidden of [inside, otherInside, current, randomUUID(), "x'--"]) {
      expect(await readText(fromOutside, hidden)).toBe("chat_not_found");
    }
    expect(await readText(fromProject, outside)).toBe("chat_not_found");
    expect(await readText(fromProject, otherInside)).toBe("chat_not_found");
  });

  it("finds a chat moved out of a project as any other", async () => {
    const userId = await seedTestUser();
    const projectId = await addProject(userId);
    const moved = await addChat(userId, { said: "budget", projectId });

    await db.update(chat).set({ projectId: null }).where(eq(chat.id, moved));

    expect(await foundIds(target(userId), "budget")).toEqual([moved]);
  });

  it("matches word forms, titles, file names and codes, ranking by words", async () => {
    const userId = await seedTestUser();
    const forms = await addChat(userId, {
      said: "обсуждали свадебный бюджет и рестораны",
    });
    const titled = await addChat(userId, { title: "Ресторан на юбилей" });
    const code = await addChat(userId, {
      said: "артикул AB-1234/77 на складе",
    });
    const file = await addChat(userId);
    await addMessage(file, [
      { type: "file", filename: "smeta-2026.pdf", url: "https://x.test/a" },
    ]);

    expect(await foundIds(target(userId), "ресторане")).toEqual(
      [forms, titled].sort()
    );
    expect(await foundIds(target(userId), "ab-1234/77")).toEqual([code]);
    expect(await foundIds(target(userId), "1234")).toEqual([code]);
    expect(await foundIds(target(userId), "smeta")).toEqual([file]);
    const ranked = await searchPastChats(
      target(userId),
      "что мы решили про бюджет и ресторан"
    );
    expect(ranked[0].id).toBe(forms);
    expect(ranked[0].snippets[0]).toContain("бюджет");
    expect(ranked[0].lastMessageAt).toBe("2026-04-01T10:00:00.000Z");
  });

  const seedMany = async (
    userId: string,
    said: string,
    count = 8
  ): Promise<void> => {
    for (let index = 0; index < count; index += 1) {
      await addChat(userId, { said, at: "2026-05-01T10:00:00.000Z" });
    }
  };

  it.each(["INV-88421", "номер INV-88421", "номер заказа INV-88421"])(
    "puts the chat with a rare code first for %j",
    async (query) => {
      const userId = await seedTestUser();
      const exact = await addChat(userId, { said: "счёт INV-88421 оплачен" });
      await seedMany(userId, "какой номер и когда оплата заказа");

      const found = await searchPastChats(target(userId), query);

      expect(found[0].id).toBe(exact);
      expect(found[0].snippets).toEqual(["счёт INV-88421 оплачен"]);
    }
  );

  it.each([
    [
      "договор аренды квартиры 2026",
      "составь договор аренды квартиры на год",
      "погода в марте 2026",
    ],
    [
      "бюджет свадьбы 500",
      "посчитай бюджет свадьбы",
      "рецепт, 500 граммов муки",
    ],
  ])("does not let a number win for %j", async (query, wanted, other) => {
    const userId = await seedTestUser();
    const right = await addChat(userId, { said: wanted });
    await seedMany(userId, other);

    const [first] = await searchPastChats(target(userId), query);

    expect(first.id).toBe(right);
  });

  it.each([
    ["ии", "стратегия развития ИИ", "и это, и то или другое"],
    ["идея", "есть идея подарка", "поезд идёт долго"],
    ["ai", "новости про AI", "Nike Air и airport"],
    ["c++", "учу C++ по вечерам", "car, c и C#"],
    ["сео", "настроить СЕО сайта", "се ля ви"],
    ["котов", "корм котам", "который час и котировки"],
    ["отдел it", "отдел IT", "что это такое"],
  ])("finds %j only where the word is", async (query, wanted, other) => {
    const userId = await seedTestUser();
    const right = await addChat(userId, { said: wanted });
    await seedMany(userId, other, 3);

    const found = await searchPastChats(target(userId), query);

    expect(found.map(({ id }) => id)).toEqual([right]);
    expect(found[0].snippets).toEqual([wanted]);
  });

  it("ranks by the rarity of the words and cuts nothing off", async () => {
    const userId = await seedTestUser();
    const both = await addChat(userId, { said: "смета на крышу из сланца" });
    const rare = await addChat(userId, { said: "сланец, цена сланца" });
    await seedMany(userId, "общая смета", 6);

    const found = await searchPastChats(target(userId), "смета сланца");

    expect(found.slice(0, 2).map(({ id }) => id)).toEqual([both, rare]);
    expect(found).toHaveLength(8);
  });

  it("shows the form that was found and the rarest word of a text", async () => {
    const userId = await seedTestUser();
    const filler = "слово ".repeat(100);
    await addChat(userId, {
      said: `который час ${filler} дали корм котам`,
    });
    await seedMany(userId, "купить слово", 3);

    const [byForm] = await searchPastChats(target(userId), "котов");
    const [byRarity] = await searchPastChats(target(userId), "слово котов");

    expect(byForm.snippets[0]).toContain("котам");
    expect(byRarity.snippets[0]).toContain("котам");
  });

  it.each([
    ["мой отчёт готов", "отчет"],
    ["мой отчет готов", "отчёт"],
    ["выставили счёт", "счет"],
    ["выставили счет", "счёт"],
    ["нарядили ёлку", "елка"],
    ["нарядили елку", "ёлка"],
    ["ЁЛКА во дворе", "елка"],
    ["всё ещё в пути", "ее в пути"],
  ])("finds %j by %j and shows the text as written", async (said, query) => {
    const userId = await seedTestUser();
    const chatId = await addChat(userId, { said });

    const found = await searchPastChats(target(userId), query);

    expect(found.map(({ id }) => id)).toEqual([chatId]);
    expect(found[0].snippets).toEqual([said]);
  });

  it("takes a page number too large for the database", async () => {
    const userId = await seedTestUser();
    const chatId = await addChat(userId, { said: "text" });

    await expect(
      readPastChat(target(userId), { chatId, page: 1e12 })
    ).resolves.toEqual({ status: "page_out_of_range", pageCount: 1 });
  });

  it("gives at most two snippets of 300 characters around the match", async () => {
    const userId = await seedTestUser();
    const chatId = await addChat(userId);
    for (const index of [1, 2, 3]) {
      await addMessage(
        chatId,
        [text(`${"a ".repeat(400)}budget ${index} ${"b ".repeat(400)}`)],
        { at: `2026-04-01T10:00:0${index}.000Z` }
      );
    }

    const [found] = await searchPastChats(target(userId), "budget");

    expect(found.snippets).toHaveLength(2);
    for (const snippet of found.snippets) {
      expect(snippet).toHaveLength(300);
      expect(snippet).toContain("budget");
    }
  });

  it("never returns reasoning, tool calls or data parts", async () => {
    const userId = await seedTestUser();
    const chatId = await addChat(userId, { said: "visible question" });
    await addMessage(
      chatId,
      [
        { type: "reasoning", text: "hidden-reasoning" },
        {
          type: "tool-webSearch",
          state: "output-available",
          output: { formattedResults: "hidden-result" },
        },
        { type: "data-mediaGeneration", data: { prompt: "hidden-prompt" } },
        text("visible answer"),
      ],
      { role: "assistant", at: "2026-04-01T10:00:01.000Z" }
    );

    expect(await foundIds(target(userId), "hidden")).toEqual([]);
    expect(await readText(target(userId), chatId)).toBe(
      "[User, 2026-04-01]\nvisible question\n\n[Assistant, 2026-04-01]\nvisible answer"
    );
    const [latest] = await searchPastChats(target(userId), "");
    expect(latest.snippets).toEqual(["visible question", "visible answer"]);
  });

  it("reads full pages counted from the end, the last one by default", async () => {
    const userId = await seedTestUser();
    const chatId = await addChat(userId, {
      said: `${"x".repeat(9000)}THE-END`,
    });

    const last = await readPastChat(target(userId), { chatId });
    const first = await readPastChat(target(userId), { chatId, page: 1 });
    const beyond = await readPastChat(target(userId), { chatId, page: 3 });

    if (last.status !== "ok" || first.status !== "ok") {
      throw new Error("expected pages");
    }
    expect(last.page).toMatchObject({ page: 2, pageCount: 2 });
    expect(last.page.text).toHaveLength(8000);
    expect(last.page.text.endsWith("THE-END")).toBe(true);
    expect(first.page.text.startsWith("[User, 2026-04-01]\nxxx")).toBe(true);
    expect(first.page.text.length + last.page.text.length).toBe(
      "[User, 2026-04-01]\n".length + 9007
    );
    expect(beyond).toEqual({ status: "page_out_of_range", pageCount: 2 });
  });

  it.each([
    "'",
    "%",
    "_",
    "\\",
    ":*",
    "&",
    "| ! ( )",
    "🙂",
    '"unclosed -or',
    "a".repeat(200),
    `${"я".repeat(199)}🙂`,
    "nul\u0000byte",
  ])("takes the odd query %j without an error", async (query) => {
    const userId = await seedTestUser();
    await addChat(userId, { said: "plain text" });

    await expect(searchPastChats(target(userId), query)).resolves.toBeDefined();
  });

  it("takes a percent sign and an underscore literally", async () => {
    const userId = await seedTestUser();
    const percent = await addChat(userId, { said: "скидка 50% сегодня" });
    await addChat(userId, { said: "скидка 500 рублей" });

    expect(await foundIds(target(userId), "50%")).toContain(percent);
    expect(await foundIds(target(userId), "%%%")).toEqual([]);
  });

  it("is not broken by a message with an escape Postgres cannot read", async () => {
    const userId = await seedTestUser();
    const chatId = await addChat(userId, {
      said: "budget \u0000 with \ud800 odd \\u0000 characters",
    });

    expect(await foundIds(target(userId), "budget")).toEqual([chatId]);
    expect(await readText(target(userId), chatId)).toContain(
      "with  odd \\u0000 characters"
    );
  });

  it("stops a statement that runs too long", async () => {
    await expect(
      runWithTimeout((tx) => tx.execute(sql`SELECT pg_sleep(5)`))
    ).rejects.toMatchObject({ cause: { code: "57014" } });
  }, 10_000);

  it("refuses both tools while the user has the search off", async () => {
    const userId = await seedTestUser();
    const chatId = await addChat(userId, { said: "budget" });
    await setChatSearchEnabled(userId, false);
    const input = {
      userId,
      chatId: randomUUID(),
      projectId: null,
      isEnabled: await isChatSearchEnabledForUser(userId),
    };

    const search = await searchChats(input).execute?.(
      { query: "budget" },
      { toolCallId: "1", messages: [], context: {} }
    );
    const read = await readChat(input).execute?.(
      { chatId },
      { toolCallId: "2", messages: [], context: {} }
    );

    expect(search).toMatchObject({ refusalReason: "disabled" });
    expect(read).toMatchObject({ refusalReason: "disabled" });
  });

  it("writes the setting without moving what the background pass reads", async () => {
    const userId = await seedTestUser();
    expect(await isChatSearchEnabledForUser(userId)).toBe(true);

    await setChatSearchEnabled(userId, false);

    const rows = await db
      .select()
      .from(memory)
      .where(eq(memory.userId, userId));
    expect(rows).toMatchObject([
      {
        projectId: null,
        isEnabled: true,
        isChatSearchEnabled: false,
        readFrom: null,
        editedAt: null,
      },
    ]);
  });

  describe("deleting a chat", () => {
    const seedQuoting = async (userId: string) => {
      const source = await addChat(userId, { said: "secret" });
      const kept = await addChat(userId, { said: "other" });
      const quoting = await addChat(userId);
      await addMessage(
        quoting,
        [
          searchPart([source, kept]),
          readPart(source),
          readPart(kept),
          text("The answer retells it."),
        ],
        { role: "assistant" }
      );
      return { source, kept, quoting };
    };

    it.each([
      [
        "v1",
        (userId: string, chatId: string) =>
          deleteChatForUser({ userId, chatId }),
      ],
      [
        "legacy",
        (_userId: string, chatId: string) => deleteChatById({ id: chatId }),
      ],
    ])("cleans what other chats stored from it (%s)", async (_name, remove) => {
      const userId = await seedTestUser();
      const { source, kept, quoting } = await seedQuoting(userId);
      const strangerId = await seedTestUser();
      const strangers = await addChat(strangerId);
      await addMessage(strangers, [readPart(source)], { role: "assistant" });

      await remove(userId, source);

      const [search, deletedRead, keptRead, answer] =
        await storedParts(quoting);
      expect(search).toEqual({
        ...searchPart([kept]),
        input: { query: "budget" },
      });
      expect(deletedRead).toEqual({
        ...readPart(source),
        output: DELETED_OUTPUT(source),
      });
      expect(keptRead).toEqual(readPart(kept));
      expect(answer).toEqual(text("The answer retells it."));
      expect(await storedParts(strangers)).toEqual([readPart(source)]);
    });

    it("needs no cleanup when every chat goes", async () => {
      const userId = await seedTestUser();
      await seedQuoting(userId);

      await expect(deleteAllChatsForUser({ userId })).resolves.toEqual({
        deletedCount: 3,
      });
    });

    it("finishes when two chats that quote each other go at once", async () => {
      const userId = await seedTestUser();
      for (let round = 0; round < 5; round += 1) {
        const first = await addChat(userId);
        const second = await addChat(userId);
        await addMessage(first, [readPart(second)], { role: "assistant" });
        await addMessage(second, [readPart(first)], { role: "assistant" });

        await expect(
          Promise.all([
            deleteChatForUser({ userId, chatId: first }),
            deleteChatForUser({ userId, chatId: second }),
          ])
        ).resolves.toEqual([{ status: "deleted" }, { status: "deleted" }]);
      }
    });

    const saveAnswer = async (
      userId: string,
      chatId: string,
      sourceId: string,
      replacedAnswerIds: string[] = []
    ): Promise<void> => {
      const questionId = await addMessage(chatId, [text("remember?")]);
      const ctx = {
        userId,
        chatId,
        message: { id: questionId },
        userMessageCreatedAt: new Date("2026-04-01T10:00:00.000Z"),
        turnId: questionId,
        model: "sonnet-5.6",
        stepLimit: 5,
        lastUsage: {},
        turnOutcome: "completed",
        replacedAnswerIds,
      } as unknown as ChatTurnContext;
      const answer = {
        id: randomUUID(),
        role: "assistant",
        parts: [
          searchPart([sourceId]),
          readPart(sourceId),
          text("You said: secret."),
        ],
      } as unknown as ChatMessage;

      await persistAssistantTurn(ctx, [answer], "text", {
        aborted: false,
        finishedAt: new Date("2026-04-01T11:00:00.000Z"),
      });
    };

    it("does not let an answer saved later bring the text back", async () => {
      const userId = await seedTestUser();
      const source = await addChat(userId, { said: "secret" });
      const chatId = await addChat(userId);
      await deleteChatForUser({ userId, chatId: source });

      await saveAnswer(userId, chatId, source);

      const parts = await storedParts(chatId);
      expect(parts).toContainEqual({
        ...readPart(source),
        output: DELETED_OUTPUT(source),
      });
      expect(JSON.stringify(parts)).not.toContain("snippet of");
      expect(JSON.stringify(parts)).not.toContain("secret transcript");
    });

    it("cleans the text whichever of the save and the deletion is first", async () => {
      const userId = await seedTestUser();
      for (let round = 0; round < 8; round += 1) {
        const source = await addChat(userId, { said: "secret" });
        const chatId = await addChat(userId);
        const oldAnswer = await addMessage(chatId, [text("old")], {
          role: "assistant",
        });

        await Promise.all([
          saveAnswer(
            userId,
            chatId,
            source,
            round % 2 === 0 ? [oldAnswer] : []
          ),
          deleteChatForUser({ userId, chatId: source }),
        ]);

        const stored = JSON.stringify(await storedParts(chatId));
        expect(stored).toContain("isDeleted");
        expect(stored).not.toContain("secret transcript");
      }
    });
  });
});
