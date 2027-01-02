import { describe, expect, it } from "vitest";
import { formatMessage } from "@/lib/i18n/format";
import ru from "@/messages/ru.json" with { type: "json" };
import { getAnswerOutcome } from "../answer-outcome";
import { assignChats } from "../assign-chats";
import { buildAnswerSteps } from "../build-answer-steps";
import { groupSteps } from "../group-steps";
import type { AnswerStepsMessage } from "../message-keys";
import { getStepLabel } from "../step-label";
import { getStepLiveText } from "../step-live-text";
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
