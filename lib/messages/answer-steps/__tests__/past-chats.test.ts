import { describe, expect, it } from "vitest";
import { formatMessage } from "@/lib/i18n/format";
import ru from "@/messages/ru.json" with { type: "json" };
import { getAnswerOutcome } from "../answer-outcome";
import { assignChats } from "../assign-chats";
import { buildAnswerSteps } from "../build-answer-steps";
import { groupSteps } from "../group-steps";
import type { AnswerStepsMessage } from "../message-keys";
import { getStepLabel } from "../step-label";
import { getLiveText, getStepLiveText } from "../step-live-text";
import { build, search, tool } from "./fixtures";

const texts: Record<string, Record<string, string>> = ru.chat.answerSteps;

const toText = (message: AnswerStepsMessage | null | undefined): string => {
  if (!message) {
    return "";
  }
  const [group, name] = message.key.split(".");
  return formatMessage(texts[group][name], message.values ?? {});
};

type Scope = "account" | "project";

const chat = (id: string) => ({
  id,
  title: `Chat ${id}`,
  lastMessageAt: null,
  snippets: [],
});

const found = (ids: string[], scope: Scope = "account") =>
  tool(
    "searchChats",
    { query: "rent" },
    { scope, today: "2027-01-02", chats: ids.map(chat) }
  );

const readOk = (id: string, scope: Scope = "account") =>
  tool(
    "readChat",
    { chatId: id },
    { scope, chatId: id, title: `Chat ${id}`, lastMessageAt: null }
  );

const refused = (
  name: "searchChats" | "readChat",
  refusalReason: string,
  scope: Scope = "account"
) =>
  tool(
    name,
    { query: "rent", chatId: "a" },
    { scope, error: "x", refusalReason }
  );

const broken = (name: "searchChats" | "readChat", scope: Scope = "account") =>
  tool(name, { query: "rent", chatId: "a" }, { scope, error: "x" });

const line = (parts: Parameters<typeof build>[0]): string =>
  toText(getAnswerOutcome(build(parts))?.message);

describe("the line after a look into past chats", () => {
  it.each([
    ["account", "Искал в прошлых чатах"],
    ["project", "Искал в чатах проекта"],
  ] as const)("says what was searched, %s", (scope, expected) => {
    expect(line([found(["a"], scope), readOk("a", scope)])).toBe(expected);
  });

  it.each([
    ["account", "В прошлых чатах ничего не нашёл"],
    ["project", "В чатах проекта ничего не нашёл"],
  ] as const)("says that nothing was found, %s", (scope, expected) => {
    expect(line([found([], scope)])).toBe(expected);
  });

  it("does not say nothing was found once anything was", () => {
    expect(line([found(["a"]), found([])])).toBe("Искал в прошлых чатах");
  });

  it.each([
    ["account", "Искал в чатах и в интернете · 2 сайта"],
    ["project", "Искал в чатах проекта и в интернете · 2 сайта"],
  ] as const)("joins the internet, %s", (scope, expected) => {
    expect(line([found(["a"], scope), search("law", ["a.ru", "b.ru"])])).toBe(
      expected
    );
  });

  it.each([
    ["disabled", "account", "Поиск в прошлых чатах выключен"],
    ["disabled", "project", "Поиск в чатах проекта выключен"],
    ["balance", "account", "Не хватило баланса прочитать чат"],
  ] as const)("warns of a %s refusal, %s", (reason, scope, expected) => {
    const outcome = getAnswerOutcome(
      build([refused("searchChats", reason, scope)])
    );

    expect(toText(outcome?.message)).toBe(expected);
    expect(outcome?.tone).toBe("warning");
    expect(outcome?.warning).toBeNull();
  });

  it("warns of an unpaid read after a search that ran", () => {
    expect(line([found(["a"]), refused("readChat", "balance")])).toBe(
      "Не хватило баланса прочитать чат"
    );
  });

  it("says by a second line that a later read was not paid", () => {
    const outcome = getAnswerOutcome(
      build([readOk("a"), refused("readChat", "balance")])
    );

    expect(toText(outcome?.message)).toBe("Искал в прошлых чатах");
    expect(toText(outcome?.warning)).toBe("Не на всё хватило баланса");
  });

  it.each([
    ["account", "Не удалось поискать в прошлых чатах"],
    ["project", "Не удалось поискать в чатах проекта"],
  ] as const)("warns of a failure, %s", (scope, expected) => {
    expect(line([broken("searchChats", scope)])).toBe(expected);
  });

  it("does not warn of a call over the limit after reads", () => {
    const outcome = getAnswerOutcome(
      build([readOk("a"), refused("readChat", "limit")])
    );

    expect(outcome?.tone).toBe("normal");
    expect(outcome?.warning).toBeNull();
  });
});

describe("past chats beside other steps", () => {
  const sum = () =>
    tool("calculator", { expression: "1+1" }, { expression: "1+1", result: 2 });

  it.each([
    ["disabled", "Поиск в прошлых чатах выключен"],
    ["balance", "Не хватило баланса прочитать чат"],
  ] as const)("keeps a %s refusal over a calculation", (reason, expected) => {
    expect(line([refused("searchChats", reason), sum()])).toBe(expected);
  });

  it("keeps a failure over a calculation", () => {
    expect(line([broken("searchChats"), sum()])).toBe(
      "Не удалось поискать в прошлых чатах"
    );
  });

  it.each([
    [refused("searchChats", "disabled"), "Поиск в прошлых чатах выключен"],
    [refused("searchChats", "balance"), "Не хватило баланса прочитать чат"],
    [broken("searchChats"), "Не удалось поискать в прошлых чатах"],
  ])("adds a second line to a web search", (chatPart, expected) => {
    const outcome = getAnswerOutcome(
      build([chatPart, search("law", ["a.ru"])])
    );

    expect(toText(outcome?.message)).toBe("Искал в интернете · 1 сайт");
    expect(toText(outcome?.warning)).toBe(expected);
    expect(outcome?.sites).toHaveLength(1);
  });

  it("does not say nothing was found after a failed read", () => {
    expect(line([found([]), broken("readChat")])).toBe("Искал в прошлых чатах");
  });

  it.each(["searchChats", "readChat"])(
    "takes a %s result that is no object as a failure",
    (name) => {
      const [step] = build([tool(name, { query: "a", chatId: "a" }, "text")]);

      expect(step.status).toBe("failed");
    }
  );

  it("keeps a found chat without a title", () => {
    const untitled = tool(
      "searchChats",
      { query: "rent" },
      { scope: "account", chats: [{ id: "a", title: "" }] }
    );

    const byStep = assignChats(build([untitled]));

    expect([...byStep.values()][0].chats).toEqual([
      { id: "a", title: null, lastMessageAt: null },
    ]);
  });
});

describe("the line while a call is still arriving", () => {
  const live = (parts: Parameters<typeof build>[0]): string =>
    toText(getLiveText(build(parts, { isStreaming: true })));
  const arriving = (name: "searchChats" | "readChat") =>
    tool(name, {}, undefined, "input-streaming");

  it("goes from the search to thinking to the chat, never back", () => {
    const running = tool("searchChats", { query: "rent" });
    const done = found(["a"]);

    expect([
      live([running]),
      live([done]),
      live([done, arriving("readChat")]),
      live([done, tool("readChat", { chatId: "a" })]),
    ]).toEqual([
      "Ищу в прошлых чатах: rent",
      "Думаю…",
      "Думаю…",
      "Читаю чат: Chat a",
    ]);
  });

  it("keeps a call that still runs beside the arriving one", () => {
    const running = tool("readChat", { chatId: "a" });

    expect(live([found(["a"]), running, arriving("readChat")])).toBe(
      "Читаю чат: Chat a"
    );
    expect(
      live([found(["a"]), running, readOk("b"), arriving("searchChats")])
    ).toBe("Читаю чат: Chat a");
  });

  it("names no chat only for a known one without a known title", () => {
    expect(live([found(["a"]), tool("readChat", { chatId: "z" })])).toBe(
      "Читаю прошлый чат"
    );
  });

  it("shows no search before its query has arrived", () => {
    expect(live([arriving("searchChats")])).toBe("Думаю…");
    expect(live([found(["a"]), arriving("searchChats")])).toBe("Думаю…");
  });

  it("still says nothing was found after a call over the limit", () => {
    const empty = [found([]), found([]), found([])];

    expect(line([...empty, refused("searchChats", "limit")])).toBe(
      "В прошлых чатах ничего не нашёл"
    );
  });
});

describe("the steps of a look into past chats", () => {
  it("takes the title of a running read from the search before it", () => {
    const steps = build([found(["a"]), tool("readChat", { chatId: "a" })], {
      isStreaming: true,
    });

    expect(toText(getStepLiveText(steps[1]))).toBe("Читаю чат: Chat a");
  });

  it.each([
    ["account", "Читаю прошлый чат", "Ищу в прошлых чатах: rent"],
    ["project", "Читаю чат проекта", "Ищу в чатах проекта: rent"],
  ] as const)("words a running call by the chat, %s", (chatScope, a, b) => {
    const steps = buildAnswerSteps(
      [
        tool("readChat", { chatId: "z" }),
        tool("searchChats", { query: "rent" }),
      ],
      { isStreaming: true, areThoughtTitles: false, chatScope }
    );

    expect(steps.map((step) => toText(getStepLiveText(step)))).toEqual([a, b]);
  });

  it("labels the rows", () => {
    const steps = build([
      found(["a"]),
      readOk("a"),
      broken("readChat"),
      refused("searchChats", "disabled", "project"),
    ]);

    expect(steps.map((step) => toText(getStepLabel(step)))).toEqual([
      "Искал в прошлых чатах: «rent»",
      "Прочитал чат «Chat a»",
      "Не удалось прочитать чат «Chat a»",
      "Пропустил поиск в чатах проекта: поиск выключен",
    ]);
  });

  it("folds reads next to each other, also in a short chain", () => {
    const items = groupSteps(
      build([found(["a", "b"]), readOk("a"), readOk("b")])
    );

    expect(items.map((item) => item.type)).toEqual(["step", "group"]);
    expect(items[1].type === "group" && toText(items[1].label)).toBe(
      "Прочитал 2 чата"
    );
  });

  it("names the chat when the folded reads are of one", () => {
    const [item] = groupSteps(build([readOk("a"), readOk("a")]));

    expect(item.type === "group" && toText(item.label)).toBe(
      "Прочитал чат «Chat a»"
    );
  });

  it("shows each found chat once", () => {
    const steps = build([found(["a", "b"]), found(["b", "c"])]);

    const byStep = assignChats(steps);

    expect([...byStep.values()].map((step) => step.repeatedCount)).toEqual([
      0, 1,
    ]);
    expect([...byStep.values()][1].chats.map(({ id }) => id)).toEqual(["c"]);
  });

  it("drops a read of a missing page once the chat was read", () => {
    const wrongPage = tool(
      "readChat",
      { chatId: "a", page: 9 },
      { scope: "account", error: "x", pageCount: 2 }
    );

    expect(build([wrongPage, readOk("a")])).toHaveLength(1);
    expect(build([wrongPage])).toHaveLength(1);
  });
});
